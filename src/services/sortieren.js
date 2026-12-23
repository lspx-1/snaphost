import fs from 'fs';
import path from 'path';
import { db, appDb, tx } from '../db.js';
import { HttpError } from '../utils/errors.js';
import { isRandomSlug } from '../utils/slug.js';
import { glatt, passendeRegel } from '../../public/js/regeln.js';
import { library } from './library.js';
import { sortRules } from './sortregeln.js';
import { appDir } from './storage.js';

/**
 * Keeps the home screen sorted: rules (folder + words) for new uploads and for sort_home, wishes in words for the
 * agents. Rules only ever touch apps that lie loose on the home screen, never the dock, never a folder, and never an
 * app somebody put there on purpose (hand_placed, see library.organize).
 */
const MAX_RULES = 60;
const MAX_WORDS = 60;
const MAX_WISHES = 2000;
const SORTED_AT = 'home_sorted_at';

// -------------------------------------------------------------
// Rules
// -------------------------------------------------------------
/** Rules that count right now: not those whose folder the user has deleted. */
const activeRules = () => sortRules.read().rules.filter((r) => !r.off || library.findFolder(r.folder));

/** What a rule looks at. A random address or a name taken over from the address says nothing. */
function textsOf(app) {
  const address = isRandomSlug(app.subdomain) ? '' : app.subdomain;
  return [app.title === app.subdomain ? '' : app.title, address, app.page_title || titleFromFiles(app.id)];
}

/** Title of the start page, as long as there is no screenshot that has read it. */
function titleFromFiles(appId) {
  for (const name of ['index.html', 'public/index.html']) {
    let file = null;
    try {
      file = fs.openSync(path.join(appDir(appId), 'content', name), 'r');
      const start = Buffer.alloc(65536);
      const length = fs.readSync(file, start, 0, start.length, 0);
      const title = /<title[^>]*>([^<]{1,300})/i.exec(start.toString('utf8', 0, length))?.[1].trim();
      if (title) return title;
    } catch (_) { /* no such file */ } finally {
      if (file !== null) fs.closeSync(file);
    }
  }
  return '';
}

/** Folder name for a new app, or null. An upload never fails because of a rule. */
export function ruleFolderFor(app) {
  try {
    const rules = activeRules();
    return rules.length ? passendeRegel(rules, textsOf(app))?.folder || null : null;
  } catch (err) {
    console.warn('[Sortieren]', err.message);
    return null;
  }
}

function cleanWords(value, folder) {
  const list = typeof value === 'string' ? value.split(/[,;\n]/) : value;
  if (!Array.isArray(list)) throw new HttpError(400, `Bei „${folder}“ fehlen die Wörter (words), z. B. ["jam", "game"]. Eine leere Liste löscht die Regel.`);
  const words = new Map();
  for (const entry of list) {
    if (typeof entry !== 'string') throw new HttpError(400, `Die Wörter für „${folder}“ müssen Text sein.`);
    const word = entry.replace(/[\p{Cc}\s]+/gu, ' ').trim();
    if (!word) continue;
    if ([...word].length > 60) throw new HttpError(400, `Ein Wort für „${folder}“ ist zu lang (höchstens 60 Zeichen). Mehrere Wörter mit Komma trennen.`);
    if (!glatt(word).trim()) throw new HttpError(400, `„${word}“ geht nicht als Wort, darin ist kein Buchstabe und keine Zahl.`);
    if (!words.has(glatt(word))) words.set(glatt(word), word);
  }
  if (words.size > MAX_WORDS) throw new HttpError(400, `Mehr als ${MAX_WORDS} Wörter für „${folder}“ gehen nicht.`);
  return [...words.values()];
}

