import { appDb, tx } from '../db.js';
import { HttpError } from '../utils/errors.js';
import { library } from './library.js';
import { sortRules } from './sortregeln.js';
import { wallpapers } from './wallpapers.js';

/**
 * The look of the home screen in one place: backgrounds, light or dark, dock, order of apps and folders, and the two
 * tiles "Zuletzt besucht" (recent) and "Läuft bald ab" (expiring). Backgrounds belong to wallpapers.js, places to library.js.
 */
const TILES = 'home_tiles';
const MODES = ['hell', 'dunkel'];

function tiles() {
  let saved = {};
  try { saved = JSON.parse(appDb.getSetting(TILES)) || {}; } catch (_) { /* never saved */ }
  return { recent: saved.recent !== false, expiring: saved.expiring !== false };
}

/** What the start page needs with every load. */
export const homeExtras = () => ({ tiles: tiles(), sortRules: sortRules.read().rules });

/** Same order as on the start page (nachPlatz in zustand.js). */
const visible = () => appDb.listApps().filter((a) => a.status !== 'expired').sort((a, b) => a.position - b.position || (a.created_at < b.created_at ? 1 : -1));
const isLoose = (a) => !a.dock && !library.folderExists(a.folder_id);
const names = (apps) => apps.map((a) => a.subdomain);

export function homeSettings() {
  const { wallpapers: all, current } = wallpapers.list();
  const apps = visible();
  const side = (m) => ({ id: current[m].id, name: current[m].name, dim: current[m].dim });
  return {
    background: { hell: side('hell'), dunkel: side('dunkel') },
    mode: current.mode,
    tiles: tiles(),
    dock: names(apps.filter((a) => a.dock)),
    folders: library.listFolders().map((f) => f.name),
    home: names(apps.filter(isLoose)),
    backgrounds: all.map((w) => ({ id: w.id, name: w.name, modes: w.modes }))
  };
}

/** Same as passendesDim in public/js/wand.js: dim an own picture so far that the names on it can be read. */
function fittingDim(w, mode) {
  if (w.kind !== 'own') return 0;
  if (w.dims?.[mode] != null) return w.dims[mode];
  const light = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  if (mode === 'hell' && (light(w.low ?? 0.2) + 0.05) / 0.062 >= 3) return 0;
  return Math.min(70, Math.max(0, Math.ceil((1 - 0.58 / Math.max(0.01, w.high ?? 0.9)) * 100)));
}

function backgroundFor(mode, wish) {
  const { id, dim } = wish && typeof wish === 'object' ? wish : { id: wish };
  const all = wallpapers.list().wallpapers;
  const text = String(id ?? '').trim().toLocaleLowerCase('de');
  const found = all.find((w) => w.id === text) || all.find((w) => w.name.toLocaleLowerCase('de') === text && w.modes.includes(mode)) || all.find((w) => w.name.toLocaleLowerCase('de') === text);
  if (!found) throw new HttpError(404, `Den Hintergrund „${String(id).slice(0, 60)}“ gibt es nicht. Zur Wahl stehen: ${all.filter((w) => w.modes.includes(mode)).map((w) => w.name).join(', ')}.`);
  return { id: found.id, dim: dim ?? fittingDim(found, mode) };
}

function appList(value, field) {
  if (!Array.isArray(value)) throw new HttpError(400, `"${field}" muss eine Liste sein.`);
  const missing = [];
  const apps = new Map();
  for (const ref of value) {
    const app = appDb.getAppByIdOrSubdomain(ref);
    if (app) apps.set(app.id, app);
    else missing.push(String(ref).slice(0, 60));
  }
  if (missing.length) throw new HttpError(404, `Nichts geändert. Diese Apps gibt es nicht: ${missing.join(', ')}.`);
  return [...apps.values()];
}

/** Moves that give the apps this order, using the places they already have. A place also counts inside a folder. */
function inOrder(apps) {
  const places = apps.map((a) => a.position).sort((a, b) => a - b);
  for (let i = 1; i < places.length; i++) if (places[i] <= places[i - 1]) places[i] = places[i - 1] + 0.001;
  return apps.map((a, i) => ({ app: a.id, position: places[i] }));
}

