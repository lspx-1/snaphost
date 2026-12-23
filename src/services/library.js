import crypto from 'crypto';
import { db, appDb, tx } from '../db.js';
import { HttpError } from '../utils/errors.js';
import { isRandomSlug } from '../utils/slug.js';
import { GLYPHS } from '../../public/js/glyphs.js';
import { sortRules } from './sortregeln.js';

/**
 * The library: folders, places, dock and icons of the apps.
 * Every change goes through change(), which is all-or-nothing and writes an undo record.
 */

const MAX_FOLDERS = 200;
const MAX_MOVES = 1000;
const MAX_DOCK = 6; // same as DOCK_MAX in public/js/zustand.js
const KEEP_SNAPSHOTS = 50;

const q = {
  folders: db.prepare(`SELECT * FROM folders ORDER BY position, created_at, id`),
  folderById: db.prepare(`SELECT * FROM folders WHERE id = ?`),
  folderByKey: db.prepare(`SELECT * FROM folders WHERE name_key = ?`),
  insertFolder: db.prepare(`INSERT INTO folders (id, name, name_key, position, created_at) VALUES (?, ?, ?, ?, ?)`),
  renameFolder: db.prepare(`UPDATE folders SET name = ?, name_key = ? WHERE id = ?`),
  placeFolder: db.prepare(`UPDATE folders SET position = ? WHERE id = ?`),
  deleteFolder: db.prepare(`DELETE FROM folders WHERE id = ?`),
  lastFolder: db.prepare(`SELECT MAX(position) AS p FROM folders`),
  counts: db.prepare(`SELECT folder_id, COUNT(*) AS n FROM apps WHERE deleted_at IS NULL AND folder_id IS NOT NULL GROUP BY folder_id`),
  layout: db.prepare(`SELECT id, subdomain, title, folder_id, position, dock, icon, hand_placed FROM apps WHERE deleted_at IS NULL`),
  // "IS" also matches NULL (home screen)
  range: db.prepare(`SELECT MIN(position) AS first, MAX(position) AS last FROM apps WHERE deleted_at IS NULL AND folder_id IS ?`),
  emptyOut: db.prepare(`UPDATE apps SET folder_id = NULL, position = ? WHERE id = ?`),
  inFolder: db.prepare(`SELECT id FROM apps WHERE deleted_at IS NULL AND folder_id = ? ORDER BY position, id`),
  dockCount: db.prepare(`SELECT COUNT(*) AS n FROM apps WHERE deleted_at IS NULL AND dock = 1 AND status != 'expired'`),
  insertSnapshot: db.prepare(`INSERT INTO layout_snapshots (id, created_at, reason, data, kind) VALUES (?, ?, ?, ?, ?)`),
  pruneSnapshots: db.prepare(`DELETE FROM layout_snapshots WHERE rowid NOT IN (SELECT rowid FROM layout_snapshots ORDER BY rowid DESC LIMIT ${KEEP_SNAPSHOTS})`),
  snapshot: db.prepare(`SELECT * FROM layout_snapshots WHERE id = ?`),
  snapshots: db.prepare(`SELECT * FROM layout_snapshots ORDER BY rowid DESC`),
  lastChange: db.prepare(`SELECT * FROM layout_snapshots WHERE kind = 'change' AND undone_at IS NULL ORDER BY rowid DESC LIMIT 1`),
  markUndone: db.prepare(`UPDATE layout_snapshots SET undone_at = ? WHERE id = ?`)
};

const newId = (prefix) => prefix + crypto.randomBytes(6).toString('hex');
const folderKey = (name) => name.toLocaleLowerCase('de');
const isHome = (ref) => ref === null || (typeof ref === 'string' && ['', 'startseite', 'startbildschirm', 'home'].includes(ref.trim().toLowerCase()));

/** One-line text without control characters, or an error. */
function cleanText(value, what, max) {
  if (typeof value !== 'string') throw new HttpError(400, `${what} muss Text sein.`);
  const text = value.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if ([...text].length > max) throw new HttpError(400, `${what} ist zu lang (höchstens ${max} Zeichen).`);
  return text;
}

