import { appDb } from '../db.js';

/**
 * Store of the sorting rules (settings table): { rules: [{ folder, words, off? }], wishes }.
 * The first matching rule wins, one rule per folder. Rules name their folder, so library.js reports what happens
 * to folders: a renamed folder takes its rule along, a folder the user deletes puts its rule to rest (off).
 * What the rules do is in sortieren.js.
 */
const KEY = 'sort_rules';
const key = (name) => name.toLocaleLowerCase('de');

export const sortRules = {
  read() {
    let saved = null;
    try { saved = JSON.parse(appDb.getSetting(KEY)); } catch (_) { /* never saved */ }
    return { rules: Array.isArray(saved?.rules) ? saved.rules : [], wishes: typeof saved?.wishes === 'string' ? saved.wishes : '' };
  },

  save({ rules, wishes }) {
    appDb.setSetting(KEY, JSON.stringify({ rules, wishes }));
  },

  find: (rules, folder) => rules.find((r) => key(r.folder) === key(folder)),

  folderRenamed(from, to) {
    const all = this.read();
    const rule = this.find(all.rules, from);
    if (!rule || from === to) return;
    const other = this.find(all.rules, to);
    rule.folder = to;
    delete rule.off;
    if (other && other !== rule) {
      rule.words = [...new Set([...rule.words, ...other.words])];
      all.rules = all.rules.filter((r) => r !== other);
    }
    this.save(all);
  },

  /** A deleted folder must not come back with the next upload, a folder that exists again has its rule again. */
  folderGone(name, gone) {
    const all = this.read();
    const rule = this.find(all.rules, name);
    if (!rule || !!rule.off === gone) return;
    if (gone) rule.off = true;
    else delete rule.off;
    this.save(all);
  }
};