/** { background?: {hell?, dunkel?}, mode?, tiles?: {recent?, expiring?}, dock?, home?, folders? }: all or nothing. */
export function changeHome(body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Erwartet wird ein Objekt.');
  const known = ['background', 'mode', 'tiles', 'dock', 'home', 'folders'];
  if (!known.some((k) => body[k] !== undefined)) throw new HttpError(400, 'Nichts zu ändern: Hintergrund, Hell/Dunkel, Kacheln, Dock oder eine Reihenfolge angeben.');

  return tx(() => {
    const before = homeSettings();
    const previous = {};

    // Backgrounds and mode. Naming the picture again makes every open device follow the mode, see wallpapers.choose
    const { background: pictures, mode } = body;
    if (pictures !== undefined || mode !== undefined) {
      if (mode !== undefined && !MODES.includes(mode)) throw new HttpError(400, 'mode ist hell oder dunkel.');
      if (pictures !== undefined && (!pictures || typeof pictures !== 'object')) throw new HttpError(400, 'background braucht hell oder dunkel.');
      const choice = {};
      for (const m of MODES) if (pictures?.[m] !== undefined) choice[m] = backgroundFor(m, pictures[m]);
      if (mode) {
        choice.mode = mode;
        choice[mode] ??= { id: before.background[mode].id, dim: before.background[mode].dim };
      }
      wallpapers.choose(choice);
      if (pictures !== undefined) previous.background = before.background;
      if (mode) previous.mode = before.mode;
    }

    if (body.tiles !== undefined) {
      const wish = body.tiles;
      if (!wish || typeof wish !== 'object') throw new HttpError(400, 'tiles braucht recent oder expiring.');
      for (const k of ['recent', 'expiring']) if (wish[k] !== undefined && typeof wish[k] !== 'boolean') throw new HttpError(400, `${k} ist true oder false.`);
      appDb.setSetting(TILES, JSON.stringify({ ...tiles(), ...Object.fromEntries(['recent', 'expiring'].filter((k) => wish[k] !== undefined).map((k) => [k, wish[k]])) }));
      previous.tiles = before.tiles;
    }

    // Places: everything in one sorting step, so one undo takes it back
    let apps = visible();
    const moves = [];
    if (body.dock !== undefined) {
      const dock = appList(body.dock, 'dock');
      const expired = dock.find((a) => a.status === 'expired');
      if (expired) throw new HttpError(409, `„${expired.subdomain}“ ist abgelaufen und kann nicht ins Dock.`);
      const wanted = new Set(dock.map((a) => a.id));
      moves.push(...inOrder(dock).map((m) => ({ ...m, dock: true })), ...appDb.listApps().filter((a) => a.dock && !wanted.has(a.id)).map((a) => ({ app: a.id, dock: false })));
      apps = apps.map((a) => ({ ...a, dock: wanted.has(a.id) ? 1 : 0 }));
    }
    if (body.home !== undefined) {
      const loose = apps.filter(isLoose);
      const first = appList(body.home, 'home').map((a) => {
        const app = loose.find((x) => x.id === a.id);
        if (!app) throw new HttpError(409, `„${a.subdomain}“ liegt nicht lose auf der Startseite, sondern in einem Ordner, im Dock oder ist abgelaufen. Verschieben geht mit organize_apps.`);
        return app;
      });
      moves.push(...inOrder([...first, ...loose.filter((a) => !first.includes(a))]));
    }
    const folders = [];
    if (body.folders !== undefined) {
      if (!Array.isArray(body.folders)) throw new HttpError(400, '"folders" muss eine Liste von Ordnernamen sein.');
      const first = body.folders.map((name) => {
        const folder = library.findFolder(name);
        if (!folder) throw new HttpError(404, `Den Ordner „${String(name).slice(0, 60)}“ gibt es nicht.`);
        return folder.name;
      });
      folders.push(...[...new Set([...first, ...before.folders])].map((name, position) => ({ name, position })));
    }
    const sorted = moves.length || folders.length ? library.organize({ moves, folders, reason: 'Startseite angepasst' }) : { undoId: null };
    if (moves.length) Object.assign(previous, { ...(body.dock !== undefined && { dock: before.dock }), ...(body.home !== undefined && { home: before.home }) });
    if (folders.length) previous.folders = before.folders;

    const { backgrounds, ...now } = homeSettings();
    return { settings: now, previous, undoId: sorted.undoId };
  });
}
