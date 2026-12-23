import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sqlite from 'node:sqlite';
import { config } from '../config.js';
import { HttpError } from '../utils/errors.js';
import { withAppLock } from '../utils/lock.js';
import { appDir } from './storage.js';

/**
 * Datensicherungen: Kopien von /data einer App in apps/<id>/sicherungen/<sich_…>/data, daneben info.json.
 * Sie liegen im Ordner der App und gehen so mit in den Papierkorb und beim endgültigen Löschen mit weg.
 * Der Container sieht nur data/, an die Sicherungen kommt er nicht heran.
 * Hier: anlegen, auflisten, aussortieren. Zurückholen und Leeren stehen in datentausch.js.
 */

const { promises: fsp } = fs;
const { constants: C } = fs;
const MB = 1024 * 1024;
const TAG = 86400000;
export const AUTO_JE_APP = 5;
export const EIGENE_JE_APP = 10;
const AUTO_MS = Math.max(1, parseInt(process.env.BACKUP_AUTO_MAX_MS || '', 10) || 40000); // ein Update wartet höchstens so lange auf seine Sicherung
const GLEICHZEITIG = 8;
const EIN_ZUG = 200 * MB; // so große Datenbanken sind in ein bis zwei Sekunden kopiert
const ID = /^sich_[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$/;
const INFO = 'info.json';

export const datenOrdner = (appId) => path.join(appDir(appId), 'data');
export const ordnerVon = (appId) => path.join(appDir(appId), 'sicherungen');
export const zufall = () => crypto.randomBytes(3).toString('hex');
const neueId = (zeit = new Date()) => `sich_${zeit.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}-${zufall()}`;
export const mb = (bytes) => (bytes < MB ? `${Math.max(1, Math.round(bytes / 1024))} KB` : bytes < 1024 * MB ? `${Math.round(bytes / MB)} MB` : `${(bytes / 1024 / MB).toFixed(1).replace('.', ',')} GB`);

/**
 * Platten- und Ordneränderungen aller Sicherungen nacheinander: Obergrenze und Aussortieren sehen so immer den echten Stand.
 * Nur für kurze Schritte. Kopiert wird außerhalb, sonst hielte eine große Sicherung die Updates aller anderen Apps auf.
 */
export const nacheinander = (fn) => withAppLock('~sicherungen', fn);
const unterwegs = new Set(); // { bytes } je laufender Kopie, zählt für die Obergrenzen schon mit
const inGebrauch = new Map(); // Sicherungen, aus denen gerade kopiert wird, fallen nicht heraus: id → wie oft

/** fn läuft, ohne dass die Sicherung `id` dabei aussortiert wird. */
export async function geschuetzt(id, fn) {
  inGebrauch.set(id, (inGebrauch.get(id) || 0) + 1);
  try { return await fn(); } finally {
    if (inGebrauch.get(id) > 1) inGebrauch.set(id, inGebrauch.get(id) - 1);
    else inGebrauch.delete(id);
  }
}

// ---------------------------------------------------------------- Lesen und Kopieren

/** Alles in einem Datenordner, ohne Verknüpfungen zu folgen. `abdruck` ändert sich mit jeder Datei. */
export async function lies(wurzel) {
  const ordner = [];
  const dateien = [];
  const links = [];
  const geh = async (rel) => {
    for (const e of await fsp.readdir(path.join(wurzel, rel), { withFileTypes: true }).catch((err) => { if (err.code === 'ENOENT') return []; throw err; })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      const st = await fsp.lstat(path.join(wurzel, r)).catch(() => null); // gerade gelöscht
      if (!st) continue;
      if (st.isDirectory()) { ordner.push({ rel: r, st }); await geh(r); }
      else if (st.isSymbolicLink()) links.push({ rel: r, st });
      else if (st.isFile()) dateien.push({ rel: r, st });
    }
  };
  await geh('');
  dateien.sort((a, b) => (a.rel < b.rel ? -1 : 1));
  // -shm und ein leeres -wal legt schon das Lesen einer SQLite-Datenbank an
  const zaehlt = dateien.filter(({ rel, st }) => !/-shm$/.test(rel) && !(st.size === 0 && /-wal$/.test(rel)));
  const abdruck = crypto.createHash('sha1');
  for (const { rel, st } of zaehlt) abdruck.update(`${rel}\0${st.size}\0${st.mtimeMs}\0${st.ino}\n`);
  for (const { rel } of [...ordner, ...links]) abdruck.update(`${rel}\n`);
  return {
    ordner, dateien, links,
    anzahl: zaehlt.length,
    bytes: zaehlt.reduce((s, x) => s + x.st.size, 0),
    zuletzt: zaehlt.reduce((s, x) => Math.max(s, x.st.mtimeMs), 0),
    abdruck: abdruck.digest('hex')
  };
}

/** Eigentümer, Rechte und Zeit wie beim Vorbild. Ohne root (Entwicklung) bleibt der Eigentümer, wie er ist. */
export async function wieVorbild(ziel, st) {
  if (process.platform === 'win32') return;
  if (process.getuid?.() === 0) await fsp.lchown(ziel, st.uid, st.gid);
  if (st.isSymbolicLink()) return;
  await fsp.chmod(ziel, st.mode & 0o7777);
}
const zeitWie = (ziel, st) => fsp.utimes(ziel, st.atime, st.mtime).catch(() => {});

async function kopiereDatei(von, nach, st) {
  // Die App kann die Datei gerade gegen eine Verknüpfung tauschen: der wird nicht gefolgt
  const quelle = await fsp.open(von, C.O_RDONLY | (C.O_NOFOLLOW || 0));
  try {
    const jetzt = await quelle.stat();
    if (!jetzt.isFile()) return;
    const ziel = await fsp.open(nach, 'wx', 0o600);
    try {
      const puffer = Buffer.allocUnsafe(Math.min(4 * MB, Math.max(1, jetzt.size)));
      for (let ort = 0; ort < jetzt.size;) { // nur bis zur Größe beim Öffnen, ein Protokoll wächst vielleicht weiter
        const { bytesRead } = await quelle.read(puffer, 0, Math.min(puffer.length, jetzt.size - ort), ort);
        if (!bytesRead) break;
        for (let raus = 0; raus < bytesRead;) raus += (await ziel.write(puffer, raus, bytesRead - raus, ort + raus)).bytesWritten;
        ort += bytesRead;
      }
    } finally { await ziel.close(); }
  } finally { await quelle.close(); }
  await wieVorbild(nach, st);
  await zeitWie(nach, st);
}

/** Einmal am Ende auf die Platte schreiben. Bei jeder Datei einzeln dauern tausend kleine Dateien eine Minute. */
const aufDiePlatte = (dir) => new Promise((ok) => {
  if (process.platform === 'win32') return ok();
  execFile('sync', ['-f', dir], { timeout: 20000 }, () => ok()); // klappt es nicht, schreibt das System kurz darauf von selbst
});

async function istSqlite(datei) {
  const h = await fsp.open(datei, C.O_RDONLY | (C.O_NOFOLLOW || 0));
  try {
    const { buffer, bytesRead } = await h.read(Buffer.alloc(16), 0, 16, 0);
    return bytesRead === 16 && buffer.toString('latin1') === 'SQLite format 3\0';
  } finally { await h.close(); }
}

/** SQLite kopiert sich selbst, auch mitten im Betrieb und mit WAL. Eine rohe Kopie könnte zerrissen sein. */
async function kopiereDatenbank(von, nach) {
  let db = null;
  try {
    db = new sqlite.DatabaseSync(von, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 5000');
    if (!sqlite.backup) { db.prepare('VACUUM INTO ?').run(nach); return; } // Node vor 22.16
    // In einem Zug: mit WAL stört das niemanden, ohne wartet ein Schreiben höchstens so lange. In Stücken begänne die
    // Kopie nach jedem Schreiben von vorn und stünde der App dabei viel länger im Weg.
    const groesse = (await fsp.stat(von)).size;
    if (groesse <= EIN_ZUG || db.prepare('PRAGMA journal_mode').get().journal_mode === 'wal') { await sqlite.backup(db, nach, { rate: 2147483647 }); return; }
    const ende = Date.now() + 8000;
    try {
      // Sehr groß: in Stücken, damit die App dazwischen schreiben kann. Wird zu viel geschrieben …
      await sqlite.backup(db, nach, { rate: 4000, progress: () => { if (Date.now() > ende) throw new Error('zu viel Betrieb'); } });
    } catch (err) {
      if (err.message !== 'zu viel Betrieb') throw err;
      await fsp.rm(nach, { force: true });
      await sqlite.backup(db, nach, { rate: 2147483647 }); // … dann alles in einem Zug
    }
  } finally {
    try { db?.close(); } catch { /* schon zu */ }
  }
}

/**
 * Kopiert einen Datenordner. lebt: SQLite-Datenbanken über SQLite, sonst eins zu eins.
 * Dauert es länger als fristMs, bricht es mit einem Fehler ab. Liefert Namen von Datenbanken, die nur als Datei kopiert werden konnten.
 */
export async function kopiere(von, nach, stand, { lebt = false, fristMs = 0 } = {}) {
  const unsauber = [];
  const ende = Date.now() + fristMs;
  const nochZeit = () => { if (fristMs && Date.now() > ende) throw new HttpError(409, `Das dauert zu lange (${stand.anzahl} Dateien, ${mb(stand.bytes)}). Eine Sicherung von Hand hat diese Grenze nicht.`); };
  await fsp.mkdir(nach, { recursive: true, mode: 0o700 });
  for (const { rel } of stand.ordner) await fsp.mkdir(path.join(nach, rel), { recursive: true });
  const fertig = new Set();
  const verschwunden = (err) => { if (err.code !== 'ENOENT' && err.code !== 'ELOOP') throw err; };
  if (lebt) {
    for (const { rel, st } of stand.dateien) {
      const [a, b] = [path.join(von, rel), path.join(nach, rel)];
      nochZeit();
      if (!await istSqlite(a).catch(() => false)) continue;
      try {
        await kopiereDatenbank(a, b);
        await wieVorbild(b, st);
        fertig.add(rel);
        for (const teil of ['-wal', '-shm', '-journal']) fertig.add(rel + teil);
      } catch (err) {
        console.warn(`[Sicherung] ${rel}: ${err.message}`);
        for (const teil of ['', '-journal', '-wal', '-shm']) await fsp.rm(b + teil, { force: true });
        unsauber.push(rel);
      }
    }
  }
  const offen = stand.dateien.filter(({ rel }) => !fertig.has(rel));
  let fehler = null;
  await Promise.all(Array.from({ length: GLEICHZEITIG }, async () => {
    for (let x = offen.shift(); x && !fehler; x = offen.shift()) {
      try { nochZeit(); await kopiereDatei(path.join(von, x.rel), path.join(nach, x.rel), x.st).catch(verschwunden); } catch (err) { fehler ||= err; }
    }
  }));
  if (fehler) throw fehler; // erst jetzt, sonst schriebe noch einer in einen Ordner, der gerade weggeräumt wird
  for (const { rel, st } of stand.links) {
    const ziel = await fsp.readlink(path.join(von, rel)).catch(() => null);
    if (ziel === null) continue;
    await fsp.symlink(ziel, path.join(nach, rel));
    await wieVorbild(path.join(nach, rel), st);
  }
  // Erst am Schluss: ein schreibgeschützter Ordner ließe sich sonst nicht füllen
  for (const { rel, st } of [...stand.ordner].reverse()) { await wieVorbild(path.join(nach, rel), st); await zeitWie(path.join(nach, rel), st); }
  const oben = await fsp.lstat(von);
  await wieVorbild(nach, oben);
  await aufDiePlatte(nach);
  return unsauber;
}

/** Ordner umbenennen. Windows hält ihn manchmal noch kurz fest. */
export async function schiebe(von, nach) {
  for (let i = 0; ; i++) {
    try { return await fsp.rename(von, nach); } catch (err) {
      if (i > 12 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code) || process.platform !== 'win32') throw err;
      await new Promise((r) => setTimeout(r, 40 * (i + 1)));
    }
  }
}
export const weg = (dir) => fsp.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

// ---------------------------------------------------------------- Liste und Obergrenzen

async function listeRoh(appId) {
  const dir = ordnerVon(appId);
  const da = await fsp.readdir(dir).catch(() => []);
  const alle = await Promise.all(da.filter((n) => ID.test(n)).map(async (id) => {
    try { return { ...JSON.parse(await fsp.readFile(path.join(dir, id, INFO), 'utf8')), id, appId }; } catch { return null; }
  }));
  return alle.filter(Boolean).sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1));
}

