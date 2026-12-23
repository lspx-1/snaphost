import fs from 'fs';
import path from 'path';
import { config } from '../config.js';
import { appDb } from '../db.js';
import { HttpError } from '../utils/errors.js';
import { withAppLock } from '../utils/lock.js';
import { resolveUniqueSlug, sanitizeSubdomain } from '../utils/slug.js';
import { copyTree, describeAll, explainBuildError, versionDir, walk } from './dateien.js';
import { containerPort, deployerService, envOf } from './deployer.js';
import { library } from './library.js';
import { freierPlatz, kopiere, lies, mb } from './sicherung.js';
import { appDir } from './storage.js';
import { parseJson } from './view.js';

/**
 * Test copies: an app is copied under a new address, tried out there and its state is put back into the real
 * app as a new version. meta.copyOf = { id, subdomain, version } of a copy says what it was made from.
 */

const { promises: fsp } = fs;
const tempDir = path.join(config.dataDir, 'temp');
// Left over from a crash. Nothing is being copied yet when this file is loaded.
for (const name of fs.existsSync(tempDir) ? fs.readdirSync(tempDir) : []) {
  if (name.startsWith('kopie-')) fs.rmSync(path.join(tempDir, name), { recursive: true, force: true });
}

export const copyOf = (app) => parseJson(app.meta, {})?.copyOf || null;

/** A link must not lead out of the app: the copy could show files that never belonged to it. */
async function refuseOuterLinks(dir) {
  const root = await fsp.realpath(dir);
  for (const link of (await walk(dir, { all: true })).links) {
    const target = await fsp.realpath(path.join(dir, link)).catch(() => null);
    if (target && target !== root && !target.startsWith(root + path.sep)) throw new HttpError(409, `„${link}“ ist eine Verknüpfung aus der App hinaus. So lässt sich die App nicht kopieren, entfern die Verknüpfung zuerst mit edit_files (path: "${link}", delete: true).`);
  }
}

/** Saved data of a running app, with the same owner and rights: else an app that does not run as root could not write. */
async function copyData(from, to) {
  const stand = await lies(from);
  const instead = 'Ohne with_data fängt die Kopie mit leeren Daten an.';
  if (stand.bytes > config.backupMaxBytes) throw new HttpError(409, `Die gespeicherten Daten sind mit ${mb(stand.bytes)} zu groß zum Mitkopieren (höchstens ${mb(config.backupMaxBytes)}). ${instead}`);
  if ((await freierPlatz(tempDir)).frei - stand.bytes < config.backupKeepFreeBytes) throw new HttpError(409, `Auf dem Server ist zu wenig Platz frei, um ${mb(stand.bytes)} Daten mitzukopieren. ${instead}`);
  await kopiere(from, to, stand, { lebt: true });
}

/**
 * from_app: into a new app or, if slug exists, as a new version of that app.
 * The files are taken first and put in place later, so two apps are never locked at the same time.
 */
