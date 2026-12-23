import fs from 'fs';
import path from 'path';
import { config } from '../config.js';
import { appDb } from '../db.js';
import { HttpError } from '../utils/errors.js';
import { withAppLock } from '../utils/lock.js';
import { deployerService } from './deployer.js';
import { dockerService } from './docker.js';
import { previews } from './previews.js';
import { datenOrdner, finde, freierPlatz, geschuetzt, kopiere, lies, mb, nacheinander, ordnerVon, passtNoch, rohbauOrdner, schiebe, schliesseAb, weg, wieVorbild } from './sicherung.js';
import { appDir, sizes } from './storage.js';

/**
 * /data einer App austauschen: eine Sicherung zurückholen oder alles leeren.
 * Der Container steht dabei still, der bisherige Stand wird nur umbenannt und bleibt als automatische Sicherung liegen.
 * Bricht SnapHost mittendrin ab, bringt raeumeAuf() beim nächsten Start alles wieder an seinen Platz
 * und starteWieder() die angehaltene App zurück.
 */

const { promises: fsp } = fs;
const GETAUSCHT = 'getauscht'; // liegt neben dem alten Stand, sobald der neue gilt und der Container starten darf
const ANGEHALTEN = '.angehalten'; // in sicherungen/, solange eine App nur für den Tausch steht
const RESERVE = 200 * 1024 * 1024;
const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));
const PRUEFEN_MS = Math.max(200, parseInt(process.env.RESTORE_WATCH_MS || '6000', 10) || 6000);

let laufende = 0; // Tausche, bei denen eine App gerade steht

/** Hält einen Merker auf der Platte, solange fn läuft: nach einem Abbruch weiß der nächste Start, welche App wieder an muss. */
async function mitMerker(app, fn) {
  const merker = path.join(ordnerVon(app.id), ANGEHALTEN);
  laufende++;
  try {
    if (app.container_id && app.status === 'running') {
      await fsp.mkdir(ordnerVon(app.id), { recursive: true, mode: 0o700 });
      await fsp.writeFile(merker, '');
    }
    return await fn();
  } finally {
    laufende--;
    await fsp.rm(merker, { force: true }).catch(() => {});
  }
}

/** Vor einem Neustart von SnapHost: laufende Tausche noch zu Ende bringen, höchstens so lange. */
export async function warteAufTausche(hoechstensMs = 60000) {
  const ende = Date.now() + hoechstensMs;
  while (laufende && Date.now() < ende) await schlaf(200);
}

function aktuelle(appId) {
  const app = appDb.getAppById(appId);
  if (!app) throw new HttpError(404, 'Diese App gibt es nicht mehr.');
  if (app.deleted_at) throw new HttpError(409, `„${app.original_subdomain}“ liegt im Papierkorb. Stell die App zuerst wieder her.`);
  return app;
}

const ansehen = async (app) => {
  try { return (await dockerService.docker.getContainer(app.container_id).inspect()).State; } catch (err) { if (err.statusCode === 404) return null; throw err; }
};

/**
 * Container sicher anhalten. Schreibt er weiter, während sein Ordner getauscht wird, gingen Daten verloren,
 * darum lieber ein Fehler. Liefert, ob er vorher lief.
 */
async function halteAn(app) {
  if (!app.container_id) return false;
  const nichts = 'Es wurde nichts geändert. Versuch es in einer Minute noch einmal.';
  if (!dockerService.isAvailable) throw new HttpError(503, `Docker ist gerade nicht erreichbar. ${nichts}`);
  let state;
  let versucht = false;
  try {
    state = await ansehen(app);
    if (!state?.Running && !state?.Restarting) return false;
    versucht = true;
    await dockerService.docker.getContainer(app.container_id).stop({ t: 10 }).catch((err) => { if (err.statusCode !== 304) throw err; });
    state = await ansehen(app);
  } catch (err) {
    if (versucht) await starte(app).catch(() => {}); // vielleicht steht er schon
    throw new HttpError(503, `Der Container ließ sich nicht anhalten (${err.message}). ${nichts}`);
  }
  if (state?.Running) throw new HttpError(503, `Der Container ließ sich nicht anhalten. ${nichts}`);
  return true;
}

