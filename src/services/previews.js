/**
 * Vorschaubilder: Warteschlange, Ablage und Beschreibung für die Oberfläche.
 * Läuft komplett nebenher. Kein Fehler hier hält den Server auf; ohne Chrome und Docker gibt es einfach keine Bilder.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { config } from '../config.js';
import { db, safeEqual } from '../db.js';
import { welcherBrowser, starteBrowser } from './chrome.js';
import { nimmAuf, bereiteVor, holeIntern, appOrigin, grundText, FASSUNG } from './aufnahme.js';
import { blicke, pruefeAuftrag, BlickFehler } from './blick.js';
import { Plaetze } from '../utils/plaetze.js';

const KOPF = 'x-snaphost-vorschau';
const SCHLUESSEL = crypto.randomBytes(32).toString('hex'); // nur im Speicher, bei jedem Start neu
const INTERN = Symbol('intern');
const NAMEN = { small: 'small.webp', large: 'large.webp', phone: 'phone.webp' };
const MAX_JE_BROWSER = 25;

// Jedes Chrome darf rund 1 GB nehmen und rechnet auch die Grafik selbst: auf kleinen Servern lieber nacheinander
const GLEICHZEITIG = Math.min(config.previewConcurrency, Math.max(1, Math.floor(os.totalmem() / 2.5e9)), Math.max(1, Math.floor(os.availableParallelism() / 2)));
const plaetze = new Plaetze(GLEICHZEITIG);
// Blicke von Agenten: Cloudflare wartet höchstens 100 Sekunden auf eine Antwort
const BLICK_WARTET_MS = 20000, BLICK_DAUERT_MS = 65000, MAX_BLICKE = 4;
let blickeOffen = 0;

const schlaf = (ms) => new Promise((ok) => { setTimeout(ok, ms).unref(); });
const ordner = (id) => path.join(config.previewsDir, id);
const gueltig = (id) => /^[\w-]{1,64}$/.test(id || '');
const appVon = (id) => db.prepare('SELECT * FROM apps WHERE id = ?').get(id) || null;
const aufnehmbar = (a) => !!a && a.status === 'running' && !a.deleted_at;

// ---------------------------------------------------------------- Ablage

const bekannt = new Map(); // id -> {v, dateien:Set, bg}. Nur dieser Dienst schreibt hier, also darf er sich merken, was da ist.
function ablage(id) {
  let e = bekannt.get(id);
  if (e) return e;
  e = { v: '0', dateien: new Set(), bg: null };
  try {
    let neu = 0;
    for (const n of fs.readdirSync(ordner(id))) { e.dateien.add(n); neu = Math.max(neu, fs.statSync(path.join(ordner(id), n)).mtimeMs); }
    e.v = Math.round(neu).toString(36);
    if (e.dateien.has('symbol.json')) e.bg = JSON.parse(fs.readFileSync(path.join(ordner(id), 'symbol.json'), 'utf8')).bg || null;
  } catch { /* noch keine Bilder */ }
  bekannt.set(id, e);
  return e;
}

