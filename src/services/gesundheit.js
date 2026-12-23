import http from 'http';
import { config } from '../config.js';
import { appDb } from '../db.js';
import { dockerService } from './docker.js';

/**
 * Sieht regelmäßig nach, ob laufende Server-Apps wirklich da sind: eine Liste aller Container, dann je App eine kleine
 * Anfrage direkt an den Container (kein Besuch). Greift nie ein, startet nichts neu und schreibt nichts.
 * Erst mehrere Fehlschläge nacheinander gelten, damit ein Neustart oder ein kurzer Hänger niemanden erschreckt.
 */

const env = (name, standard) => Math.max(20, parseInt(process.env[name] || '', 10) || standard);
const ALLE_MS = env('HEALTH_INTERVAL_MS', 120000);
const NOCHMAL_MS = Math.min(ALLE_MS, env('HEALTH_RETRY_MS', 30000));
const ERSTE_MS = Math.min(ALLE_MS, 20000);
const WARTEN_MS = env('HEALTH_TIMEOUT_MS', 10000);
const GLEICHZEITIG = 4;
const VERSUCHE = { aus: 2, stumm: 3 };

async function mitFrist(arbeit, ms) {
  let uhr;
  try { return await Promise.race([arbeit, new Promise((_, nein) => { uhr = setTimeout(() => nein(new Error('keine Antwort')), ms); })]); } finally { clearTimeout(uhr); }
}

const faelle = new Map(); // app_id → { container, art, grund, mal, seit }
let uhr = null;
let laeuft = null;
let gestartet = false;
let docker = { ok: null, grund: null }; // null = noch nicht nachgesehen
let zuletzt = null;

/** Statuscode oder Fehler. Es zählt nur die erste Zeile der Antwort. */
function frage(app, method) {
  return new Promise((ok, nein) => {
    const slug = config.rootDomain === 'localhost' ? `${app.subdomain}.localhost:${config.port}` : `${app.subdomain}.${config.rootDomain}`;
    const req = http.request({
      host: app.internal_host || '127.0.0.1', port: app.internal_port || 3000, path: '/', method, agent: false, timeout: WARTEN_MS,
      headers: { host: slug, 'user-agent': 'SnapHost-Pruefung', accept: 'text/html,*/*', 'x-forwarded-host': slug, 'x-forwarded-proto': config.rootDomain === 'localhost' ? 'http' : 'https', connection: 'close' }
    });
    const uhr = setTimeout(() => req.destroy(new Error('keine Antwort')), WARTEN_MS);
    req.on('timeout', () => req.destroy(new Error('keine Antwort')));
    req.on('response', (res) => { clearTimeout(uhr); ok(res.statusCode); res.on('error', () => {}); res.destroy(); });
    req.on('upgrade', (res, socket) => { clearTimeout(uhr); ok(res.statusCode); socket.destroy(); });
    req.on('error', (err) => { clearTimeout(uhr); nein(err); });
    req.end();
  });
}

/** Warum steht der Container? Nur bei kaputten Apps gefragt. */
async function warumAus(app) {
  let info;
  try { info = await dockerService.docker.getContainer(app.container_id).inspect(); } catch (err) {
    if (err.statusCode === 404) return 'Den Container der App gibt es nicht mehr. Ein Neustart baut ihn neu.';
    throw err;
  }
  const s = info.State || {};
  if (s.Running && !s.Restarting) return null; // inzwischen wieder da
  if (s.OOMKilled) return `Der App ist der Arbeitsspeicher ausgegangen (höchstens ${Math.round(config.dockerMemoryLimit / 1048576)} MB).`;
  if (s.Restarting) return 'Die App stürzt nach jedem Start gleich wieder ab.';
  return s.ExitCode ? `Die App ist abgestürzt (Fehlercode ${s.ExitCode}).` : 'Die App hat sich beendet.';
}

/** null = alles gut, sonst { art, grund } */
async function pruefe(app, state) {
  if (state !== 'running') {
    const grund = await warumAus(app);
    return grund && { art: 'aus', grund };
  }
  // Apps von früher stehen noch mit dem Namen des Containers in der Datenbank, bis zum ersten Besuch (siehe proxy.js)
  if (app.internal_host?.startsWith('snaphost-') || (app.internal_host || '127.0.0.1') === '127.0.0.1' && (app.internal_port || 3000) === 3000) {
    const ort = await dockerService.getContainerEndpoint(app.container_id, app.container_port || app.internal_port || 3000);
    if (ort) app = { ...app, internal_host: ort.host, internal_port: ort.port };
  }
  try {
    let code = await frage(app, 'HEAD');
    if (code >= 500) code = await frage(app, 'GET'); // manche Apps können HEAD nicht
    return code >= 500 ? { art: 'stumm', grund: `Die Startseite meldet den Fehler ${code}.` } : null;
  } catch {
    const ort = await dockerService.getContainerEndpoint(app.container_id, app.internal_port);
    if (ort && ort.port !== app.internal_port) return { art: 'stumm', grund: 'Die App ist nach einem Absturz unter einem anderen Anschluss wieder da. Ein Neustart behebt das.' };
    return { art: 'stumm', grund: 'Die App läuft, antwortet aber nicht.' };
  }
}