/** Wieder an, falls die App laut SnapHost online ist. false = startet nicht. */
async function starte(app) {
  if (!app.container_id || app.status !== 'running') return true;
  return deployerService._startContainer(app);
}

/** Läuft der Container nach dem Start auch weiter? Eine App, die mit den Daten nichts anfangen kann, stürzt meist sofort ab. */
async function bleibtAn(app) {
  if (!app.container_id || app.status !== 'running') return true;
  const ende = Date.now() + PRUEFEN_MS;
  let neustarts = null;
  while (Date.now() < ende) {
    await schlaf(Math.min(500, PRUEFEN_MS / 4));
    let info;
    try { info = await dockerService.docker.getContainer(app.container_id).inspect(); } catch { continue; }
    if (!info.State.Running || info.State.Restarting) return false;
    neustarts ??= info.RestartCount || 0;
    if ((info.RestartCount || 0) > neustarts) return false;
  }
  return true;
}

/** Bisherigen Stand (liegt schon in tausch/data) als automatische Sicherung behalten. */
async function behalteAlten(app, tausch, grund, schutz) {
  await fsp.rm(path.join(tausch, GETAUSCHT), { force: true });
  const stand = await lies(path.join(tausch, 'data'));
  if (!stand.anzahl) { await weg(tausch); return null; }
  return schliesseAb(app, tausch, stand, { kind: 'auto', reason: grund, behalte: schutz });
}

function fertig(app) {
  sizes.refresh(app.id);
  previews.enqueue(app.id);
}

export function holeZurueck(appId, id) {
  return withAppLock(appId, async () => {
    const app = aktuelle(appId);
    const daten = datenOrdner(app.id);

    // 1. Neben den laufenden Daten fertig kopieren. Bis hierhin ist an der App nichts geändert
    const sicherung = await finde(app.id, id);
    const neu = await geschuetzt(sicherung.id, async () => {
      const s = await finde(app.id, id);
      const von = path.join(ordnerVon(app.id), s.id, 'data');
      const { frei } = await freierPlatz();
      if (frei - s.sizeBytes < RESERVE) throw new HttpError(409, `Auf dem Server ist zu wenig Platz frei, um ${mb(s.sizeBytes)} zurückzuholen. Es wurde nichts geändert.`);
      const stand = await lies(von);
      if (!stand.anzahl || stand.bytes !== s.sizeBytes || stand.anzahl !== s.files) throw new HttpError(409, 'Diese Sicherung ist beschädigt, es fehlen Dateien. Es wurde nichts geändert. Nimm eine andere aus list_backups.');
      const ordner = await rohbauOrdner(app.id, 'neu');
      try {
        await kopiere(von, path.join(ordner, 'data'), stand);
        if ((await lies(path.join(ordner, 'data'))).bytes !== stand.bytes) throw new Error('Kopie unvollständig');
      } catch (err) {
        await weg(ordner).catch(() => {});
        throw err;
      }
      return ordner;
    });

    // 2. Anhalten, tauschen, starten. Bei einem Fehler liegt sofort wieder der alte Stand da
    let tausch = null;
    try {
      return await mitMerker(app, async () => {
        const lief = await halteAn(app);
        let getauscht = false;
        const zurueck = async () => {
          if (getauscht) await schiebe(daten, path.join(neu, 'data'));
          getauscht = false;
          if (tausch && fs.existsSync(path.join(tausch, 'data'))) await schiebe(path.join(tausch, 'data'), daten);
        };
        try {
          tausch = await rohbauOrdner(app.id, 'tausch');
          if (fs.existsSync(daten)) await schiebe(daten, path.join(tausch, 'data'));
          else await fsp.mkdir(path.join(tausch, 'data'));
          await schiebe(path.join(neu, 'data'), daten);
          getauscht = true;
          await fsp.writeFile(path.join(tausch, GETAUSCHT), '');
        } catch (err) {
          await zurueck();
          await starte(app).catch(() => {});
          throw new HttpError(500, `Der Tausch hat nicht geklappt, die bisherigen Daten sind unverändert da (${err.code || err.message}).`);
        }

        let laeuft = await starte(app).catch(() => false);
        if (laeuft) laeuft = await bleibtAn(app);
        if (!laeuft && lief) {
          try { await halteAn(app); } catch {
            // Nicht unter einem laufenden Container wegziehen. Der bisherige Stand geht als Sicherung in die Liste
            const alt = await nacheinander(() => behalteAlten(app, tausch, 'Vor dem Zurückholen', sicherung.id));
            tausch = null;
            throw new HttpError(503, `Mit der Sicherung startet die App nicht richtig, und Docker lässt sie gerade nicht anhalten. Die Daten von vorher sind sicher${alt ? ` und liegen als Sicherung ${alt.id} bereit` : ''}. Versuch es in einer Minute mit dieser noch einmal.`);
          }
          await zurueck();
          const wieder = await starte(app).catch(() => false);
          throw new HttpError(409, `Mit der Sicherung startet die App nicht, darum sind die bisherigen Daten wieder da${wieder ? ' und die App läuft wie vorher' : '. Starte sie mit restart_app'}. Vielleicht passt die Sicherung zu Version ${sicherung.version} (jetzt ${app.version || 1}): dann zuerst rollback_app.`);
        }

        // 3. Der alte Stand wird selbst zur Sicherung
        let vorher = null;
        try {
          vorher = await nacheinander(() => behalteAlten(app, tausch, 'Vor dem Zurückholen', sicherung.id));
          tausch = null;
        } catch (err) {
          console.error(`[Sicherung] Alter Stand von ${app.subdomain} liegt noch in ${tausch}:`, err.message);
          tausch = null; // nicht löschen, der nächste Start von SnapHost macht eine Sicherung daraus
        }
        fertig(app);
        return { sicherung, vorher, laeuft };
      });
    } finally {
      await weg(neu).catch(() => {});
      if (tausch && !fs.existsSync(path.join(tausch, 'data'))) await weg(tausch).catch(() => {});
    }
  });
}

