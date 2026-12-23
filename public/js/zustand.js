// Der Zustand der Oberfläche: geladene Daten, Abonnenten, sofortige Änderungen mit Speichern im Hintergrund.
//
// daten            { apps, folders, info, trashCount, canUndo, wallpaper, tiles, sortRules, geladen }
// lade()           holt /api/home neu (mit ETag), meldet Änderungen an alle Abonnenten
// abonniere(fn)    fn() bei jeder Änderung
// app(id|subdomain), ordner(id|Name), inOrdner(id), ORDNER_ABGELAUFEN
// ordne({ folders, moves, removeEmptyFolders }, text)   Sortieren: sofort sichtbar, dann gespeichert, mit „Rückgängig“
// wegwerfen(apps)  in den Papierkorb, mit „Rückgängig“
// optimistisch(lokal, senden)   beliebige eigene Änderung in derselben Warteschlange
import { api, sende, hole } from './api.js';
import { melde, kurz, setzUhr, zeit, abgelaufen, mehrzahl } from './teile.js';

export const ORDNER_ABGELAUFEN = 'abgelaufen';
export const DOCK_MAX = 6;
export const daten = { apps: [], folders: [], info: {}, trashCount: 0, canUndo: false, wallpaper: null, tiles: {}, sortRules: [], geladen: false };

const leute = new Set();
export const abonniere = fn => { leute.add(fn); return () => leute.delete(fn); };
export const benachrichtige = art => leute.forEach(f => f(art));

const nachPlatz = (a, b) => (a.position ?? 0) - (b.position ?? 0) || zeit(b.created_at) - zeit(a.created_at);
export const app = s => daten.apps.find(a => a.id === s) || daten.apps.find(a => a.subdomain === s);
// „neu:Name“ ist ein Ordner, den der Server noch nicht bestätigt hat
export const ordner = s => s && (daten.folders.find(o => o.id === s) || daten.folders.find(o => gleich(o.name, String(s).replace(/^neu:/, ''))));
const gleich = (a, b) => String(a).trim().toLocaleLowerCase('de') === String(b).trim().toLocaleLowerCase('de');
export const alleOrdner = () => [...daten.folders].sort(nachPlatz);
export const inOrdner = id => id === ORDNER_ABGELAUFEN
  ? daten.apps.filter(abgelaufen).sort((a, b) => zeit(b.expires_at) - zeit(a.expires_at))
  : daten.apps.filter(a => a.folderId === id && !abgelaufen(a)).sort(nachPlatz);
export const imDock = (max = DOCK_MAX) => daten.apps.filter(a => a.dock && !abgelaufen(a)).sort(nachPlatz).slice(0, max);
export const lose = (max = DOCK_MAX) => { const d = new Set(imDock(max)); return daten.apps.filter(a => !abgelaufen(a) && !d.has(a) && !ordner(a.folderId)).sort(nachPlatz); };
/** Ordner, in dem die App zu sehen ist: Ordner-Objekt, ORDNER_ABGELAUFEN oder null */
export const wo = a => abgelaufen(a) ? ORDNER_ABGELAUFEN : ordner(a.folderId) || null;
export const woText = a => abgelaufen(a) ? 'Abgelaufen' : ordner(a.folderId)?.name || (a.dock ? 'Dock' : 'Startseite');

/* Laden */
const SPEICHER = 'snapHome', ETAG = 'snapHomeEtag';
let etag = '', letzterText = '', laeuft = null, nochmal = false;
function setze(text) {
  const j = JSON.parse(text); letzterText = text;
  // dieselben Objekte weiterverwenden: offene Fenster halten Verweise auf ihre App
  const alt = new Map(daten.apps.map(a => [a.id, a]));
  daten.apps = (j.apps || []).map(a => { const v = alt.get(a.id); if (!v) return a; for (const k of Object.keys(v)) if (!(k in a)) delete v[k]; return Object.assign(v, a); });
  daten.folders = j.folders || []; daten.info = j.info || {}; daten.wallpaper = j.wallpaper || null;
  daten.tiles = j.tiles || {}; daten.sortRules = j.sortRules || [];
  daten.trashCount = j.trashCount || 0; daten.canUndo = !!j.canUndo; daten.geladen = true;
}
/** Letzte Antwort aus sessionStorage, damit die Startseite sofort steht. */
export function ausSpeicher() {
  try { const t = sessionStorage[SPEICHER]; if (!t) return false; setze(t); etag = sessionStorage[ETAG] || ''; return true; } catch { return false; }
}
export const vergiss = () => { etag = letzterText = ''; stand++; daten.apps = []; daten.folders = []; daten.trashCount = 0; daten.geladen = false; try { sessionStorage.removeItem(SPEICHER); sessionStorage.removeItem(ETAG); } catch {} };