export async function copyApp(source, { slug, title, ttl, folder, password, withData, expectedVersion } = {}) {
  let target = null;
  let address;
  if (slug) {
    address = sanitizeSubdomain(String(slug));
    if (!address) throw new HttpError(400, 'Ungültiger Name. Erlaubt sind mindestens 3 Kleinbuchstaben, Ziffern und Bindestriche.');
    target = appDb.getAppBySubdomain(address);
  } else {
    address = resolveUniqueSlug(`${source.subdomain.slice(0, 40).replace(/-+$/, '')}-test`, (s) => !!appDb.getAppBySubdomain(s));
  }
  if (target?.id === source.id) throw new HttpError(400, 'Quelle und Ziel sind dieselbe App. Für eine Testkopie lass slug weg oder nimm einen neuen Namen.');
  if (target && withData) throw new HttpError(400, `with_data geht nur bei einer neuen Kopie. Die Daten von '${address}' bleiben immer, wie sie sind.`);

  const isBack = !!target && copyOf(source)?.id === target.id; // the tested state goes into the real app
  const isRefresh = !!target && copyOf(target)?.id === source.id; // the copy starts over
  if (target && !expectedVersion) {
    if (!isBack && !isRefresh) throw new HttpError(409, `'${address}' gibt es schon und ist keine Testkopie von '${source.subdomain}'. Soll der Stand wirklich dorthin, gib expected_version: ${target.version || 1} an, sonst einen anderen slug.`);
    if (isBack && copyOf(source).version !== (target.version || 1)) {
      throw new HttpError(409, `'${address}' wurde seit der Testkopie geändert (Version ${copyOf(source).version}, jetzt ${target.version || 1}). Diese Änderungen gingen verloren. Vergleiche mit diff_versions (app: "${address}", with_app: "${source.subdomain}"), übernimm Fehlendes und gib dann expected_version: ${target.version || 1} an.`);
    }
  }

  fs.mkdirSync(tempDir, { recursive: true });
  const staging = await fsp.mkdtemp(path.join(tempDir, 'kopie-'));
  try {
    const taken = await withAppLock(source.id, async () => {
      const app = appDb.getAppById(source.id);
      if (!app || app.deleted_at) throw new HttpError(404, `'${source.subdomain}' gibt es nicht mehr.`);
      const { dir, version } = versionDir(app);
      await refuseOuterLinks(dir);
      await copyTree(dir, path.join(staging, 'content'), { link: true });
      const data = path.join(appDir(app.id), 'data');
      if (withData && fs.existsSync(data)) await copyData(data, path.join(staging, 'data'));
      return { app, version, port: app.type === 'docker' ? await containerPort(app) : undefined };
    });
    const { app } = taken;
    const fill = async (contentDir) => {
      await copyTree(path.join(staging, 'content'), contentDir, { link: true });
      if (fs.existsSync(path.join(staging, 'data'))) await fsp.rename(path.join(staging, 'data'), path.join(contentDir, '..', 'data'));
    };

    if (!target) {
      const result = await deployerService.deploy({
        fill,
        customSubdomain: address,
        requestedType: app.type,
        ttl: ttl || (deployerService.calculateExpiresAt() ? config.defaultTtl : '24h'), // a copy is for trying out: never forever by itself
        title: library.cleanTitle(title || `${(app.title || app.subdomain).slice(0, 110)} (Test)`),
        folder: folder || (library.folderExists(app.folder_id) ? app.folder_id : undefined),
        password,
        settings: { port: taken.port, start: app.start_cmd, build: app.build_cmd, env: Object.keys(envOf(app)).length ? envOf(app) : null, spa: !!app.spa, password: app.password },
        meta: { copyOf: { id: app.id, subdomain: app.subdomain, version: taken.version } }
      }).catch((err) => {
        const made = appDb.getAppBySubdomain(address);
        throw !(err instanceof HttpError) && made?.status === 'error' ? new HttpError(502, `Die Testkopie '${address}' ist angelegt, startet aber nicht: ${err.message}\nget_logs zeigt den Grund. '${app.subdomain}' bleibt unverändert.`) : err;
      });
      return { ...result, passwordProtected: !!appDb.getAppById(result.id)?.password, copyOf: app.subdomain };
    }

    const current = appDb.getAppById(target.id);
    // What needs a password never ends up open somewhere else. The real app decides that for itself.
    const keepClosed = !isBack && app.password && !current?.password ? app.password : undefined;
    const result = await deployerService.updateExistingApp(target, {
      fill: async (dir, row) => {
        await fill(dir);
        // The copy keeps its own values and gets the ones that are new in the real app
        if (isRefresh && row.type === 'docker') row.env_vars = appDb.updateApp(row.id, { env_vars: { ...envOf(app), ...envOf(row) } }).env_vars;
      },
      title,
      ttl,
      password: password || keepClosed,
      requestedType: app.type,
      expectedVersion: expectedVersion || (isBack ? copyOf(app).version : undefined)
    }).catch((err) => { throw explainBuildError(err, target); });
    // From here on both are on the same state again
    const [copy, original, version] = isBack ? [app.id, target.id, result.version] : isRefresh ? [target.id, app.id, taken.version] : [];
    if (copy) {
      const meta = parseJson(appDb.getAppById(copy)?.meta, {});
      appDb.updateApp(copy, { meta: { ...meta, copyOf: { ...meta.copyOf, id: original, version } } });
    }
    return { ...result, passwordProtected: !!appDb.getAppById(target.id)?.password, from: app.subdomain };
  } finally {
    await fsp.rm(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch((err) => console.warn('[Kopie] Zwischenablage nicht gelöscht:', err.message));
  }
}

const MAX_CHANGED = 200;
const MAX_COMPARED_BYTES = 5 * 1024 * 1024;

/** Which files differ between two versions of an app, or between two apps. */
export async function diffVersions(app, { from, to, file, other } = {}) {
  const b = other ? versionDir(other, to) : versionDir(app, to);
  let a;
  if (from || other) a = versionDir(app, from);
  else {
    const dir = path.join(appDir(app.id), 'versions');
    const older = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).map((n) => Number(/^v(\d+)$/.exec(n)?.[1])).filter((v) => v < b.version).sort((x, y) => y - x)[0];
    if (!older) throw new HttpError(404, `Vor Version ${b.version} ist keine ältere gespeichert, es gibt nichts zu vergleichen.`);
    a = versionDir(app, older);
  }

  const [left, right] = await Promise.all([walk(a.dir), walk(b.dir)]);
  const [before, after] = [left, right].map((x) => new Map(x.files.map((f) => [f.path, f.bytes])));
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort().filter((p) => !file || p === file || p.startsWith(`${file}/`));
  if (file && !paths.length) throw new HttpError(404, `„${file}“ gibt es in keiner der beiden Versionen.`);
  const changed = [];
  let total = 0;
  for (const p of paths) {
    const sizes = [before.get(p), after.get(p)];
    if (Math.max(sizes[0] ?? 0, sizes[1] ?? 0) > MAX_COMPARED_BYTES && sizes[0] !== sizes[1]) {
      total++;
      changed.push({ path: p, change: sizes[0] === undefined ? 'neu' : sizes[1] === undefined ? 'gelöscht' : 'geändert', bytes: sizes[1] ?? 0 });
      continue;
    }
    const read = (dir, has) => (has ? fsp.readFile(path.join(dir, p)) : null);
    if (before.has(p) && after.has(p) && before.get(p) === after.get(p)) {
      const [x, y] = await Promise.all([fsp.stat(path.join(a.dir, p)), fsp.stat(path.join(b.dir, p))]);
      if (x.ino === y.ino && x.dev === y.dev && x.nlink > 1) continue; // one file in both versions
    }
    const [x, y] = await Promise.all([read(a.dir, before.has(p)), read(b.dir, after.has(p))]);
    if (x && y && x.equals(y)) continue;
    total++;
    if (changed.length >= MAX_CHANGED) continue;
    changed.push(...await describeAll([{ path: p, before: x, after: y }], { maxLines: file ? 400 : 40 }));
  }
  let chars = 0;
  for (const c of changed) {
    chars += c.diff?.length || 0;
    if (chars > 24000) c.diff = '(gekürzt, mit path nur diese Datei vergleichen)';
  }
  return { from: a.version, to: b.version, total, changes: changed };
}