/** Alles in /data löschen. Der bisherige Stand bleibt als Sicherung, außer der Nutzer will es ausdrücklich ohne. */
export function leere(appId, { ohneSicherung = false } = {}) {
  return withAppLock(appId, async () => {
    const app = aktuelle(appId);
    const daten = datenOrdner(app.id);
    await fsp.mkdir(daten, { recursive: true });
    const stand = await lies(daten);
    if (!ohneSicherung && stand.anzahl) {
      await nacheinander(() => passtNoch(stand.bytes)).catch((err) => {
        throw err instanceof HttpError ? new HttpError(err.status, `Es wurde nichts gelöscht, weil die Sicherung davor nicht geht. ${err.message}`) : err;
      });
    }
    const vorher = await mitMerker(app, () => tauscheGegenLeer(app, daten, ohneSicherung));
    sizes.refresh(app.id);
    return { vorher, geloescht: stand.anzahl };
  });
}

/** Der Aufrufer hält die Sperre der App. Liefert die Sicherung des alten Stands. */
async function tauscheGegenLeer(app, daten, ohneSicherung) {
  await halteAn(app);
  let tausch = null;
  let vorher = null;
  try {
    const oben = await fsp.lstat(daten);
    tausch = await rohbauOrdner(app.id, 'tausch');
    await schiebe(daten, path.join(tausch, 'data'));
    try {
      await fsp.mkdir(daten);
      await wieVorbild(daten, oben); // läuft die App nicht als root, darf sie sonst nicht hineinschreiben
      await fsp.writeFile(path.join(tausch, GETAUSCHT), '');
    } catch (err) {
      await fsp.rm(daten, { recursive: true, force: true });
      await schiebe(path.join(tausch, 'data'), daten);
      throw err;
    }
    if (ohneSicherung) await weg(tausch);
    else {
      vorher = await nacheinander(() => behalteAlten(app, tausch, 'Vor dem Leeren'))
        .catch((err) => console.error(`[Sicherung] Alter Stand von ${app.subdomain} liegt noch in ${tausch}:`, err.message)) || null; // wie oben
    }
  } finally {
    if (tausch && fs.existsSync(tausch) && !fs.existsSync(path.join(tausch, 'data'))) await weg(tausch).catch(() => {});
    if (!await starte(app).catch(() => false)) console.warn(`[Sicherung] ${app.subdomain} startet nach dem Leeren nicht.`);
  }
  return vorher;
}