/** Für API und Oberfläche, neueste zuerst. */
export const zeig = ({ id, createdAt, kind, reason, note, version, sizeBytes, files, warning }) => ({ id, createdAt, kind, reason, note: note || undefined, version, sizeBytes, files, warning: warning || undefined });
export const liste = async (appId) => (await listeRoh(appId)).map(zeig);

export async function finde(appId, id) {
  const da = ID.test(String(id)) ? (await listeRoh(appId)).find((s) => s.id === id) : null;
  if (!da) throw new HttpError(404, `Die Sicherung „${String(id).slice(0, 60)}“ gibt es nicht (mehr). list_backups zeigt alle.`);
  return da;
}

export async function alleSicherungen() {
  const apps = await fsp.readdir(config.appsDir).catch(() => []);
  return (await Promise.all(apps.map((id) => listeRoh(id)))).flat();
}

export async function freierPlatz(dir = config.appsDir) {
  const s = await fsp.statfs(dir);
  return { frei: Number(s.bavail) * Number(s.bsize), gesamt: Number(s.blocks) * Number(s.bsize) };
}

/**
 * Macht Platz für `bytes` weitere und löscht dafür höchstens ältere automatische Sicherungen, nie die neueste einer App
 * und nie eine eigene. Reicht das nicht, wird gar nichts gelöscht und es kommt ein Fehler mit dem Grund.
 */
