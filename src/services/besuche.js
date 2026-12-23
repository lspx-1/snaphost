import { appDb, db, tx } from '../db.js';

/**
 * Besucherzahlen: Seitenaufrufe je App und Tag. Nur eine Zahl, keine Adressen, keine Geräte, nichts über Personen.
 * Gezählt wird im Speicher und gebündelt geschrieben, damit keine Seite auf die Datenbank wartet.
 */

const SCHREIBEN_ALLE_MS = Math.max(50, parseInt(process.env.STATS_FLUSH_MS || '60000', 10) || 60000);
const BEHALTEN_TAGE = 370;
const STUNDE = 3600000;

// Der Server läuft vielleicht in einer anderen Zeitzone als der Nutzer: „heute“ soll sein Tag sein
let uhr;
try {
  uhr = new Intl.DateTimeFormat('sv-SE', { timeZone: process.env.STATS_TIMEZONE || 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
} catch {
  uhr = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' });
}
/** Kalendertag „2026-12-23“, zurueck = so viele Tage davor. */
export function tag(zurueck = 0, jetzt = Date.now()) {
  const heute = uhr.format(jetzt);
  return zurueck ? new Date(Date.parse(`${heute}T00:00:00Z`) - zurueck * 24 * STUNDE).toISOString().slice(0, 10) : heute;
}

const sql = {
  dazu: db.prepare('INSERT INTO visits_daily (app_id, day, views) VALUES (?, ?, ?) ON CONFLICT (app_id, day) DO UPDATE SET views = views + excluded.views'),
  verlauf: db.prepare('SELECT day, views FROM visits_daily WHERE app_id = ? AND day >= ? ORDER BY day'),
  summen: db.prepare('SELECT app_id, SUM(views) AS views, SUM(CASE WHEN day = ? THEN views ELSE 0 END) AS today FROM visits_daily WHERE day >= ? GROUP BY app_id'),
  jeTag: db.prepare('SELECT v.day, SUM(v.views) AS views FROM visits_daily v JOIN apps a ON a.id = v.app_id AND a.deleted_at IS NULL WHERE v.day >= ? GROUP BY v.day ORDER BY v.day'),
  alt: db.prepare('DELETE FROM visits_daily WHERE day < ? OR app_id NOT IN (SELECT id FROM apps)')
};

let zahlen = new Map(); // app_id → { Tag → Aufrufe }, noch nicht gespeichert

const BOT = /bot|crawl|spider|slurp|monitor|preview|scan|curl|wget|python|go-http|headless|facebookexternalhit|whatsapp|telegram/i;

/** Ruft hier ein Mensch eine Seite auf? Bilder, Skripte, Vorabladen, eingebettete eigene Rahmen und Suchmaschinen zählen nicht. */
export function istSeitenaufruf({ method, headers: h }) {
  if (method !== 'GET' || BOT.test(h['user-agent'] || '')) return false;
  if (/prefetch|preview/i.test(`${h['sec-purpose'] || ''} ${h.purpose || ''} ${h['x-moz'] || ''}`)) return false;
  const ziel = h['sec-fetch-dest'];
  if (!ziel) return /text\/html/i.test(h.accept || ''); // ältere Browser
  return ziel === 'document' || (ziel === 'iframe' && h['sec-fetch-site'] === 'cross-site'); // in eine fremde Seite eingebaut
}

export function sichern() {
  if (!zahlen.size) return;
  const paket = zahlen;
  zahlen = new Map();
  try {
    tx(() => { for (const [id, tage] of paket) for (const [t, n] of Object.entries(tage)) sql.dazu.run(id, t, n); });
  } catch (err) {
    for (const [id, tage] of paket) for (const [t, n] of Object.entries(tage)) merke(id, t, n); // beim nächsten Mal
    console.warn('[Besuche] Nicht gespeichert:', err.message);
  }
}

function merke(id, t, n = 1) {
  const tage = zahlen.get(id) || {};
  tage[t] = (tage[t] || 0) + n;
  zahlen.set(id, tage);
}

function aufraeumen() {
  try { sql.alt.run(tag(BEHALTEN_TAGE)); } catch (err) { console.warn('[Besuche] Aufräumen:', err.message); }
}

/** Jeder Tag des Zeitraums, auch die ohne Besuch. */
function lueckenlos(zeilen, tage) {
  const je = new Map(zeilen.map((z) => [z.day, z.views]));
  return Array.from({ length: tage }, (_, i) => tag(tage - 1 - i)).map((day) => ({ day, views: je.get(day) || 0 }));
}
const summe = (liste) => liste.reduce((s, x) => s + x.views, 0);

let uhren = [];

export const besuche = {
  start() {
    if (uhren.length) return;
    if (!appDb.getSetting('stats_since')) appDb.setSetting('stats_since', tag());
    aufraeumen();
    uhren = [setInterval(sichern, SCHREIBEN_ALLE_MS), setInterval(aufraeumen, 12 * STUNDE)];
    uhren.forEach((u) => u.unref());
    process.on('exit', sichern); // node:sqlite schreibt sofort, das klappt auch noch beim Beenden
  },

  /** Zählt, sobald die Seite wirklich ausgeliefert ist. Fehlerseiten und Weiterleitungen zählen nicht. */
  zaehle(req, res, appId) {
    if (!istSeitenaufruf(req)) return;
    res.once('finish', () => {
      const s = res.statusCode;
      if (s === 304 || (s >= 200 && s < 300 && /html/i.test(String(res.getHeader('content-type') || '')))) merke(appId, tag());
    });
  },

  /** Erster Tag, seit dem gezählt wird. */
  seit: () => appDb.getSetting('stats_since') || tag(),

  app(appId, tage = 30) {
    sichern();
    const days = lueckenlos(sql.verlauf.all(appId, tag(tage - 1)), tage);
    return { days, today: days.at(-1).views, total: summe(days) };
  },

  /** Alle Apps, meistbesuchte zuerst. */
  alle(tage = 30) {
    sichern();
    const von = tag(tage - 1);
    const je = new Map(sql.summen.all(tag(), von).map((z) => [z.app_id, z]));
    const apps = appDb.listApps().map((a) => ({ id: a.id, subdomain: a.subdomain, title: a.title, views: je.get(a.id)?.views || 0, today: je.get(a.id)?.today || 0 }))
      .sort((a, b) => b.views - a.views || (a.subdomain < b.subdomain ? -1 : 1));
    const days = lueckenlos(sql.jeTag.all(von), tage);
    return { days, today: days.at(-1).views, total: summe(days), apps };
  }
};