function cleanFolderName(value) {
  const name = cleanText(value, 'Der Ordnername', 40);
  if (!name) throw new HttpError(400, 'Der Ordner braucht einen Namen.');
  if (isHome(name)) throw new HttpError(400, `„${name}“ ist die Startseite und kann kein Ordner sein.`);
  if (folderKey(name) === 'abgelaufen') throw new HttpError(400, 'Den Ordner „Abgelaufen“ gibt es schon von selbst. Abgelaufene Apps liegen automatisch darin.');
  if (folderKey(name) === 'papierkorb') throw new HttpError(400, '„Papierkorb“ kann kein Ordner sein. Zum Löschen gibt es den echten Papierkorb.');
  return name;
}

function cleanPosition(value) {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e12) throw new HttpError(400, 'Die Position muss eine Zahl sein.');
  return n;
}

const asBool = (v) => v === true || v === 1 || v === 'true' || v === '1';

const HEX = /^#[0-9a-f]{6}$/i;

/** Checks an icon and returns it with known fields only (null or {} = automatic). A plain string is a glyph name. */
function cleanIcon(value) {
  if (value === null || value === '') return null;
  const icon = typeof value === 'string' ? { kind: 'glyph', glyph: value } : value;
  if (typeof icon !== 'object' || Array.isArray(icon)) throw new HttpError(400, 'Das Symbol ist ungültig.');
  if (!Object.keys(icon).length) return null;
  const out = { kind: icon.kind || (icon.glyph ? 'glyph' : icon.text ? 'text' : undefined) };
  if (out.kind === 'glyph') {
    if (typeof icon.glyph !== 'string' || !Object.hasOwn(GLYPHS, icon.glyph)) {
      throw new HttpError(400, `Das Zeichen „${String(icon.glyph).slice(0, 40)}“ gibt es nicht. Erlaubt sind: ${iconNames().join(', ')}.`);
    }
    out.glyph = icon.glyph;
  } else if (out.kind === 'text') {
    out.text = [...cleanText(icon.text ?? '', 'Der Text im Symbol', 20)].slice(0, 3).join('');
    if (!out.text) throw new HttpError(400, 'Der Text im Symbol fehlt.');
  } else if (out.kind !== 'image') { // image = favicon of the app itself, never a foreign address
    throw new HttpError(400, 'Ein Symbol ist entweder glyph, text oder image.');
  }
  for (const k of ['bg', 'fg', 'z']) {
    if (icon[k] === undefined || icon[k] === null || icon[k] === '') continue;
    if (typeof icon[k] !== 'string' || !HEX.test(icon[k])) throw new HttpError(400, `Die Farbe ${k} muss so aussehen: #1c2322.`);
    out[k] = icon[k].toLowerCase();
  }
  return out;
}

export const iconNames = () => Object.keys(GLYPHS);

// -------------------------------------------------------------
// Undo records
// -------------------------------------------------------------
function readLayout() {
  const folders = {};
  for (const f of q.folders.all()) folders[f.id] = { name: f.name, position: f.position, created_at: f.created_at };
  const apps = {};
  for (const { id, ...a } of q.layout.all()) apps[id] = a;
  return { folders, apps };
}

/** Only what differs: { folders: {id: [before, after]}, apps: {id: [before, after]} } */
function diffLayout(before, after) {
  const diff = (a, b) => {
    const out = {};
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (JSON.stringify(a[id]) !== JSON.stringify(b[id])) out[id] = [a[id] || null, b[id] || null];
    }
    return out;
  };
  return { folders: diff(before.folders, after.folders), apps: diff(before.apps, after.apps) };
}