async function machPlatz(bytes, { neuerPlatz = true } = {}) {
  const alle = await alleSicherungen();
  const laufend = [...unterwegs].reduce((s, x) => s + x.bytes, 0);
  let summe = alle.reduce((s, x) => s + x.sizeBytes, 0) + laufend;
  let frei = (await freierPlatz()).frei - laufend;
  const neueste = new Set();
  for (const s of [...alle].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))) if (![...neueste].some((x) => x.appId === s.appId)) neueste.add(s);
  const opfer = alle.filter((s) => s.kind === 'auto' && !neueste.has(s) && !inGebrauch.has(s.id)).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  const fallen = [];
  const zuViel = () => summe + bytes > config.backupTotalBytes;
  const zuEng = () => neuerPlatz && frei - bytes < config.backupKeepFreeBytes;
  while ((zuViel() || zuEng()) && opfer.length) {
    const s = opfer.shift();
    fallen.push(s);
    summe -= s.sizeBytes;
    frei += s.sizeBytes;
  }
  if (zuEng()) throw new HttpError(409, `Auf dem Server ist zu wenig Platz frei für eine Sicherung von ${mb(bytes)}. server_status zeigt, was viel Platz braucht.`);
  if (zuViel()) throw new HttpError(409, `Alle Sicherungen zusammen dürfen höchstens ${mb(config.backupTotalBytes)} groß sein, diese passt nicht mehr dazu. Alte lassen sich in SnapHost beim Projekt unter „Daten“ löschen.`);
  for (const s of fallen) await weg(path.join(ordnerVon(s.appId), s.id));
}

