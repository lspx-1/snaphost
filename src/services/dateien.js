import fs from 'fs';
import path from 'path';
import { appDb } from '../db.js';
import { HttpError } from '../utils/errors.js';
import { deployerService } from './deployer.js';
import { staticService } from './static.js';
import { appDir } from './storage.js';
import { compareTexts } from './vergleich.js';
import { PASSWORD_MASK } from './view.js';

/**
 * Read and change single files of a published app. Used by agents that have no copy of the project.
 * Paths are always relative to content/ and never pass through a link.
 */

const MAX_FILES = 20000;
const MAX_TEXT_BYTES = 5 * 1024 * 1024;
const MAX_READ_CHARS = 40000;
const MAX_READ_LINES = 1000;
const MAX_LINE_CHARS = 8000;
const SEARCH_FILE_BYTES = 2 * 1024 * 1024;
const SEARCH_TOTAL_BYTES = 80 * 1024 * 1024;
const MAX_HITS = 100;
const SKIPPED = new Set(['node_modules', '.git']);

const { promises: fsp } = fs;
const kb = (bytes) => (bytes < 1000 ? `${bytes} B` : bytes < 1e6 ? `${(bytes / 1e3).toFixed(1)} KB` : `${(bytes / 1e6).toFixed(1)} MB`).replace('.', ',');

export function appOr404(identifier) {
  const app = appDb.getAppByIdOrSubdomain(identifier);
  if (!app) throw new HttpError(404, `App '${String(identifier).slice(0, 80)}' nicht gefunden. list_apps zeigt alle Apps.`);
  return app;
}

/** Folder with the files of one version of an app (default: the published one). */
export function versionDir(app, version) {
  const current = app.version || 1;
  const wanted = version === undefined || version === null || version === '' ? current : Number(version);
  const dir = wanted === current ? path.join(appDir(app.id), 'content') : path.join(appDir(app.id), 'versions', `v${wanted}`);
  if (Number.isInteger(wanted) && wanted > 0 && fs.existsSync(dir)) return { dir, version: wanted };
  if (wanted === current) throw new HttpError(409, 'Die Dateien dieser App sind nicht mehr da. Lade sie mit deploy neu hoch.');
  throw new HttpError(404, `Version ${String(version).slice(0, 20)} ist nicht gespeichert. Vorhanden: ${storedVersions(app).join(', ')}.`);
}

export function storedVersions(app) {
  const dir = path.join(appDir(app.id), 'versions');
  const old = fs.existsSync(dir) ? fs.readdirSync(dir).map((n) => /^v(\d+)$/.exec(n)?.[1]).filter(Boolean).map(Number) : [];
  return [...new Set([...old, app.version || 1])].sort((a, b) => a - b);
}