function describeChanges({ folders, apps }, before, after) {
  const lines = [];
  const place = (id, layout) => (id && layout.folders[id] ? `Ordner „${layout.folders[id].name}“` : 'Startseite');
  for (const [a, b] of Object.values(folders)) {
    if (!a) lines.push(`Ordner „${b.name}“ angelegt`);
    else if (!b) lines.push(`Ordner „${a.name}“ entfernt`);
    else if (a.name !== b.name) lines.push(`Ordner „${a.name}“ heißt jetzt „${b.name}“`);
    else lines.push(`Ordner „${a.name}“ verschoben`);
  }
  for (const [a, b] of Object.values(apps)) {
    if (!a || !b) continue;
    const parts = [];
    if (a.folder_id !== b.folder_id) parts.push(`${place(a.folder_id, before)} → ${place(b.folder_id, after)}`);
    if (!!a.dock !== !!b.dock) parts.push(b.dock ? 'liegt jetzt im Dock' : 'liegt nicht mehr im Dock');
    if (a.title !== b.title) parts.push(`heißt jetzt „${b.title}“`);
    if (a.icon !== b.icon) parts.push(b.icon ? 'hat ein neues Symbol' : 'hat wieder das automatische Symbol');
    if (!parts.length) parts.push('hat einen neuen Platz');
    lines.push(`${b.subdomain}: ${parts.join(', ')}`);
  }
  return lines;
}

/** Marks a rollback that is wanted (dry run) and carries the result out of the transaction. */
class DryRun extends Error {
  constructor(result) {
    super('dry run');
    this.result = result;
  }
}

/**
 * Run a layout change: all or nothing, with an undo record if anything changed.
 * Returns { result, changes: [readable lines], undoId }.
 */
function change(reason, fn, { dryRun = false, kind = 'change', extra = {} } = {}) {
  try {
    return tx(() => {
      const before = readLayout();
      const result = fn();
      const after = readLayout();
      const diff = diffLayout(before, after);
      const changes = describeChanges(diff, before, after);
      if (dryRun) throw new DryRun({ result, changes, undoId: null });
      if (!changes.length) return { result, changes, undoId: null };
      const undoId = newId('lay_');
      q.insertSnapshot.run(undoId, new Date().toISOString(), reason, JSON.stringify({ ...before, diff, changes, ...extra }), kind);
      q.pruneSnapshots.run();
      return { result, changes, undoId };
    });
  } catch (err) {
    if (err instanceof DryRun) return err.result;
    throw err;
  }
}

// -------------------------------------------------------------
// Folders
// -------------------------------------------------------------
function createFolder(value, position) {
  const name = cleanFolderName(value);
  if (q.folderByKey.get(folderKey(name))) throw new HttpError(409, `Den Ordner „${name}“ gibt es schon.`);
  if (q.folders.all().length >= MAX_FOLDERS) throw new HttpError(400, `Mehr als ${MAX_FOLDERS} Ordner gehen nicht.`);
  const id = newId('ord_');
  q.insertFolder.run(id, name, folderKey(name), position ?? (q.lastFolder.get().p ?? -1) + 1, new Date().toISOString());
  sortRules.folderGone(name, false);
  return q.folderById.get(id);
}

function renameFolder(folder, value) {
  const name = cleanFolderName(value);
  const other = q.folderByKey.get(folderKey(name));
  if (other && other.id !== folder.id) throw new HttpError(409, `Den Ordner „${other.name}“ gibt es schon.`);
  q.renameFolder.run(name, folderKey(name), folder.id);
  sortRules.folderRenamed(folder.name, name);
}

/** Folder by id or name, or null. */
function findFolder(ref) {
  if (typeof ref !== 'string' || !ref.trim()) return null;
  return q.folderById.get(ref.trim()) || q.folderByKey.get(folderKey(ref.replace(/\s+/g, ' ').trim())) || null;
}

/** Folder for a name or id; an unknown name creates the folder. null = home screen. */
function ensureFolder(ref) {
  if (isHome(ref)) return null;
  if (typeof ref !== 'string') throw new HttpError(400, 'Der Ordner muss ein Name sein.');
  const found = findFolder(ref);
  if (found) return found;
  if (/^ord_[0-9a-f]{12}$/.test(ref.trim())) throw new HttpError(404, `Den Ordner ${ref.trim()} gibt es nicht mehr.`);
  return createFolder(ref);
}

