/**
 * Startet ein unsichtbares Chrome für die Vorschaubilder und spricht mit ihm über das DevTools-Protokoll.
 *
 * Lokal läuft Chrome als Kindprozess an einer Pipe: stirbt SnapHost, schließt sich die Pipe und Chrome beendet sich selbst.
 * Ohne installiertes Chrome startet ein abgesicherter Docker-Container, erreichbar nur über 127.0.0.1 (WebSocket).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawn, spawnSync } from 'child_process';
import tar from 'tar-fs';
import { config } from '../config.js';
import { dockerService } from './docker.js';

const BASIS_IMAGE = 'chromedp/headless-shell:stable';
const EIGENES_IMAGE = 'snaphost-vorschau:1';
const DOCKERFILE = `FROM ${BASIS_IMAGE}
USER root
RUN apt-get update && apt-get install -y --no-install-recommends fonts-liberation fonts-noto-color-emoji && rm -rf /var/lib/apt/lists/*
`;
const CONTAINER_LEBEN_S = 900; // Notbremse im Container selbst, falls SnapHost hart beendet wird
const LABEL = 'snaphost.vorschau';
const LABEL_WERT = crypto.createHash('sha1').update(config.dataDir).digest('hex').slice(0, 12);

const schlaf = (ms) => new Promise((ok) => setTimeout(ok, ms));

const ARGUMENTE = [
  '--no-first-run', '--no-default-browser-check', '--no-pings', '--disable-background-networking', '--disable-component-update',
  '--disable-default-apps', '--disable-extensions', '--disable-sync', '--metrics-recording-only', '--disable-breakpad',
  '--disable-domain-reliability', '--disable-client-side-phishing-detection', '--password-store=basic', '--use-mock-keychain',
  // Stumm, keine Rückfragen, keine neuen Fenster, kein Abspielen von allein
  '--mute-audio', '--deny-permission-prompts', '--block-new-web-contents', '--autoplay-policy=user-gesture-required',
  // Eingebettete Seiten im selben Prozess: so gelten die Sperren (Zeiger, Dialoge) auch dort
  '--disable-site-isolation-trials',
  '--disable-features=IsolateOrigins,site-per-process,Translate,MediaRouter,OptimizationHints,AutofillServerCommunication',
  // Überall dieselbe Software-Grafik, damit WebGL auch ohne Grafikkarte ein Bild ergibt
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--force-color-profile=srgb', '--hide-scrollbars',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--js-flags=--max-old-space-size=512', '--lang=de-DE'
];

/** Schlanke CDP-Verbindung: Aufrufe mit Zeitgrenze, Ereignisse mit Zuhörern. */
class Verbindung {
  #nr = 0;
  #offen = new Map();
  #hoerer = new Set();
  #senden;
  zu = false;