/** "./js/../js/a.js" is refused, not repaired: whoever sends that has lost track of the path. */
export function cleanPath(input) {
  const bad = (why) => { throw new HttpError(400, `Ungültiger Pfad „${String(input).slice(0, 120)}“: ${why} Nimm den Pfad so, wie list_files ihn zeigt, z. B. "js/spiel.js".`); };
  if (typeof input !== 'string' || !input.trim()) bad('Er ist leer.');
  if (/[\u0000-\u001f]/.test(input) || input.length > 400) bad('Er enthält Steuerzeichen oder ist zu lang.');
  const slashed = input.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (slashed.startsWith('/') || /^[a-z]:/i.test(slashed)) bad('Er muss innerhalb der App liegen.');
  const parts = slashed.split('/');
  if (parts.some((p) => p === '..' || p === '.' || !p.trim())) bad('Er enthält „..“, „.“ oder leere Teile.');
  if (process.platform === 'win32' && (/[:*?"<>|]/.test(slashed) || parts.some((p) => /[. ]$/.test(p)))) bad('Dieses Zeichen geht hier nicht.');
  return parts.join('/');
}

/** lstat of dir/rel, null if there is nothing. Refuses links on the way: they may lead out of the app. orLink: rel itself may be one. */
async function statInside(dir, rel, { orLink = false } = {}) {
  let stat = null;
  let current = dir;
  const parts = rel.split('/');
  for (const [i, part] of parts.entries()) {
    current = path.join(current, part);
    stat = await fsp.lstat(current).catch(() => null);
    if (!stat) return null;
    if (stat.isSymbolicLink() && !(orLink && i === parts.length - 1)) throw new HttpError(400, `„${parts.slice(0, i + 1).join('/')}“ ist eine Verknüpfung. Verknüpfungen werden nicht gelesen oder geändert, mit edit_files und delete: true lassen sie sich entfernen.`);
    if (i < parts.length - 1 && !stat.isDirectory()) throw new HttpError(400, `„${parts.slice(0, i + 1).join('/')}“ ist eine Datei und kein Ordner.`);
  }
  return stat;
}

/** All files below dir: { files: [{ path, bytes }], links: [path], skipped: { node_modules: n } } */
export async function walk(dir, { all = false } = {}) {
  const result = { files: [], links: [], skipped: [] };
  const open = [''];
  while (open.length) {
    const rel = open.shift();
    for (const entry of (await fsp.readdir(path.join(dir, rel), { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) result.links.push(name);
      else if (entry.isDirectory()) {
        if (!all && SKIPPED.has(entry.name)) result.skipped.push(name);
        else open.push(name);
      } else if (entry.isFile()) {
        result.files.push({ path: name, bytes: (await fsp.stat(path.join(dir, name))).size });
        if (!all && result.files.length >= MAX_FILES) return { ...result, cut: true };
      }
    }
  }
  return result;
}

/** Text of a file, or null if it is not (lossless) UTF-8 text. */
export function asText(buffer) {
  if (buffer.subarray(0, 8000).includes(0)) return null;
  const text = buffer.toString('utf8');
  return Buffer.from(text, 'utf8').equals(buffer) ? text : null;
}

/** A build failed after the new files were saved: say what state the app is in now. */
export function explainBuildError(err, before) {
  if (err instanceof HttpError) return err;
  const now = appDb.getAppById(before.id);
  if (now?.status !== 'error' || now.version === before.version) return err;
  return new HttpError(502, `Version ${now.version} von '${now.subdomain}' ist gespeichert, startet aber nicht: ${err.message}\nget_logs zeigt den Grund. Bessere nach, oder nimm rollback_app, dann läuft wieder die vorige Version.`);
}

// -------------------------------------------------------------
// Secrets: deploy.json (env, password) and .env files are shown without their values
// -------------------------------------------------------------
const isEnvFile = (rel) => /(^|\/)\.env(\.[^/]*)?$/i.test(rel);
const isManifest = (rel) => /(^|\/)deploy\.json$/i.test(rel);
const MAX_SECRET_WORK = 50e6; // names × characters of a deploy.json, more would stop the server for seconds

export function withoutSecrets(rel, text) {
  if (isEnvFile(rel)) {
    // Quoted values may span several lines. Values that are commented out are often still in use
    return text.replace(/^([^\S\r\n]*(?:export[^\S\r\n]+)?[\w.-]+[^\S\r\n]*[=:][^\S\r\n]*)("(?:[^"\\]|\\[\s\S])*"[^\r\n]*|'[^']*'[^\r\n]*|[^\r\n]*)/gm, (all, name, value) => (value.trim() ? name + PASSWORD_MASK : all))
      .replace(/^([^\S\r\n]*#[^\r\n=:]*[=:][^\S\r\n]*)[^\s][^\r\n]*/gm, `$1${PASSWORD_MASK}`);
  }
  if (!isManifest(rel)) return text;
  const hideAll = () => text.replace(/(:\s*)(?:"(?:[^"\\\r\n]|\\.)*"?|-?\d[\d.eE+-]*)/g, `$1"${PASSWORD_MASK}"`);
  let manifest;
  try { manifest = JSON.parse(text); } catch { return hideAll(); }
  if (!manifest || typeof manifest !== 'object') return text;
  const env = manifest.env && typeof manifest.env === 'object' ? manifest.env : {};
  const names = new Set([...Object.keys(env), 'password']);
  if (names.size * text.length > MAX_SECRET_WORK) return hideAll();
  const nameOf = (quoted) => { try { return JSON.parse(quoted); } catch { return null; } };
  const shown = text.replace(/("(?:[^"\\]|\\.)*")(\s*:\s*)(?:"(?:[^"\\]|\\.)+"|-?[\d.eE+-]+|true|false)/g, (all, name, colon) => (names.has(nameOf(name)) ? `${name}${colon}"${PASSWORD_MASK}"` : all));
  // Unusual spelling (escaped names, nested values): rather show too little
  const secrets = [...Object.values(env), manifest.password].map((v) => (typeof v === 'string' ? v : JSON.stringify(v) ?? '')).filter((v) => v.length > 3 && v !== 'null' && v !== 'true' && v !== 'false');
  return secrets.some((v) => shown.includes(v) || shown.includes(JSON.stringify(v).slice(1, -1))) ? hideAll() : shown;
}

// -------------------------------------------------------------
// Reading
// -------------------------------------------------------------
/** Folder whose index.html the visitors see, relative to content/ ("" = content itself), null = server app. */
function webRoot(app, dir) {
  if (app.type !== 'static') return null;
  const root = staticService.rootIn(dir);
  return root ? path.relative(dir, root).replace(/\\/g, '/') : '';
}
const hasStart = (dir, root) => fs.existsSync(path.join(dir, root, 'index.html'));

export const dateien = {
  async list(app, { version, folder } = {}) {
    const at = versionDir(app, version);
    const start = folder ? cleanPath(String(folder).replace(/[/\\]+$/, '')) : '';
    const { files, links, skipped, cut } = await walk(at.dir);
    const found = start ? files.filter((f) => f.path === start || f.path.startsWith(`${start}/`)) : files;
    if (start && !found.length) throw new HttpError(404, `In „${start}“ liegen keine Dateien. Ohne folder zeigt list_files alle.`);
    return {
      version: at.version,
      type: app.type,
      webRoot: webRoot(app, at.dir),
      count: found.length,
      totalBytes: found.reduce((sum, f) => sum + f.bytes, 0),
      files: found,
      skipped,
      links,
      cut: !!cut
    };
  },

  async read(app, { version, file, from, to } = {}) {
    const at = versionDir(app, version);
    const rel = cleanPath(file);
    const stat = await statInside(at.dir, rel);
    if (!stat) throw new HttpError(404, `„${rel}“ gibt es in Version ${at.version} nicht. list_files zeigt alle Dateien.`);
    if (stat.isDirectory()) throw new HttpError(400, `„${rel}“ ist ein Ordner. list_files mit folder: "${rel}" zeigt, was darin liegt.`);
    if (stat.size > MAX_TEXT_BYTES) throw new HttpError(413, `„${rel}“ ist mit ${kb(stat.size)} zu groß zum Lesen. search_files findet Stellen darin nur bis ${kb(SEARCH_FILE_BYTES)}, sonst hilft pull_source am PC.`);
    const raw = asText(await fsp.readFile(path.join(at.dir, rel)));
    if (raw === null) throw new HttpError(415, `„${rel}“ ist keine Textdatei (${kb(stat.size)}). Mit edit_files lässt sie sich nur ganz ersetzen oder löschen.`);

    const text = withoutSecrets(rel, raw);
    const lines = text.split(/\r?\n/);
    if (lines.length > 1 && lines.at(-1) === '') lines.pop();
    const first = Math.max(1, Math.trunc(Number(from)) || 1);
    if (first > lines.length) throw new HttpError(400, `„${rel}“ hat nur ${lines.length} Zeilen.`);
    const wanted = Math.min(lines.length, Math.max(first, Math.trunc(Number(to)) || lines.length), first + MAX_READ_LINES - 1);
    const shown = [];
    let chars = 0;
    let shortened = 0;
    for (let i = first; i <= wanted; i++) {
      let line = lines[i - 1];
      if (line.length > MAX_LINE_CHARS) {
        line = `${line.slice(0, MAX_LINE_CHARS)} […${line.length - MAX_LINE_CHARS} Zeichen gekürzt]`;
        shortened++;
      }
      if (shown.length && chars + line.length > MAX_READ_CHARS) break;
      chars += line.length + 1;
      shown.push(line);
    }
    return {
      version: at.version, path: rel, bytes: stat.size, lines: lines.length,
      from: first, to: first + shown.length - 1, shortened, secretsHidden: text !== raw, content: shown.join('\n')
    };
  },

  /** Plain text search over all text files. No patterns: a bad one could stop the whole server. */
  async search(app, { version, text, folder, exactCase } = {}) {
    if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'Es fehlt "text", also wonach gesucht werden soll.');
    if (/[\r\n]/.test(text) || text.length > 500) throw new HttpError(400, 'Such nach einem Stück aus einer einzigen Zeile, höchstens 500 Zeichen.');
    const at = versionDir(app, version);
    const start = folder ? cleanPath(String(folder).replace(/[/\\]+$/, '')) : '';
    const { files } = await walk(at.dir);
    const fold = (t) => (exactCase ? t : t.toLowerCase());
    const needle = fold(text);
    const hits = [];
    const tooBig = [];
    let total = 0;
    let read = 0;
    for (const f of files) {
      if (start && f.path !== start && !f.path.startsWith(`${start}/`)) continue;
      if (f.bytes > SEARCH_FILE_BYTES || read + f.bytes > SEARCH_TOTAL_BYTES) {
        if (/\.(html?|css|m?[jt]sx?|cjs|json|svg|xml|md|txt|csv)$/i.test(f.path)) tooBig.push(f.path);
        continue;
      }
      read += f.bytes;
      const content = asText(await fsp.readFile(path.join(at.dir, f.path)));
      if (content === null) continue;
      const lines = withoutSecrets(f.path, content).split(/\r?\n/);
      for (const [i, line] of lines.entries()) {
        const column = fold(line).indexOf(needle);
        if (column < 0) continue;
        total++;
        if (hits.length >= MAX_HITS) continue;
        const cutFrom = line.length > 300 ? Math.max(0, column - 120) : 0;
        const piece = line.length > 300 ? line.slice(cutFrom, column + needle.length + 160) : line;
        hits.push({ path: f.path, line: i + 1, text: `${cutFrom ? '…' : ''}${piece.trimEnd()}${cutFrom + piece.length < line.length ? '…' : ''}` });
      }
    }
    return { version: at.version, total, hits, tooBig };
  },

  /** Several changes, all or nothing, as exactly one new version. */
  async edit(app, { edits, expectedVersion, dryRun, type } = {}) {
    if (type !== undefined && !['static', 'docker'].includes(type)) throw new HttpError(400, '"type" ist static oder docker.');
    if (dryRun) {
      const at = versionDir(app);
      if (expectedVersion && Number(expectedVersion) !== at.version) throw new HttpError(409, `„${app.subdomain}“ hat inzwischen Version ${at.version}, nicht ${expectedVersion}. Lies die Dateien neu.`);
      const plan = await planEdits(at.dir, edits);
      return { dryRun: true, version: at.version, changes: await describeAll(plan, { maxLines: 60 }) };
    }

    let changes = [];
    const result = await deployerService.updateExistingApp(app, {
      requestedType: type, // without it the app stays what it is
      expectedVersion,
      fill: async (newDir, current) => {
        const at = versionDir(current);
        const plan = await planEdits(at.dir, edits);
        const before = webRoot(current, at.dir);
        await copyTree(at.dir, newDir, { link: true });
        for (const c of plan) await writeChange(newDir, c);
        if (before !== null && (type || current.type) === 'static' && hasStart(at.dir, before)) {
          const after = webRoot(current, newDir);
          if (!hasStart(newDir, after)) throw new HttpError(400, `Danach hätte die Seite keine Startseite mehr, es wurde nichts geändert.${before ? ` Die Dateien liegen im Ordner „${before}“, der Pfad fängt also mit "${before}/" an.` : ' Die index.html muss bleiben.'}`);
        }
        changes = await describeAll(plan, { maxLines: 0 });
      }
    }).catch((err) => { throw explainBuildError(err, app); });
    return { ...result, changes };
  }
};

// -------------------------------------------------------------
// Edits
// -------------------------------------------------------------
const MAX_EDITS = 200;

/** Checks all edits against the files in dir and returns [{ path, before, after, mode }] (null = not there). */
async function planEdits(dir, edits) {
  if (!Array.isArray(edits) || !edits.length) throw new HttpError(400, '"edits" muss eine Liste mit mindestens einer Änderung sein.');
  if (edits.length > MAX_EDITS) throw new HttpError(400, `Höchstens ${MAX_EDITS} Änderungen auf einmal.`);
  const files = new Map();
  const problems = [];
  for (const [i, edit] of edits.entries()) {
    try {
      await applyEdit(dir, files, edit);
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      problems.push(`${edits.length > 1 ? `Änderung ${i + 1}: ` : ''}${err.message}`);
    }
  }
  if (problems.length) throw new HttpError(400, `Nichts geändert. ${problems.slice(0, 10).join(' ')}`);
  const plan = [...files.values()].filter((f) => (f.before === null ? f.after !== null : f.after === null || !f.before.equals(f.after)));
  if (!plan.length) throw new HttpError(400, 'Die Dateien sehen schon genau so aus. Es gibt keine neue Version.');
  return plan;
}

async function applyEdit(dir, files, edit) {
  if (!edit || typeof edit !== 'object') throw new HttpError(400, 'Jede Änderung ist ein Objekt mit path.');
  const rel = cleanPath(edit.path);
  let file = files.get(rel);
  if (!file) {
    const stat = await statInside(dir, rel, { orLink: edit.delete === true });
    const link = stat?.isSymbolicLink(); // only the link goes, never what it leads to
    if (stat && !stat.isFile() && !link) throw new HttpError(400, `„${rel}“ ist ein Ordner. Nenne die einzelnen Dateien.`);
    const before = link ? Buffer.alloc(0) : stat ? await fsp.readFile(path.join(dir, rel)) : null;
    file = { path: rel, before, after: before, mode: link ? undefined : stat?.mode };
    files.set(rel, file);
  }

  const kinds = ['content', 'old_text', 'delete'].filter((k) => (k === 'delete' ? edit.delete === true : edit[k] !== undefined && edit[k] !== null));
  if (kinds.length !== 1) throw new HttpError(400, `„${rel}“: genau eines angeben, content (ganze Datei), old_text mit new_text (Textstelle) oder delete: true.`);

  if (kinds[0] === 'delete') {
    if (file.after === null) throw new HttpError(404, `„${rel}“ gibt es nicht.`);
    file.after = null;
    return;
  }

  if (kinds[0] === 'content') {
    if (typeof edit.content !== 'string') throw new HttpError(400, `„${rel}“: content muss Text sein.`);
    if (edit.encoding !== undefined && !['utf8', 'base64'].includes(edit.encoding)) throw new HttpError(400, `„${rel}“: encoding ist utf8 oder base64.`);
    if (edit.encoding !== 'base64') refuseMask(rel, edit.content);
    file.after = Buffer.from(edit.content, edit.encoding === 'base64' ? 'base64' : 'utf8');
    return;
  }

  const { old_text: oldText, new_text: newText } = edit;
  if (typeof oldText !== 'string' || !oldText) throw new HttpError(400, `„${rel}“: old_text ist leer. Für eine neue Datei nimm content.`);
  if (typeof newText !== 'string') throw new HttpError(400, `„${rel}“: new_text fehlt ("" löscht die Stelle).`);
  if (file.after === null) throw new HttpError(404, `„${rel}“ gibt es nicht. Für eine neue Datei nimm content.`);
  const text = asText(file.after);
  if (text === null) throw new HttpError(415, `„${rel}“ ist keine Textdatei. Sie lässt sich nur ganz ersetzen.`);
  refuseMask(rel, newText);
  // read_file shows every line ending as \n
  const windows = !text.includes(oldText) && text.includes('\r\n');
  const ending = (t) => (windows ? t.replace(/\r?\n/g, '\r\n') : t);
  const parts = text.split(ending(oldText));
  if (parts.length === 1) throw new HttpError(400, `„${rel}“: old_text kommt nicht vor. Lies die Stelle mit read_file neu und übernimm sie genau, auch die Leerzeichen.${isManifest(rel) || isEnvFile(rel) ? ' Verdeckte Werte lassen sich so nicht treffen, dafür gibt es set_env.' : ''}`);
  if (parts.length > 2 && edit.replace_all !== true) throw new HttpError(400, `„${rel}“: old_text kommt ${parts.length - 1} Mal vor. Nimm mehr Text darum herum, damit die Stelle eindeutig ist, oder replace_all: true.`);
  file.after = Buffer.from(parts.join(ending(newText)), 'utf8');
}

/** Hidden values sent back would replace the real ones. */
function refuseMask(rel, text) {
  if ((isManifest(rel) || isEnvFile(rel)) && text.includes(PASSWORD_MASK)) {
    throw new HttpError(400, `„${rel}“: „${PASSWORD_MASK}“ steht nur für einen verdeckten Wert und würde ihn überschreiben. Ändere einzelne Stellen mit old_text, Werte mit set_env.`);
  }
}

const DIFF_CHARS = 14000;

/** [{ path, before, after }] → [{ path, change, added, removed, diff }] with a limited total length. */
export async function describeAll(changes, { maxLines }) {
  const out = [];
  let left = DIFF_CHARS;
  for (const { path: rel, before, after } of changes) {
    const change = before === null ? 'neu' : after === null ? 'gelöscht' : 'geändert';
    const texts = [before, after].map((b) => (b === null ? '' : b.length > MAX_TEXT_BYTES ? null : asText(b)));
    if (texts.includes(null)) {
      out.push({ path: rel, change, bytes: after?.length ?? 0 });
      continue;
    }
    const [a, b] = texts.map((t) => withoutSecrets(rel, t));
    const result = { path: rel, change, ...compareTexts(a, b, { maxLines: left > 0 ? maxLines : 0 }) };
    if (change === 'geändert' && !result.added && !result.removed) result.diff = '(nur verdeckte Werte oder Zeilenenden)';
    left -= result.diff?.length || 0;
    out.push(result);
    await new Promise(setImmediate); // the other apps are served in between
  }
  return out;
}

/** The copy shares its unchanged files with the version before, so a file is always replaced, never written into. */
async function writeChange(dir, { path: rel, after, mode }) {
  const file = path.join(dir, rel);
  await fsp.rm(file, { force: true });
  if (after === null) {
    // Empty folders are not kept, just like in a ZIP
    for (let up = path.dirname(file); up !== dir && !(await fsp.readdir(up)).length; up = path.dirname(up)) await fsp.rmdir(up);
    return;
  }
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, after, { flag: 'wx', ...(mode ? { mode } : {}) });
}

/**
 * Copy the files of an app without blocking the other apps. link: share unchanged files with the original
 * (hard links) instead of storing them twice. SnapHost never writes into an existing file of an app.
 */
export async function copyTree(from, to, { link = false } = {}) {
  await fsp.mkdir(to, { recursive: true });
  for (const entry of await fsp.readdir(from, { withFileTypes: true })) {
    const [a, b] = [path.join(from, entry.name), path.join(to, entry.name)];
    if (entry.isDirectory()) await copyTree(a, b, { link });
    else if (entry.isSymbolicLink()) {
      const target = await fsp.readlink(a);
      await fsp.symlink(target, b, process.platform === 'win32' && path.isAbsolute(target) ? 'junction' : undefined); // the only kind Windows allows everyone
    }
    else if (entry.isFile()) {
      if (link && await fsp.link(a, b).then(() => true, () => false)) continue;
      await fsp.copyFile(a, b);
    }
  }
}