/** Von jeder Art nur die letzten behalten. Liefert, was weggefallen ist. */
async function sortiereAus(appId, behalte) {
  const raus = [];
  for (const [art, hoechstens] of [['auto', AUTO_JE_APP], ['manual', EIGENE_JE_APP]]) {
    const da = (await listeRoh(appId)).filter((s) => s.kind === art);
    while (da.length > hoechstens) {
      // Viele Updates an einem Tag sollen nicht die letzte Sicherung von davor verdrängen
      const aelter = da.filter((s) => Date.now() - Date.parse(s.createdAt) > TAG);
      const schutz = art === 'auto' && aelter.length === 1 ? aelter[0].id : null;
      const s = da.findLast((x) => x.id !== behalte && x.id !== schutz && x !== da[0]);
      if (!s) break;
      da.splice(da.indexOf(s), 1);
      await weg(path.join(ordnerVon(appId), s.id));
      raus.push(s);
    }
  }
  return raus;
}

/** Fertigen Ordner (mit data/ darin) zur Sicherung machen: info.json dazu, dann umbenennen. */
export async function schliesseAb(app, rohbau, stand, { kind, reason, note, warning, behalte }) {
  const id = neueId();
  const info = {
    createdAt: new Date().toISOString(), kind, reason, note: note || null, version: app.version || 1,
    sizeBytes: stand.bytes, files: stand.anzahl, warning: warning || null, abdruck: stand.abdruck, zuletzt: stand.zuletzt
  };
  const h = await fsp.open(path.join(rohbau, INFO), 'w', 0o600);
  try { await h.writeFile(JSON.stringify(info)); await h.sync(); } finally { await h.close(); }
  await schiebe(rohbau, path.join(ordnerVon(app.id), id));
  const weggefallen = await sortiereAus(app.id, behalte).catch((err) => { console.warn('[Sicherung] Aussortieren:', err.message); return []; });
  return { ...info, id, weggefallen };
}