/** { rules?: [{folder, words}], order?: [folder], wishes? }. Only the named rules change, no words = rule gone. */
export function changeRules({ rules, order, wishes } = {}) {
  if (rules === undefined && order === undefined && wishes === undefined) throw new HttpError(400, 'Nichts zu ändern: rules, order oder wishes angeben.');
  if (rules !== undefined && !Array.isArray(rules)) throw new HttpError(400, '"rules" muss eine Liste sein, z. B. [{"folder": "Spiele", "words": ["jam", "game"]}].');
  if (order !== undefined && !Array.isArray(order)) throw new HttpError(400, '"order" muss eine Liste von Ordnernamen sein.');
  tx(() => {
    const all = sortRules.read();
    for (const entry of rules || []) {
      if (!entry || typeof entry !== 'object' || typeof entry.folder !== 'string') throw new HttpError(400, 'Jede Regel braucht einen Ordner (folder) und Wörter (words).');
      const known = sortRules.find(all.rules, entry.folder.trim());
      const folder = library.findFolder(entry.folder)?.name || known?.folder || library.folderNameFor(entry.folder);
      const words = cleanWords(entry.words, folder);
      const rule = known || sortRules.find(all.rules, folder);
      if (!words.length) all.rules = all.rules.filter((r) => r !== rule);
      else if (rule) {
        rule.words = words;
        delete rule.off; // said again: the folder may come back
      } else all.rules.push({ folder, words });
    }
    if (all.rules.length > MAX_RULES) throw new HttpError(400, `Mehr als ${MAX_RULES} Regeln gehen nicht.`);
    if (order) {
      const first = order.map((name) => {
        const rule = typeof name === 'string' && sortRules.find(all.rules, name.trim());
        if (!rule) throw new HttpError(404, `Für „${String(name).slice(0, 60)}“ gibt es keine Regel.`);
        return rule;
      });
      all.rules = [...new Set([...first, ...all.rules])];
    }
    if (wishes !== undefined) {
      if (wishes !== null && typeof wishes !== 'string') throw new HttpError(400, '"wishes" muss Text sein.');
      const text = String(wishes ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim();
      if (text.length > MAX_WISHES) throw new HttpError(400, `Die Wünsche sind mit ${text.length} Zeichen zu lang, höchstens ${MAX_WISHES}.`);
      all.wishes = text;
    }
    sortRules.save(all);
  });
  return describeRules();
}

// -------------------------------------------------------------
// Sorting
// -------------------------------------------------------------
const isNew = (app, since) => !!since && app.created_at > since;

function describeRules() {
  const { rules, wishes } = sortRules.read();
  const lastSortedAt = appDb.getSetting(SORTED_AT);
  const apps = appDb.listApps();
  return {
    rules: rules.map((r) => ({ folder: r.folder, words: r.words, ...(r.off && !library.findFolder(r.folder) ? { paused: true } : {}) })),
    wishes,
    lastSortedAt,
    newApps: apps.filter((a) => isNew(a, lastSortedAt)).map((a) => a.subdomain),
    keepInPlace: apps.filter((a) => a.hand_placed).map((a) => a.subdomain)
  };
}

/**
 * Apply the rules to everything loose on the home screen. dryRun changes nothing, not even "last sorted".
 * Undo: library.undo(undoId), like every other sorting.
 */
function sortHome({ dryRun = false } = {}) {
  const since = appDb.getSetting(SORTED_AT);
  const rules = activeRules();
  const describe = (app) => ({
    app: app.subdomain,
    id: app.id,
    title: app.title,
    ...(app.page_title && app.page_title !== app.title ? { pageTitle: app.page_title.slice(0, 80) } : {}),
    ...(isNew(app, since) ? { new: true } : {})
  });
  const moved = [];
  const left = [];
  const keptInPlace = [];
  const loose = appDb.listApps()
    .filter((a) => !library.folderExists(a.folder_id) && !a.dock && a.status !== 'expired')
    .sort((a, b) => a.position - b.position);
  for (const app of loose) {
    const hit = app.hand_placed ? null : passendeRegel(rules, textsOf(app));
    if (app.hand_placed) keptInPlace.push(app.subdomain);
    else if (hit) moved.push({ ...describe(app), folder: hit.folder, word: hit.word });
    else left.push(describe(app));
  }
  const sort = () => (moved.length ? library.organize({ reason: 'Nach deinen Regeln sortiert', dryRun, moves: moved.map((m) => ({ app: m.id, folder: m.folder })) }).undoId : null);
  // A dry run rolls back its own transaction, inside another one it would stay. So never wrap it.
  const undoId = dryRun ? sort() : tx(() => {
    appDb.setSetting(SORTED_AT, new Date().toISOString());
    return sort();
  });
  return { dryRun, moved, left, keptInPlace, undoId, ruleCount: rules.length };
}

export const sorting = { describe: describeRules, change: changeRules, sortHome };

// -------------------------------------------------------------
// Once: apps that were taken out of a folder before hand_placed existed. The undo records still tell.
// -------------------------------------------------------------
function markFromHistory() {
  if (appDb.getSetting('hand_placed_filled')) return;
  tx(() => {
    const out = new Set();
    for (const { data, reason } of db.prepare(`SELECT data, reason FROM layout_snapshots ORDER BY rowid`).all()) {
      let changed = {};
      try { changed = JSON.parse(data).diff?.apps || {}; } catch (_) { continue; }
      for (const [id, [was, now]] of Object.entries(changed)) {
        if (!was || !now || was.folder_id === now.folder_id) continue;
        if (was.folder_id && !now.folder_id && !/^(Rückgängig|Ordner aufgelöst)/.test(reason || '')) out.add(id);
        else out.delete(id);
      }
    }
    for (const id of out) if (appDb.getAppById(id)?.folder_id === null) appDb.updateApp(id, { hand_placed: true });
    appDb.setSetting('hand_placed_filled', '1');
  });
}
try {
  markFromHistory();
} catch (err) {
  console.warn('[Sortieren] Früher selbst hingelegte Apps nicht gefunden:', err.message);
}