export function lade() {
  if (laeuft) { nochmal = true; return laeuft; }
  return laeuft = (async () => {
    try {
      do {
        nochmal = false;
        if (offen) { await leer(); }
        const vorher = stand;
        const r = await api('/api/home', { roh: true, kopf: etag ? { 'If-None-Match': etag } : {} });
        if (r.status === 304) { zurueckAufServer(vorher); continue; }
        const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = {}; }
        if (!r.ok) { const e = new Error(j.error || 'Die Startseite ließ sich nicht laden.'); e.status = r.status; throw e; }
        if (vorher !== stand || offen) { nochmal = true; continue; } // inzwischen wurde etwas geändert
        setzUhr(j.now);
        const neu = r.headers.get('ETag') || '';
        // `now` ändert sich bei jedem Aufruf, zählt also nicht als Änderung
        const ohneZeit = t => t.replace(/"now":("[^"]*"|\d+),?/, '');
        const anders = unrein || ohneZeit(text) !== ohneZeit(letzterText);
        etag = neu;
        if (anders) setze(text);
        unrein = false;
        try { sessionStorage[SPEICHER] = text; sessionStorage[ETAG] = neu; } catch {}
        if (anders) benachrichtige('geladen');
      } while (nochmal);
      return daten;
    } finally { laeuft = null; }
  })();
}
// 304 nach einer örtlichen Änderung: der Server hat weiter den alten Stand
function zurueckAufServer(vorher) { if (unrein && vorher === stand && !offen && letzterText) { setze(letzterText); unrein = false; benachrichtige('geladen'); } }

/* Warteschlange: eine Änderung nach der anderen, Reihenfolge bleibt */
let kette = Promise.resolve(), offen = 0, stand = 0, unrein = false;
const leer = async () => { while (offen) await kette; };
export const speichertGerade = () => offen > 0;
export function optimistisch(lokal, senden) {
  stand++; unrein = true; lokal?.(); benachrichtige('lokal');
  offen++;
  const p = kette.then(senden);
  kette = p.catch(e => { melde(e.status === 401 ? 'Bitte melde dich neu an.' : 'Nicht gespeichert: ' + e.message); etag = ''; }).then(() => { offen--; if (!offen) lade().catch(() => {}); });
  return p;
}
addEventListener('beforeunload', e => { if (offen) e.preventDefault(); });

/* Sortieren */
const bild = () => ({ f: daten.folders.map(o => ({ ...o })), a: new Map(daten.apps.map(a => [a.id, { folderId: a.folderId, position: a.position, dock: a.dock, title: a.title, icon: a.icon }])) });
const zurueck = b => { daten.folders = b.f.map(o => ({ ...o })); for (const a of daten.apps) Object.assign(a, b.a.get(a.id) || {}); };

function wendeAn({ folders = [], moves = [], removeEmptyFolders }) {
  const finde = n => ordner(n);
  const lege = n => { const o = { id: 'neu:' + n, name: n, position: Math.max(0, ...daten.folders.map(x => x.position ?? 0)) + 1, count: 0 }; daten.folders.push(o); return o; };
  for (const f of folders) { const o = finde(f.name) || lege(f.name); if (f.rename) o.name = f.rename; if (f.position != null) o.position = f.position; }
  for (const m of moves) {
    const a = app(m.app); if (!a) continue;
    if (m.folder !== undefined) a.folderId = m.folder == null ? null : (finde(m.folder) || lege(m.folder)).id;
    for (const k of ['position', 'dock', 'title', 'icon']) if (m[k] !== undefined) a[k] = m[k];
  }
  if (removeEmptyFolders) daten.folders = daten.folders.filter(o => daten.apps.some(a => a.folderId === o.id));
}

export function ordne(plan, text) {
  const vorher = bild(); let id;
  const p = optimistisch(() => wendeAn(plan), async () => { const r = await sende('/api/organize', { reason: text || 'Sortiert', ...uebersetze(plan) }); id = r.undoId; return r; });
  p.catch(() => {});
  if (text) melde(text, 'Rückgängig', () => {
    optimistisch(() => zurueck(vorher), async () => { if (id) await sende('/api/organize/undo', { id }); }).then(() => melde('Zurückgenommen'), () => {});
  });
  return p;
}
// Örtlich angelegte Ordner haben noch keine echte id: der Server kennt sie unter ihrem Namen
const uebersetze = p => ({ ...p, moves: p.moves?.map(m => typeof m.folder === 'string' && m.folder.startsWith('neu:') ? { ...m, folder: daten.folders.find(o => o.id === m.folder)?.name || m.folder.slice(4) } : m) });

/** Letzte Sortierung zurücknehmen, auch die eines AI-Agenten. */
export const letzteZurueck = () => optimistisch(null, () => sende('/api/organize/undo', {})).then(() => melde('Letzte Sortierung zurückgenommen'), () => {});