  constructor(senden) { this.#senden = senden; }

  ruf(method, params = {}, sessionId, ms = 20000) {
    if (this.zu) return Promise.reject(new Error('Browser ist beendet'));
    const id = ++this.#nr;
    return new Promise((ok, nein) => {
      const uhr = setTimeout(() => { this.#offen.delete(id); nein(new Error(`${method} antwortet nicht`)); }, ms);
      this.#offen.set(id, { ok, nein, uhr, method });
      try { this.#senden(JSON.stringify({ id, method, params, sessionId })); } catch (err) { clearTimeout(uhr); this.#offen.delete(id); nein(err); }
    });
  }

  /** Zuhören; gibt eine Funktion zum Abmelden zurück. */
  hoere(fn) { this.#hoerer.add(fn); return () => this.#hoerer.delete(fn); }

  empfange(text) {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (m.id) {
      const o = this.#offen.get(m.id);
      if (!o) return;
      this.#offen.delete(m.id);
      clearTimeout(o.uhr);
      if (m.error) o.nein(new Error(`${o.method}: ${m.error.message}`)); else o.ok(m.result);
      return;
    }
    for (const fn of this.#hoerer) { try { fn(m); } catch (err) { console.warn('[Vorschau] Ereignis:', err.message); } }
  }

  schliesse() {
    if (this.zu) return;
    this.zu = true;
    for (const o of this.#offen.values()) { clearTimeout(o.uhr); o.nein(new Error('Browser ist beendet')); }
    this.#offen.clear();
    this.#hoerer.clear();
  }
}

// ---------------------------------------------------------------- Lokales Chrome

export function findeChrome() {
  const e = process.env;
  const orte = config.chromePath ? [config.chromePath] : process.platform === 'win32'
    ? [e.ProgramFiles, e['ProgramFiles(x86)'], e.LOCALAPPDATA].filter(Boolean).flatMap((d) => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Chromium/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')])
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium']
      : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/lib/chromium/chromium', '/headless-shell/headless-shell'];
  return orte.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}

const PROFIL = 'snaphost-chrome-';
const lokale = new Set();
// Letzte Sicherung bei process.exit(); im Normalfall räumt beende() auf
process.on('exit', () => { for (const k of lokale) toete(k); });

function toete(kind) {
  if (kind.exitCode !== null || kind.signalCode) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(kind.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 });
    else process.kill(-kind.pid, 'SIGKILL');
  } catch { try { kind.kill('SIGKILL'); } catch { /* schon weg */ } }
}

async function starteLokal(programm) {
  const profil = fs.mkdtempSync(path.join(os.tmpdir(), `${PROFIL}${process.pid}-`));
  const args = ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profil}`, '--disable-dev-shm-usage', ...ARGUMENTE];
  if (process.getuid?.() === 0) args.push('--no-sandbox'); // Chrome verweigert sonst den Start als root
  const kind = spawn(programm, [...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
  lokale.add(kind);
  const [, , , hin, her] = kind.stdio;
  const v = new Verbindung((t) => hin.write(t + '\0'));
  let teile = [];
  her.on('data', (b) => {
    let i, von = 0;
    while ((i = b.indexOf(0, von)) >= 0) { teile.push(b.subarray(von, i)); v.empfange(Buffer.concat(teile).toString('utf8')); teile = []; von = i + 1; }
    if (von < b.length) teile.push(b.subarray(von));
  });
  for (const s of [hin, her]) s.on('error', () => v.schliesse());
  const ende = new Promise((ok) => { kind.once('exit', ok); kind.once('error', ok); }).then(() => { lokale.delete(kind); v.schliesse(); });
  try { if (kind.pid) os.setPriority(kind.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* nur Höflichkeit */ }

  return {
    art: 'chrome', v,
    async beende() {
      if (!v.zu) await v.ruf('Browser.close', {}, undefined, 1500).catch(() => {});
      await Promise.race([ende, schlaf(2000)]);
      toete(kind);
      await Promise.race([ende, schlaf(3000)]);
      v.schliesse();
      await fs.promises.rm(profil, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => {});
    }
  };
}

/** Profile, die ein hart beendeter SnapHost liegen ließ. */
function raeumeProfile() {
  for (const n of fs.readdirSync(os.tmpdir())) {
    const pid = n.startsWith(PROFIL) && parseInt(n.slice(PROFIL.length), 10);
    if (!pid || pid === process.pid) continue;
    try { process.kill(pid, 0); } catch (err) { if (err.code === 'ESRCH') fs.promises.rm(path.join(os.tmpdir(), n), { recursive: true, force: true }).catch(() => {}); }
  }
}

// ---------------------------------------------------------------- Docker

async function hatImage(name) {
  try { return await dockerService.docker.getImage(name).inspect(); } catch (err) { if (err.statusCode === 404) return null; throw err; }
}

const fortschritt = (strom) => new Promise((ok, nein) => {
  let fehler = null;
  dockerService.docker.modem.followProgress(strom, (err) => (err || fehler ? nein(err || new Error(fehler)) : ok()), (p) => { if (p.error) fehler = p.error; });
});

async function ziehe(name) {
  console.log(`[Vorschau] Lade Docker-Image ${name} ...`);
  await fortschritt(await dockerService.docker.pull(name));
  return hatImage(name);
}

let imageLaeuft = null;
/** Image bereitstellen: eigenes (mit Schriften) bauen, sonst das nackte Basis-Image nehmen. */
function image() {
  imageLaeuft ??= (async () => {
    if (config.previewImage) return [config.previewImage, await hatImage(config.previewImage) || await ziehe(config.previewImage)];
    const da = await hatImage(EIGENES_IMAGE);
    if (da) return [EIGENES_IMAGE, da];
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snaphost-image-'));
    try {
      console.log(`[Vorschau] Baue ${EIGENES_IMAGE} (einmalig, dauert ein paar Minuten) ...`);
      fs.writeFileSync(path.join(dir, 'Dockerfile'), DOCKERFILE);
      await fortschritt(await dockerService.docker.buildImage(tar.pack(dir), { t: EIGENES_IMAGE, pull: 'true' }));
      return [EIGENES_IMAGE, await hatImage(EIGENES_IMAGE)];
    } catch (err) {
      console.warn('[Vorschau] Eigenes Image ging nicht, nehme das Basis-Image ohne Zusatzschriften:', err.message);
      return [BASIS_IMAGE, await hatImage(BASIS_IMAGE) || await ziehe(BASIS_IMAGE)];
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  })();
  imageLaeuft.catch(() => { imageLaeuft = null; });
  return imageLaeuft;
}

export function containerOptionen(name, info) {
  const einstieg = info?.Config?.Entrypoint;
  const mb = 1024 * 1024;
  return {
    name: `snaphost-vorschau-${crypto.randomBytes(5).toString('hex')}`,
    Image: name,
    // timeout beendet den Container auch dann, wenn SnapHost nicht mehr dazu kommt
    ...(einstieg?.length ? { Entrypoint: ['timeout', '-k', '5', String(CONTAINER_LEBEN_S), ...einstieg] } : {}),
    Cmd: [...ARGUMENTE, '--no-sandbox', '--user-data-dir=/tmp/profil'],
    Env: ['HOME=/tmp', 'XDG_CACHE_HOME=/tmp', 'XDG_CONFIG_HOME=/tmp', 'TZ=Europe/Berlin'],
    User: '65534:65534',
    Labels: { [LABEL]: LABEL_WERT },
    ExposedPorts: { '9222/tcp': {} },
    HostConfig: {
      PortBindings: { '9222/tcp': [{ HostIp: '127.0.0.1', HostPort: '' }] },
      NetworkMode: 'bridge', // bewusst nicht im Netz der Apps
      AutoRemove: true,
      Init: true,
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges:true'],
      ReadonlyRootfs: true,
      Tmpfs: { '/tmp': 'rw,nosuid,nodev,size=256m,mode=1777' },
      ShmSize: 256 * mb,
      Memory: config.previewMemoryLimit,
      MemorySwap: config.previewMemoryLimit,
      PidsLimit: 512,
      CpuShares: 256, // Apps haben Vorrang
      LogConfig: { Type: 'json-file', Config: { 'max-size': '1m', 'max-file': '1' } }
    }
  };
}

const entferne = (c) => c.remove({ force: true, v: true }).catch((err) => { if (![404, 409].includes(err.statusCode)) console.warn('[Vorschau] Container bleibt liegen:', err.message); });

/** Container eines früheren SnapHost-Laufs mit demselben Datenordner entfernen. */
async function raeumeContainer() {
  const alt = await dockerService.docker.listContainers({ all: true, filters: { label: [`${LABEL}=${LABEL_WERT}`] } });
  await Promise.all(alt.map((c) => entferne(dockerService.docker.getContainer(c.Id))));
  if (alt.length) console.log(`[Vorschau] ${alt.length} alte Vorschau-Container entfernt.`);
}

async function starteDocker() {
  const c = await dockerService.docker.createContainer(containerOptionen(...await image()));
  let ws = null, v = null;
  const beende = async () => {
    v?.schliesse();
    try { ws?.close(); } catch { /* schon zu */ }
    await entferne(c);
  };
  try {
    await c.start();
    const port = (await c.inspect()).NetworkSettings.Ports['9222/tcp'][0].HostPort;
    let adresse = null;
    for (const bis = Date.now() + 20000; !adresse;) {
      try { adresse = (await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) })).json()).webSocketDebuggerUrl; } catch (err) {
        if (Date.now() > bis) throw new Error(`Chrome im Container antwortet nicht (${err.message})`);
        await schlaf(200);
      }
    }
    // Der Pfad kommt vom Container, die Adresse geben wir selbst vor
    ws = new WebSocket(`ws://127.0.0.1:${port}${new URL(adresse).pathname}`);
    v = new Verbindung((t) => ws.send(t));
    ws.addEventListener('message', (e) => v.empfange(e.data));
    ws.addEventListener('close', () => v.schliesse());
    await new Promise((ok, nein) => {
      const uhr = setTimeout(() => nein(new Error('WebSocket öffnet sich nicht')), 8000);
      ws.addEventListener('open', () => { clearTimeout(uhr); ok(); });
      ws.addEventListener('error', () => { clearTimeout(uhr); v.schliesse(); nein(new Error('WebSocket-Fehler')); });
    });
    return { art: 'docker', v, beende, laeuftAb: Date.now() + (CONTAINER_LEBEN_S - 180) * 1000 };
  } catch (err) { await beende(); throw err; }
}

// ---------------------------------------------------------------- Auswahl

/** 'chrome', 'docker' oder null. Räumt beim ersten Aufruf Reste früherer Läufe weg. */
export async function welcherBrowser() {
  if (findeChrome()) { try { raeumeProfile(); } catch { /* nicht wichtig */ } return 'chrome'; }
  if (config.chromePath) { console.warn(`[Vorschau] CHROME_PATH zeigt auf keine Datei: ${config.chromePath}`); return null; }
  try { await dockerService.docker.ping(); } catch { return null; }
  await raeumeContainer().catch((err) => console.warn('[Vorschau] Aufräumen:', err.message));
  return 'docker';
}

export async function starteBrowser(art) {
  const b = art === 'docker' ? await starteDocker() : await starteLokal(findeChrome());
  try { await b.v.ruf('Browser.getVersion', {}, undefined, 40000); } catch (err) { await b.beende(); throw new Error(`Chrome startet nicht (${err.message})`); }
  return b;
}