/** Erst alles fertig schreiben, dann tauschen: nie ist ein halbes Bild sichtbar. inhalt null löscht. */
async function lege(id, dateien) {
  const dir = ordner(id);
  await fs.promises.mkdir(dir, { recursive: true });
  for (const [name, inhalt] of Object.entries(dateien)) {
    const ziel = path.join(dir, name);
    if (inhalt === undefined) continue;
    if (inhalt === null) { await fs.promises.rm(ziel, { force: true }); continue; }
    await fs.promises.writeFile(ziel + '.neu', inhalt);
    for (let i = 0; ; i++) {
      // Windows verweigert den Tausch, solange gerade jemand das alte Bild liest
      try { await fs.promises.rename(ziel + '.neu', ziel); break; } catch (err) { if (i > 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err; await schlaf(60 * (i + 1)); }
    }
  }
  bekannt.delete(id);
}

const merke = (id, state, { farbe, titel, grund } = {}) => db.prepare('UPDATE apps SET preview_state = ?, preview_at = ?, preview_color = COALESCE(?, preview_color), page_title = COALESCE(?, page_title), preview_error = ?, preview_build = ? WHERE id = ?')
  .run(state, new Date().toISOString(), farbe || null, titel || null, grund || null, FASSUNG, id);

// ---------------------------------------------------------------- Warteschlange

const schlange = []; // ids, vorn zuerst
const laufend = new Map(); // id -> true, wenn danach noch einmal
const versuche = new Map();
let art; // undefined = noch nicht geprüft, null = kein Browser
let arbeiter = 0, gestartet = false, pauseBis = 0, startFehler = 0;

function pumpe() {
  if (!gestartet || art === null || Date.now() < pauseBis) return;
  // Nur so viele Arbeiter dazu, wie Aufträge auf keinen wartenden Arbeiter treffen. Jeder nimmt sich sofort einen Auftrag.
  while (arbeiter < GLEICHZEITIG && arbeiter - laufend.size < schlange.length) {
    arbeiter++;
    arbeite().catch((err) => console.warn('[Vorschau]', err.message)).finally(() => { arbeiter--; if (schlange.length) setImmediate(pumpe); });
  }
}

function pausiere(err) {
  startFehler = 0;
  pauseBis = Date.now() + 10 * 60000;
  console.warn(`[Vorschau] Chrome startet nicht, nächster Versuch in 10 Minuten: ${err.message}`);
  setTimeout(pumpe, 10 * 60000 + 100).unref();
}

async function mitGrenze(arbeit, ms, text) {
  let uhr;
  try { return await Promise.race([arbeit, new Promise((_, nein) => { uhr = setTimeout(() => nein(new Error(text)), ms); })]); } finally { clearTimeout(uhr); }
}

async function arbeite() {
  let browser = null, zahl = 0;
  const weg = async () => { const b = browser; browser = null; zahl = 0; if (b) await b.beende().catch((err) => console.warn('[Vorschau] Beenden:', err.message)); };
  try {
    for (;;) {
      // Kurz warten: folgt gleich noch ein Auftrag, muss Chrome nicht neu starten
      for (let i = 0; !schlange.length && browser && i < 10; i++) await schlaf(200);
      const id = schlange.shift();
      if (!id) return;
      laufend.set(id, false);
      // Der zweite Versuch bekommt den Rechner für sich allein, mehr Zeit und die halbe Auflösung
      const nochmalAllein = versuche.has(id);
      let frei = null;
      try {
        if (nochmalAllein) await weg();
        frei = await plaetze.nimm({ allein: nochmalAllein });
        const app = appVon(id);
        if (!aufnehmbar(app)) continue;
        if (!await erreichbar(app)) throw new Error('App antwortet nicht');
        if (browser && (browser.v.zu || browser.unsauber || zahl >= MAX_JE_BROWSER || Date.now() > (browser.laeuftAb || Infinity))) await weg();
        if (!browser) {
          try {
            browser = await starteBrowser(art);
            await bereiteVor(browser);
          } catch (err) { throw Object.assign(err, { browserSchuld: true }); }
        }
        zahl++;
        let schonDa = null;
        const aufnahme = nimmAuf(browser, app, { [KOPF]: SCHLUESSEL }, async (b) => { await speichere(app, b); schonDa = { ...b, handy: null }; }, { sparsam: nochmalAllein });
        const b = await mitGrenze(aufnahme, config.previewTimeoutMs * (nochmalAllein ? 2 : 1), 'dauert zu lange').catch((err) => {
          if (!schonDa) throw err;
          browser.unsauber = true; // nur das Handybild fehlt, das große steht schon
          return schonDa;
        });
        if (b.state === 'ok') { if (appVon(id)) await lege(id, { 'phone.webp': b.handy }); } else await speichere(app, b);
        versuche.delete(id);
        startFehler = 0;
      } catch (err) {
        await weg();
        if (!err.browserSchuld) misslungen(id, err);
        else {
          // Die App kann nichts dafür: Auftrag behalten und mit neuem Browser weiter
          const zuOft = ++startFehler >= 3;
          if (!zuOft) await schlaf(1500);
          if (!schlange.includes(id)) schlange.unshift(id);
          if (zuOft) { pausiere(err); return; }
        }
      } finally {
        frei?.();
        const nochmal = laufend.get(id);
        laufend.delete(id);
        if (nochmal) previews.enqueue(id);
      }
    }
  } finally { await weg(); }
}

/** Container brauchen nach dem Start einen Moment. Webseiten sind sofort da. */
async function erreichbar(app) {
  const bis = Date.now() + (app.type === 'docker' ? 25000 : 0);
  for (;;) {
    try {
      const a = await holeIntern({ url: appOrigin(app) + '/', headers: { accept: 'text/html' }, schluessel: { [KOPF]: SCHLUESSEL }, nurKopf: true, ms: 8000 });
      if (a.status < 500) return true;
    } catch { /* gleich noch einmal */ }
    if (Date.now() >= bis || !aufnehmbar(appVon(app.id))) return false;
    await schlaf(1000);
  }
}

async function speichere(app, b) {
  if (!appVon(app.id)) return; // während der Aufnahme gelöscht
  const ok = b.state === 'ok';
  await lege(app.id, {
    'small.webp': ok ? b.klein : null, 'large.webp': ok ? b.gross : null, 'phone.webp': ok ? undefined : null, // Handy kommt danach
    'favicon.webp': b.symbol?.bild ?? null, 'symbol.json': b.symbol ? JSON.stringify({ bg: b.symbol.bg }) : null
  });
  merke(app.id, b.state, b);
}

function misslungen(id, err) {
  const app = appVon(id);
  if (!aufnehmbar(app)) return;
  const n = (versuche.get(id) || 0) + 1;
  versuche.set(id, n);
  console.warn(`[Vorschau] ${app.subdomain}: ${err.message}`);
  merke(id, 'fehler', { grund: grundText(err.message) }); // ein älteres Bild bleibt liegen und wird weiter gezeigt
  if (n < 2) setTimeout(() => previews.enqueue(id, { hinten: true }), 60000).unref();
  else versuche.delete(id);
}

/** Alle laufenden Apps ohne aktuelles Bild, zuletzt besuchte zuerst. */
function fehlende() {
  const alt = new Date(Date.now() - 6 * 36e5).toISOString();
  return db.prepare(`
    SELECT a.id, a.preview_state, a.preview_at, a.preview_build, (SELECT MAX(d.created_at) FROM deployments d WHERE d.app_id = a.id) AS stand
    FROM apps a WHERE a.status = 'running' AND a.deleted_at IS NULL
    ORDER BY COALESCE(a.last_hit_at, a.created_at) DESC`).all()
    .filter((a) => !['ok', 'leer', 'fehler'].includes(a.preview_state) || !a.preview_at || (a.stand && a.stand > a.preview_at)
      || (a.preview_state === 'fehler' && (a.preview_at < alt || (a.preview_build || 1) < FASSUNG)) // neue Fassung: einmal neu versuchen
      || (a.preview_state === 'ok' && !ablage(a.id).dateien.has('small.webp')))
    .map((a) => a.id);
}

// ---------------------------------------------------------------- Öffentlich

export const previews = {
  /** Beim Serverstart einmal aufrufen. Kehrt sofort zurück. */
  start() {
    if (gestartet || !config.previewsEnabled) { if (!config.previewsEnabled) art = null; return; }
    setTimeout(async () => {
      try {
        art = await welcherBrowser();
        if (!art) { schlange.length = 0; console.log('[Vorschau] Kein Chrome und kein Docker gefunden, SnapHost läuft ohne Vorschaubilder.'); return; }
        const neu = fehlende().filter((id) => !schlange.includes(id));
        schlange.push(...neu);
        gestartet = true;
        console.log(`[Vorschau] Bereit (${art === 'docker' ? 'Docker-Container' : 'Chrome'})${neu.length ? `, ${neu.length} Bilder werden nachgeholt` : ''}.`);
        pumpe();
      } catch (err) { console.warn('[Vorschau] Start:', err.message); }
    }, 2500).unref();
  },

  /** Keine neuen Aufnahmen mehr. Laufende Browser enden mit dem Prozess. */
  stop() { gestartet = false; schlange.length = 0; },

  /** App (neu) aufnehmen. Wirft nie. false, wenn es nichts aufzunehmen gibt. */
  enqueue(appId, { hinten = false } = {}) {
    try {
      if (art === null || !config.previewsEnabled || !gueltig(appId) || !aufnehmbar(appVon(appId))) return false;
      if (laufend.has(appId)) { laufend.set(appId, true); return true; }
      const i = schlange.indexOf(appId);
      if (i >= 0) { if (hinten) return true; schlange.splice(i, 1); }
      if (hinten) schlange.push(appId); else schlange.unshift(appId);
      pumpe();
      return true;
    } catch (err) { console.warn('[Vorschau] Einreihen:', err.message); return false; }
  },

  /**
   * Ein Agent sieht sich eine laufende App jetzt an. Antwort: ein Ergebnis je Gerät (siehe blick.js).
   * Hat Vorrang vor wartenden Vorschaubildern und wirft BlickFehler mit verständlichem Text.
   */
  async look(app, wunsch) {
    const auftrag = pruefeAuftrag(app, wunsch);
    if (!config.previewsEnabled || art === null) throw new BlickFehler('Auf diesem Server gibt es keinen Browser für Aufnahmen. Dafür braucht SnapHost Docker oder ein installiertes Chrome.', 503);
    if (art === undefined) throw new BlickFehler('SnapHost ist gerade erst gestartet. Versuch es in ein paar Sekunden noch einmal.', 503);
    if (blickeOffen >= MAX_BLICKE) throw new BlickFehler('Es laufen schon mehrere Aufnahmen. Versuch es gleich noch einmal.', 429);
    blickeOffen++;
    let frei = null, browser = null, vorbei = false;
    const fertig = [];
    try {
      frei = await plaetze.nimm({ vor: true, frist: BLICK_WARTET_MS }).catch(() => { throw new BlickFehler('Gerade läuft noch eine schwere Aufnahme. Versuch es in einer Minute noch einmal.', 503); });
      await mitGrenze((async () => {
        let b;
        try { b = await starteBrowser(art); } catch (err) { console.warn('[Blick]', err.message); throw new BlickFehler('Der Browser auf dem Server startet nicht. Versuch es in einer Minute noch einmal.', 503); }
        if (vorbei) { await b.beende(); return; } // zu spät, niemand wartet mehr darauf
        browser = b;
        await bereiteVor(browser);
        await blicke(browser, app, { [KOPF]: SCHLUESSEL }, auftrag, fertig);
      })(), BLICK_DAUERT_MS, 'dauert zu lange');
    } catch (err) {
      if (!fertig.length) {
        if (err instanceof BlickFehler) throw err;
        console.warn(`[Blick] ${app.subdomain}: ${err.message}`);
        throw new BlickFehler(`${grundText(err.message)} Versuch es in einer Minute noch einmal${auftrag.geraete.includes('pc') ? ', am besten nur mit device: "handy"' : ''}${app.type === 'docker' ? '. Was die App selbst meldet, zeigt get_logs' : ''}.`, 502);
      }
      fertig.push({ geraet: auftrag.geraete[fertig.length], fehler: err instanceof BlickFehler ? err.message : grundText(err.message) });
    } finally {
      vorbei = true;
      blickeOffen--;
      // Erst wenn der Browser wirklich weg ist, ist der Platz wieder frei. Die Antwort wartet darauf nicht.
      Promise.resolve(browser?.beende()).catch((err) => console.warn('[Blick] Beenden:', err.message)).finally(() => frei?.());
    }
    return fertig;
  },

  /** Bilder einer endgültig gelöschten App entfernen. Wirft nie. */
  async remove(appId) {
    if (!gueltig(appId)) return;
    const i = schlange.indexOf(appId);
    if (i >= 0) schlange.splice(i, 1);
    bekannt.delete(appId);
    versuche.delete(appId);
    await fs.promises.rm(ordner(appId), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch((err) => console.warn('[Vorschau] Löschen:', err.message));
    bekannt.delete(appId);
  },

  /**
   * Teile für das App-Objekt: {preview, icon}. `app` ist die Zeile aus der Datenbank.
   * icon: das gesetzte Symbol, sonst das der Seite selbst (Favicon), sonst null.
   */
  describe(app) {
    const e = ablage(app.id);
    const url = (n) => (e.dateien.has(NAMEN[n]) ? `/api/apps/${app.id}/preview/${n}?v=${e.v}` : null);
    const bild = { small: url('small'), large: url('large'), phone: url('phone') };
    const misslungen = app.preview_state === 'fehler';
    // Misslingt eine neue Aufnahme, bleibt das alte Bild stehen, `error` sagt warum es nicht aktuell ist
    const state = misslungen && bild.small ? 'ok' : ['ok', 'leer', 'fehler'].includes(app.preview_state) ? app.preview_state : 'offen';
    let icon = null;
    try { icon = typeof app.icon === 'string' ? JSON.parse(app.icon) : app.icon || null; } catch { /* unlesbar: wie keins */ }
    const eigenes = e.dateien.has('icon.webp'), seite = e.dateien.has('favicon.webp');
    if (icon?.kind === 'image' && !icon.url) icon = eigenes || seite ? { ...icon, url: `/api/apps/${app.id}/icon?v=${e.v}` } : null;
    if (!icon && seite) icon = { kind: 'image', url: `/api/apps/${app.id}/icon?v=${e.v}`, bg: e.bg || '#ffffff', auto: true };
    return {
      preview: { state: state === 'ok' && !bild.small ? 'offen' : state, color: app.preview_color || null, ...bild, pending: laufend.has(app.id) || schlange.includes(app.id), ...(misslungen ? { error: app.preview_error || grundText('') } : {}) },
      icon
    };
  },

  /**
   * Kommt die Anfrage von einer eigenen Aufnahme? Dann zählt sie nicht als Besuch und braucht kein Passwort.
   * Entfernt den Schlüssel dabei aus der Anfrage, damit ihn keine App zu sehen bekommt. Darf mehrfach gefragt werden.
   */
  isInternal(req) {
    if (req[INTERN] !== undefined) return req[INTERN];
    const w = req.headers?.[KOPF];
    if (w === undefined) return (req[INTERN] = false);
    delete req.headers[KOPF];
    return (req[INTERN] = safeEqual(w, SCHLUESSEL));
  },

  /** Datei für die Auslieferung oder null. name: small | large | phone | icon */
  file(appId, name) {
    if (!gueltig(appId)) return null;
    const { dateien } = ablage(appId);
    const n = name === 'icon' ? ['icon.webp', 'favicon.webp'].find((x) => dateien.has(x)) : Object.hasOwn(NAMEN, name) && dateien.has(NAMEN[name]) ? NAMEN[name] : null;
    return n ? path.join(ordner(appId), n) : null;
  },

  /** ids aller Apps, die ein (neues) Bild brauchen */
  missing: fehlende,

  status: () => ({ available: !!art, engine: art || null, queued: schlange.length, running: laufend.size })
};