/** Prüft Obergrenzen, bevor ein vorhandener Datenordner selbst zur Sicherung wird (braucht keinen neuen Platz). */
export const passtNoch = (bytes) => machPlatz(bytes, { neuerPlatz: false });

export async function rohbauOrdner(appId, art) {
  const dir = ordnerVon(appId);
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  const neu = path.join(dir, `.${art}-${zufall()}`);
  await fsp.mkdir(neu, { mode: 0o700 });
  return neu;
}

/**
 * Sichert /data einer App, auch während sie läuft. Der Aufrufer hält die Sperre der App.
 * null = es gibt nichts zu sichern.
 */
export async function sichere(app, { kind = 'manual', reason = 'Von Hand', note } = {}) {
  const von = datenOrdner(app.id);
  const auto = kind === 'auto';
  const stand = await lies(von);
  if (!stand.bytes && (auto || !stand.anzahl)) return null;
  const grenze = auto ? config.backupAutoBytes : config.backupMaxBytes;
  if (stand.bytes > grenze) throw new HttpError(409, `Die Daten sind mit ${mb(stand.bytes)} zu groß für eine ${auto ? 'automatische ' : ''}Sicherung (höchstens ${mb(grenze)}). In SnapHost beim Projekt unter „Daten“ lassen sie sich herunterladen.`);

  const platz = { bytes: stand.bytes };
  const schonDa = await nacheinander(async () => {
    if (auto) {
      const letzte = (await listeRoh(app.id))[0];
      // Seit der letzten Sicherung unverändert. Die 2 Sekunden: Änderungen im selben Augenblick sieht man der Zeit nicht an.
      if (letzte?.abdruck === stand.abdruck && !letzte.warning && Date.parse(letzte.createdAt) - letzte.zuletzt > 2000) return { ...letzte, weggefallen: [], unveraendert: true };
    }
    await machPlatz(stand.bytes);
    unterwegs.add(platz);
    return null;
  });
  if (schonDa) return schonDa;
  let rohbau = null;
  try {
    rohbau = await rohbauOrdner(app.id, 'neu');
    const unsauber = await kopiere(von, path.join(rohbau, 'data'), stand, { lebt: true, fristMs: auto ? AUTO_MS : 0 });
    const fertig = await lies(path.join(rohbau, 'data'));
    return await nacheinander(async () => {
      const s = await schliesseAb(app, rohbau, { ...stand, bytes: fertig.bytes, anzahl: fertig.anzahl }, {
        kind, reason, note,
        warning: unsauber.length ? `${unsauber.join(', ')} wurde nur als Datei kopiert, die allerletzten Änderungen fehlen vielleicht.`.slice(0, 500) : null
      });
      unterwegs.delete(platz); // ab hier steht sie in der Liste
      return s;
    });
  } catch (err) {
    if (rohbau) await weg(rohbau).catch(() => {});
    throw err;
  } finally {
    unterwegs.delete(platz);
  }
}

/**
 * Vor einem Update oder Rollback. Wirft nie: klappt es nicht, geht es trotzdem weiter und `hint` sagt es.
 * Liefert { backup?, hint? }.
 */
export async function sichereVorher(app, reason) {
  try {
    const s = await sichere(app, { kind: 'auto', reason });
    return s ? { backup: s.id, hint: s.warning ? `Sicherung der Daten: ${s.warning}` : undefined } : {};
  } catch (err) {
    console.warn(`[Sicherung] ${app.subdomain}:`, err.message);
    const grund = err instanceof HttpError ? err.message : `Die Dateien ließen sich nicht kopieren (${err.code || 'Fehler'}).`;
    return { hint: `Vorher ließen sich die gespeicherten Daten nicht sichern, sie selbst sind unverändert. ${grund}` };
  }
}

export async function loesche(app, id) {
  await nacheinander(async () => {
    const s = await finde(app.id, id);
    if (inGebrauch.has(s.id)) throw new HttpError(409, 'Diese Sicherung wird gerade zurückgeholt. Versuch es danach noch einmal.');
    await weg(path.join(ordnerVon(app.id), s.id));
  });
}