/** Platz zwischen zwei Nachbarn. liste = sortierte Apps oder Ordner ohne die bewegten, i = Einfügestelle, n = Anzahl. */
export function plaetze(liste, i, n = 1) {
  const p = x => x?.position ?? 0;
  if (!liste.length) return Array.from({ length: n }, (_, k) => k + 1);
  if (i <= 0) return Array.from({ length: n }, (_, k) => p(liste[0]) - n + k);
  if (i >= liste.length) return Array.from({ length: n }, (_, k) => p(liste.at(-1)) + 1 + k);
  const a = p(liste[i - 1]), s = (p(liste[i]) - a) / (n + 1);
  return s > 1e-7 ? Array.from({ length: n }, (_, k) => a + s * (k + 1)) : null; // null: Liste muss neu nummeriert werden
}
/** moves, um `was` (Apps) an Stelle i in `liste` zu setzen; nummeriert neu, wenn kein Platz ist. */
export function setzeAn(liste, was, i, mehr = {}) {
  const rest = liste.filter(a => !was.includes(a)), vor = liste.slice(0, i).filter(a => was.includes(a)).length, j = i - vor;
  const p = plaetze(rest, j, was.length);
  if (p) return was.map((a, k) => ({ app: a.id, position: p[k], ...mehr }));
  const neu = [...rest.slice(0, j), ...was, ...rest.slice(j)];
  return neu.map((a, k) => ({ app: a.id, position: k + 1, ...(was.includes(a) ? mehr : {}) }));
}
/** ziel: Ordner-id oder Name (wird sonst angelegt). ausDock nimmt die Apps zugleich aus dem Dock. */
export function inOrdnerTun(apps, ziel, text, ausDock) {
  const o = ordner(ziel), ende = Math.max(0, ...(o ? inOrdner(o.id) : []).map(x => x.position ?? 0));
  return ordne({ moves: apps.map((a, k) => ({ app: a.id, folder: ziel, position: ende + 1 + k, ...(ausDock ? { dock: false } : {}) })) }, text ?? `${wer(apps)} ${apps.length === 1 ? 'liegt' : 'liegen'} jetzt in „${o?.name || ziel}“`);
}
export const aufStartseite = (apps, text) => ordne({ moves: setzeAn(lose(), apps, 0, { folder: null, dock: false }) }, text ?? `${wer(apps)} ${apps.length === 1 ? 'liegt' : 'liegen'} jetzt auf der Startseite`);
export const wer = apps => apps.length === 1 ? kurz(apps[0]) : mehrzahl(apps.length, 'App', 'Apps');

export const freierOrdnerName = (wunsch = 'Neuer Ordner') => { if (!ordner(wunsch)) return wunsch; let k = 2; while (ordner(`${wunsch} ${k}`)) k++; return `${wunsch} ${k}`; };
export function ordnerWeg(o) {
  const n = inOrdner(o.id).length;
  const vorher = bild(); let undo;
  // über organize lösen, damit „Rückgängig“ Ordner und Inhalt gemeinsam zurückholt
  optimistisch(() => { for (const a of daten.apps) if (a.folderId === o.id) a.folderId = null; daten.folders = daten.folders.filter(x => x !== o && x.id !== o.id); },
    async () => { const echt = ordner(o.name) || o; const r = await api('/api/folders/' + encodeURIComponent(echt.id.startsWith('neu:') ? await echteId(o.name) : o.id), { method: 'DELETE' }); undo = r.undoId; }).catch(() => {});
  melde(`Ordner „${o.name}“ gelöscht${n ? ', ' + (n === 1 ? 'die App liegt' : 'die Apps liegen') + ' auf der Startseite' : ''}`, 'Rückgängig', () => {
    optimistisch(() => zurueck(vorher), async () => {
      if (undo) return sende('/api/organize/undo', { id: undo });
      return sende('/api/organize', { reason: 'Ordner zurückgeholt', folders: [{ name: o.name, position: o.position }], moves: [...vorher.a].filter(([, x]) => x.folderId === o.id).map(([id, x]) => ({ app: id, folder: o.name, position: x.position })) });
    }).catch(() => {});
  });
}
const echteId = async name => (await hole('/api/home')).folders.find(f => gleich(f.name, name))?.id || '';
export const ordnerName = (o, name) => ordner(name) && ordner(name) !== o ? melde(`Einen Ordner „${name}“ gibt es schon`) : ordne({ folders: [{ name: o.name, rename: name }] }, `Ordner heißt jetzt „${name}“`);

/* Papierkorb */
export function wegwerfen(apps, text) {
  const ids = apps.map(a => a.id), alle = daten.apps, n = daten.trashCount;
  optimistisch(() => { daten.apps = daten.apps.filter(a => !ids.includes(a.id)); daten.trashCount += ids.length; }, () => sende('/api/trash', { apps: ids })).catch(() => {});
  melde(text ?? `${wer(apps)} ${apps.length === 1 ? 'liegt' : 'liegen'} im Papierkorb`, 'Rückgängig', () => {
    optimistisch(() => { daten.apps = [...daten.apps, ...alle.filter(a => ids.includes(a.id))]; daten.trashCount = n; },
      async () => { for (const id of ids) await sende(`/api/trash/${encodeURIComponent(id)}/restore`); }).then(() => melde('Zurückgeholt'), () => {});
  });
}