const zuPruefen = () => appDb.listApps().filter((a) => a.type === 'docker' && a.status === 'running' && a.container_id);

async function runde(nurAuffaellige) {
  if (!dockerService.isAvailable) { docker = { ok: false, grund: 'Docker ist nicht erreichbar.' }; faelle.clear(); return; }
  let container;
  try {
    container = new Map((await mitFrist(dockerService.docker.listContainers({ all: true }), 15000)).map((c) => [c.Id, c.State]));
    docker = { ok: true, grund: null };
  } catch (err) {
    docker = { ok: false, grund: 'Docker antwortet nicht.' }; // liegt nicht an den Apps
    console.warn('[Zustand] Docker:', err.message);
    return;
  }
  const alle = zuPruefen();
  for (const id of faelle.keys()) if (!alle.some((a) => a.id === id)) faelle.delete(id);
  const liste = nurAuffaellige ? alle.filter((a) => faelle.has(a.id)) : alle;
  await Promise.all(Array.from({ length: GLEICHZEITIG }, async () => {
    for (let app = liste.shift(); app; app = liste.shift()) {
      const stand = faelle.get(app.id);
      let fund;
      try { fund = await pruefe(app, container.get(app.container_id)); } catch (err) { console.warn(`[Zustand] ${app.subdomain}:`, err.message); continue; }
      const jetzt = appDb.getAppById(app.id);
      // Während der Prüfung angehalten, neu gestartet oder neu gebaut: das Ergebnis gilt nicht mehr
      if (!jetzt || jetzt.deleted_at || jetzt.status !== 'running' || jetzt.container_id !== app.container_id || jetzt.internal_port !== app.internal_port || faelle.get(app.id) !== stand) continue;
      if (!fund) { faelle.delete(app.id); continue; }
      const gleich = stand?.container === app.container_id && stand.art === fund.art;
      const bekannt = stand && stand.mal >= VERSUCHE[stand.art];
      faelle.set(app.id, { container: app.container_id, ...fund, mal: gleich || bekannt ? stand.mal + 1 : 1, seit: stand?.seit || new Date().toISOString() });
    }
  }));
  if (!nurAuffaellige) zuletzt = new Date().toISOString();
}

let naechsteVolle = 0;
function plane(ms) {
  clearTimeout(uhr);
  if (!gestartet) return;
  uhr = setTimeout(async () => {
    const voll = Date.now() >= naechsteVolle;
    if (voll) naechsteVolle = Date.now() + ALLE_MS;
    laeuft = runde(!voll).catch((err) => console.warn('[Zustand]', err.message));
    await laeuft;
    laeuft = null;
    const unklar = [...faelle.values()].some((f) => f.mal < VERSUCHE[f.art]);
    plane(Math.max(20, Math.min(unklar ? NOCHMAL_MS : Infinity, naechsteVolle - Date.now())));
  }, ms);
  uhr.unref();
}

export const gesundheit = {
  start() {
    if (gestartet) return;
    gestartet = true;
    plane(ERSTE_MS);
  },
  stop() { gestartet = false; clearTimeout(uhr); },

  /** Nach einem Neustart: der alte Befund gilt nicht mehr. */
  vergiss(appId) { faelle.delete(appId); },

  /** { reason, since, kind } einer App, die laufen sollte und es nicht tut, sonst null. */
  problem(app) {
    const f = faelle.get(app.id);
    if (!f || app.status !== 'running' || f.container !== app.container_id || f.mal < VERSUCHE[f.art]) return null;
    return { kind: f.art === 'aus' ? 'crashed' : 'silent', reason: f.grund, since: f.seit };
  },

  docker: () => (docker.ok === null ? { ok: dockerService.isAvailable, grund: dockerService.isAvailable ? null : 'Docker ist nicht erreichbar.' } : docker),
  zuletztGeprueft: () => zuletzt
};