const standen = new Set(); // beim letzten Ende von SnapHost für einen Tausch angehalten

/** Nach raeumeAuf() und sobald Docker da ist: Apps, die nur für den Tausch standen, wieder starten. */
export async function starteWieder(hoechstensMs = 120000) {
  const ende = Date.now() + hoechstensMs;
  while (standen.size && !dockerService.isAvailable && Date.now() < ende) await schlaf(500);
  if (!dockerService.isAvailable) return; // der Merker bleibt für den nächsten Start liegen
  for (const appId of standen) {
    await withAppLock(appId, async () => {
      const app = appDb.getAppById(appId);
      if (app && !app.deleted_at && app.type === 'docker' && app.status === 'running') {
        const state = app.container_id && await ansehen(app);
        if (!state?.Running) {
          if (!await deployerService._startContainer(app)) await deployerService._rebuild(app);
          console.log(`[Sicherung] ${app.subdomain} stand noch von einem unterbrochenen Tausch und läuft wieder.`);
        }
      }
      await fsp.rm(path.join(ordnerVon(appId), ANGEHALTEN), { force: true });
    }).catch((err) => console.error(`[Sicherung] ${appId} ließ sich nicht wieder starten:`, err.message));
  }
  standen.clear();
}

/**
 * Vor dem ersten Zugriff beim Start von SnapHost: Reste eines Abbruchs. Halbe Kopien weg, ein halb getauschter
 * Datenordner kommt zurück, ein fertig getauschter alter Stand wird zur Sicherung. Hier gehen nie Daten verloren.
 */
export function raeumeAuf() {
  let apps = [];
  try { apps = fs.readdirSync(config.appsDir); } catch { return; }
  for (const appId of apps) {
    try {
      const dir = ordnerVon(appId);
      if (!fs.existsSync(dir)) continue;
      if (fs.existsSync(path.join(dir, ANGEHALTEN))) standen.add(appId);
      for (const name of fs.readdirSync(dir)) {
        const ort = path.join(dir, name);
        if (name.startsWith('.neu-')) fs.rmSync(ort, { recursive: true, force: true });
        if (!name.startsWith('.tausch-')) continue;
        const alt = path.join(ort, 'data');
        const daten = path.join(appDir(appId), 'data');
        if (!fs.existsSync(alt)) { fs.rmSync(ort, { recursive: true, force: true }); continue; }
        // Trägt der Ordner schon das Zeichen, läuft der Container vielleicht mit dem neuen: dann nichts mehr umhängen
        if (!fs.existsSync(daten) || (!fs.readdirSync(daten).length && !fs.existsSync(path.join(ort, GETAUSCHT)))) {
          fs.rmSync(daten, { recursive: true, force: true });
          fs.renameSync(alt, daten);
          fs.rmSync(ort, { recursive: true, force: true });
          console.warn(`[Sicherung] ${appId}: Tausch der Daten war unterbrochen, der bisherige Stand ist wieder da.`);
          continue;
        }
        const app = appDb.getAppById(appId) || { id: appId, version: 1 };
        withAppLock(appId, () => nacheinander(() => behalteAlten(app, ort, 'Nach einem Abbruch gerettet'))).catch((err) => console.error(`[Sicherung] ${appId}: ${ort} bleibt liegen:`, err.message));
      }
    } catch (err) {
      console.error(`[Sicherung] Aufräumen in ${appId}:`, err.message);
    }
  }
}