/** Apps go to the end of the home screen, in the order they had in the folder. */
function dissolveFolder(folder) {
  let last = q.range.get(null).last ?? -1;
  for (const { id } of q.inFolder.all(folder.id)) q.emptyOut.run(++last, id);
  q.deleteFolder.run(folder.id);
}

const formatFolder = (f, count) => ({ id: f.id, name: f.name, position: f.position, count });

// -------------------------------------------------------------
// Public API
// -------------------------------------------------------------
export const library = {
  cleanTitle(value) {
    return cleanText(value, 'Der Name', 120);
  },

  listFolders() {
    const counts = new Map(q.counts.all().map((r) => [r.folder_id, r.n]));
    return q.folders.all().map((f) => formatFolder(f, counts.get(f.id) || 0));
  },

  /** Name of an existing folder for a name or id, else the checked name for a new one. */
  folderNameFor(ref) {
    return findFolder(ref)?.name || cleanFolderName(ref);
  },

  findFolder,

  folderNames() {
    return new Map(q.folders.all().map((f) => [f.id, f.name]));
  },

  addFolder(name) {
    const { result, undoId } = change('Ordner angelegt', () => createFolder(name));
    return { folder: formatFolder(result, 0), undoId };
  },

  editFolder(id, { name, position } = {}) {
    if (name === undefined && position === undefined) throw new HttpError(400, 'Nichts zu ändern: name oder position fehlt.');
    const { undoId } = change(name !== undefined ? 'Ordner umbenannt' : 'Ordner verschoben', () => {
      const folder = q.folderById.get(id);
      if (!folder) throw new HttpError(404, 'Den Ordner gibt es nicht.');
      if (name !== undefined) renameFolder(folder, name);
      if (position !== undefined) q.placeFolder.run(cleanPosition(position), folder.id);
    });
    return { folder: this.listFolders().find((f) => f.id === id), undoId };
  },

  removeFolder(id) {
    const { result, undoId } = change('Ordner aufgelöst', () => {
      const folder = q.folderById.get(id);
      if (!folder) throw new HttpError(404, 'Den Ordner gibt es nicht.');
      const moved = q.inFolder.all(id).length;
      dissolveFolder(folder);
      sortRules.folderGone(folder.name, true);
      return { name: folder.name, moved };
    });
    return { ...result, undoId };
  },

  /**
   * Sort many apps at once. Collects all mistakes and changes nothing if there is one.
   * byHand: the user did it in the interface. hand_placed marks apps that lie where they are on purpose
   * (dragged by the user, or taken out of a folder by anyone): the sorting rules leave them alone.
   */
  organize({ folders = [], moves = [], removeEmptyFolders = false, reason, dryRun = false } = {}, { byHand = false } = {}) {
    if (!Array.isArray(folders) || !Array.isArray(moves)) throw new HttpError(400, '"folders" und "moves" müssen Listen sein.');
    if (folders.length > MAX_FOLDERS || moves.length > MAX_MOVES) throw new HttpError(400, `Höchstens ${MAX_FOLDERS} Ordner und ${MAX_MOVES} Apps auf einmal.`);
    if (!folders.length && !moves.length && !asBool(removeEmptyFolders)) throw new HttpError(400, 'Nichts zu tun: "folders" oder "moves" fehlt.');
    const why = reason === undefined || reason === null || reason === '' ? 'Aufgeräumt' : cleanText(reason, 'Der Grund', 200);

    const { changes, undoId } = change(why, () => {
      const problems = [];
      const attempt = (fn) => {
        try {
          fn();
        } catch (err) {
          if (!(err instanceof HttpError)) throw err;
          if (!problems.includes(err.message)) problems.push(err.message);
        }
      };
      let dockGrows = false;
      const wanted = new Set(); // named in "folders": stay even if they are still empty

      for (const entry of folders) {
        attempt(() => {
          const f = typeof entry === 'string' ? { name: entry } : entry;
          if (!f || typeof f !== 'object') throw new HttpError(400, 'Jeder Eintrag in "folders" braucht einen Namen.');
          let folder = findFolder(f.name ?? f.id);
          if (f.rename !== undefined && f.rename !== null && f.rename !== '') {
            if (!folder) throw new HttpError(404, `Den Ordner „${String(f.name ?? f.id).slice(0, 60)}“ gibt es nicht.`);
            renameFolder(folder, f.rename);
          } else if (!folder) {
            folder = createFolder(f.name);
          }
          if (f.position !== undefined && f.position !== null) q.placeFolder.run(cleanPosition(f.position), folder.id);
          wanted.add(folder.id);
        });
      }

      for (const move of moves) {
        attempt(() => {
          if (!move || typeof move !== 'object') throw new HttpError(400, 'Jeder Eintrag in "moves" braucht eine App.');
          const app = appDb.getAppByIdOrSubdomain(move.app);
          if (!app) {
            throw new HttpError(404, appDb.findInTrash(move.app)
              ? `„${String(move.app)}“ liegt im Papierkorb.`
              : `Die App „${String(move.app).slice(0, 80)}“ gibt es nicht.`);
          }
          const updates = {};
          if (move.folder !== undefined) {
            const target = ensureFolder(move.folder)?.id || null;
            if (target !== app.folder_id) {
              updates.folder_id = target;
              updates.position = (q.range.get(target).last ?? -1) + 1;
              updates.hand_placed = byHand || !target;
            } else if (byHand && move.position !== undefined && move.position !== null) updates.hand_placed = true;
          }
          if (move.position !== undefined && move.position !== null) updates.position = cleanPosition(move.position);
          if (move.dock !== undefined && move.dock !== null) {
            updates.dock = asBool(move.dock);
            if (updates.dock && !app.dock) dockGrows = true;
          }
          if (move.title !== undefined && move.title !== null) updates.title = this.cleanTitle(move.title) || app.subdomain;
          if (move.icon !== undefined) updates.icon = cleanIcon(move.icon);
          appDb.updateApp(app.id, updates);
        });
      }

      // Counted at the end, so that two apps can swap places
      if (dockGrows && q.dockCount.get().n > MAX_DOCK) problems.push(`Im Dock ist nur Platz für ${MAX_DOCK} Apps.`);

      if (asBool(removeEmptyFolders)) {
        for (const f of this.listFolders()) if (!f.count && !wanted.has(f.id)) q.deleteFolder.run(f.id);
      }

      if (problems.length) {
        const shown = problems.slice(0, 20).join(' ');
        throw new HttpError(400, `Nichts geändert. ${shown}${problems.length > 20 ? ` Und ${problems.length - 20} weitere Fehler.` : ''}`);
      }
    }, { dryRun: asBool(dryRun) });

    return { changes, undoId };
  },

  canUndo() {
    return !!q.lastChange.get();
  },

  /**
   * Take back one change (default: the latest). Only touches what that change did and what
   * has not been changed again since, so later work, new apps and new titles survive.
   * Undoing an undo brings the change back.
   */
  undo(id) {
    if (id !== undefined && id !== null && typeof id !== 'string') throw new HttpError(400, 'Die id muss Text sein.');
    const snap = id ? q.snapshot.get(id) : q.lastChange.get();
    if (!snap) throw new HttpError(404, id ? 'Diesen Stand gibt es nicht mehr.' : 'Es gibt nichts zum Rückgängigmachen.');
    if (snap.undone_at) throw new HttpError(409, 'Das wurde schon rückgängig gemacht.');
    const { diff, undoes } = JSON.parse(snap.data);

    const { changes, undoId } = change(`Rückgängig: ${snap.reason}`, () => {
      const alias = new Map(); // folder that had to be merged into one of the same name
      for (const [fid, [was, now]] of Object.entries(diff.folders)) {
        const current = q.folderById.get(fid);
        if (was && !now && !current) {
          const sameName = q.folderByKey.get(folderKey(was.name));
          if (sameName) alias.set(fid, sameName.id);
          else q.insertFolder.run(fid, was.name, folderKey(was.name), was.position, was.created_at);
          sortRules.folderGone(was.name, false);
        } else if (was && now && current) {
          if (current.name === now.name && !this._nameTaken(was.name, fid)) {
            q.renameFolder.run(was.name, folderKey(was.name), fid);
            sortRules.folderRenamed(now.name, was.name);
          }
          if (current.position === now.position) q.placeFolder.run(was.position, fid);
        }
      }

      for (const [appId, [was, now]] of Object.entries(diff.apps)) {
        const app = was && now && appDb.getAppById(appId);
        if (!app) continue;
        const updates = {};
        if (app.folder_id === now.folder_id && app.position === now.position) {
          const target = alias.get(was.folder_id) || was.folder_id;
          updates.folder_id = target && q.folderById.get(target) ? target : null;
          updates.position = was.position;
        }
        if (app.dock === now.dock) updates.dock = was.dock;
        if (app.title === now.title) updates.title = was.title;
        if (app.icon === now.icon) updates.icon = was.icon;
        if (app.hand_placed === now.hand_placed) updates.hand_placed = was.hand_placed;
        appDb.updateApp(appId, updates);
      }

      for (const [fid, [was]] of Object.entries(diff.folders)) {
        if (!was && q.folderById.get(fid) && !q.inFolder.all(fid).length) q.deleteFolder.run(fid);
      }

      q.markUndone.run(new Date().toISOString(), snap.id);
      if (undoes) q.markUndone.run(null, undoes);
    }, { kind: 'undo', extra: { undoes: snap.id } });

    return { changes, undoId, undone: { id: snap.id, reason: snap.reason, createdAt: snap.created_at } };
  },

  _nameTaken(name, exceptId) {
    const other = q.folderByKey.get(folderKey(name));
    return !!other && other.id !== exceptId;
  },

  history() {
    return q.snapshots.all().map((s) => ({
      id: s.id,
      createdAt: s.created_at,
      reason: s.reason,
      kind: s.kind,
      undone: !!s.undone_at,
      changes: JSON.parse(s.data).changes || []
    }));
  },

  /**
   * Place for a new app. An explicit folder wins (created if missing), otherwise the folder of the sorting
   * rule that fits (ruleFolder), otherwise the folder where most apps with the same name start live
   * (halfkey-stellar → folder of halfkey), otherwise the front of the home screen.
   */
  placeNewApp(subdomain, folderRef, ruleFolder = null) {
    let folderId = null;
    if (folderRef !== undefined && folderRef !== null && folderRef !== '') folderId = ensureFolder(folderRef)?.id || null;
    else folderId = this.folderForRule(ruleFolder) || this.relatedFolder(subdomain);
    return { folder_id: folderId, position: (q.range.get(folderId).first ?? 1) - 1 };
  },

  /** Id of the folder a rule names, created if missing. A rule never makes an upload fail. */
  folderForRule(name) {
    try {
      return name ? ensureFolder(name)?.id || null : null;
    } catch (err) {
      console.warn('[Sortieren] Regel übersprungen:', err.message);
      return null;
    }
  },

  relatedFolder(subdomain) {
    const start = subdomain.split('-')[0];
    if (start.length < 3 || GENERIC_STARTS.has(start) || isRandomSlug(subdomain)) return null;
    const votes = new Map();
    for (const a of q.layout.all()) {
      if (!a.folder_id || a.subdomain.split('-')[0] !== start || isRandomSlug(a.subdomain)) continue;
      votes.set(a.folder_id, (votes.get(a.folder_id) || 0) + 1);
    }
    const best = [...votes].filter(([id]) => q.folderById.get(id)).sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : null;
  },

  folderExists(id) {
    return !!id && !!q.folderById.get(id);
  }
};

// Name starts that say nothing about what belongs together
const GENERIC_STARTS = new Set([
  'app', 'web', 'site', 'website', 'webseite', 'seite', 'page', 'projekt', 'project', 'my', 'mein', 'meine', 'mini',
  'the', 'der', 'die', 'das', 'neu', 'neue', 'new', 'old', 'alt', 'test', 'tests', 'demo', 'tmp', 'temp', 'index', 'dist',
  'build', 'kopie', 'copy', 'game', 'spiel', 'landing', 'entwurf', 'design', 'html'
]);
