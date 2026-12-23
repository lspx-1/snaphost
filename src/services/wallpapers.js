import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from '../config.js';
import { appDb, tx } from '../db.js';
import { HttpError } from '../utils/errors.js';
import { imageInfo } from '../utils/image.js';

/**
 * Backgrounds of the dashboard. Light and dark mode have one each. The choice and the list of own pictures live in
 * the settings table, own picture files in dataDir/waende. Built-in pictures come from public/bilder/waende, their
 * list (waende.json) is written by the converter script: only what is in there is offered.
 */
const builtinDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/bilder/waende');
const ownDir = config.wallpapersDir;

export const MAX_OWN = 20;
export const MAX_BYTES = 25 * 1024 * 1024;
const MAX_SIDE = 12000;
const PARTS = ['bild', 'hoch', 'kachel'];

const OLED = {
  serverstadt: 'Serverstadt', startspur: 'Startspur', nachthuegel: 'Nachthügel', erdrand: 'Erdrand', ringe: 'Ringe',
  polarlicht: 'Polarlicht', punktwellen: 'Punktwellen', seide: 'Seide', tiefsee: 'Tiefsee'
};
const SNOW = [
  { id: 'schnee-hell', name: 'Schnee hell', kind: 'snow', modes: ['hell'], wide: '/bilder/wand-hell.webp?v=1' },
  { id: 'schnee-dunkel', name: 'Schnee dunkel', kind: 'snow', modes: ['dunkel'], wide: '/bilder/wand-dunkel.webp?v=1' }
].map((w) => ({ ...w, tall: w.wide, thumb: w.wide }));
const BLACK = { id: 'schwarz', name: 'Schwarz', kind: 'oled', modes: ['dunkel'], wide: null, tall: null, thumb: null };

const MODES = ['hell', 'dunkel'];
const DEFAULTS = { hell: { id: 'schnee-hell', dim: 0 }, dunkel: { id: 'schnee-dunkel', dim: 0 }, mode: null, rev: 0 };

const readJson = (key, fallback) => {
  try { return JSON.parse(appDb.getSetting(key)) || fallback; } catch (_) { return fallback; }
};
const readOwn = () => readJson('wallpapers_own', []);
const readChoice = () => ({ ...DEFAULTS, ...readJson('wallpaper_choice', {}) });
const saveOwn = (list) => appDb.setSetting('wallpapers_own', JSON.stringify(list));
const saveChoice = (choice) => appDb.setSetting('wallpaper_choice', JSON.stringify(choice));

let cache = { stamp: 0, list: [] };
/** Built-in OLED pictures that really exist on disk. */
function builtins() {
  const file = path.join(builtinDir, 'waende.json');
  try {
    const stamp = fs.statSync(file).mtimeMs;
    if (stamp !== cache.stamp) {
      const found = JSON.parse(fs.readFileSync(file, 'utf8'));
      const url = (p) => p && /^[a-z0-9-]+\.(avif|webp)$/.test(p.datei) && fs.existsSync(path.join(builtinDir, p.datei)) ? `/bilder/waende/${p.datei}?v=${encodeURIComponent(p.v)}` : null;
      cache = {
        stamp,
        list: Object.entries(OLED).map(([id, name]) => {
          const p = found[id] || {};
          const wide = url(p.quer);
          return { id, name, kind: 'oled', modes: ['dunkel'], wide, tall: url(p.hoch) || wide, thumb: url(p.kachel) || wide };
        }).filter((w) => w.wide)
      };
    }
    return cache.list;
  } catch (_) {
    return [];
  }
}

function presentOwn(w) {
  const url = (part) => w.files[part] ? `/api/wallpapers/${w.id}/${part}?v=1` : null;
  return {
    id: w.id, name: w.name, kind: 'own', modes: MODES, wide: url('bild'), tall: url('hoch') || url('bild'), thumb: url('kachel') || url('bild'),
    low: w.low, high: w.high, color: w.color, dims: w.dims || {}, sizeBytes: w.sizeBytes, createdAt: w.createdAt
  };
}

const all = () => [...builtins(), BLACK, ...SNOW, ...readOwn().map(presentOwn)];

/** Choice with everything the page needs to show it. A picture that no longer exists falls back to snow. */
function current(list = all()) {
  const choice = readChoice();
  const resolve = (mode) => {
    const w = list.find((x) => x.id === choice[mode].id && x.modes.includes(mode));
    return w ? { ...w, dim: choice[mode].dim } : { ...list.find((x) => x.id === DEFAULTS[mode].id), dim: 0 };
  };
  return { hell: resolve('hell'), dunkel: resolve('dunkel'), mode: choice.mode, rev: choice.rev };
}

const share = (v, name) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new HttpError(400, `${name} muss zwischen 0 und 1 liegen.`);
  return Math.round(n * 1000) / 1000;
};
const removeFiles = (w) => {
  for (const f of Object.values(w.files)) fs.rmSync(path.join(ownDir, path.basename(f.name)), { force: true });
};

export const wallpapers = {
  current,

  list() {
    const list = all();
    return { wallpapers: list, current: current(list), limits: { own: MAX_OWN, bytes: MAX_BYTES } };
  },

  /** { hell?: {id, dim?}, dunkel?: {id, dim?}, mode? }. mode tells other devices which side to show, once. */
  choose(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Erwartet wird { hell, dunkel }.');
    return tx(() => {
      const choice = readChoice();
      const list = all();
      const own = readOwn();
      for (const mode of MODES) {
        const wish = body[mode];
        if (wish === undefined) continue;
        const w = wish && list.find((x) => x.id === wish.id);
        if (!w) throw new HttpError(404, 'Diesen Hintergrund gibt es nicht.');
        if (!w.modes.includes(mode)) throw new HttpError(400, `„${w.name}“ passt nur zu ${mode === 'hell' ? 'dunkel' : 'hell'}.`);
        const dim = wish.dim ?? 0;
        if (!Number.isInteger(dim) || dim < 0 || dim > 80) throw new HttpError(400, 'Abdunkeln geht von 0 bis 80.');
        choice[mode] = { id: w.id, dim: w.kind === 'own' ? dim : 0 };
        const mine = own.find((x) => x.id === w.id);
        if (mine) mine.dims = { ...mine.dims, [mode]: dim };
      }
      if (body.mode !== undefined) {
        if (!MODES.includes(body.mode)) throw new HttpError(400, 'mode ist hell oder dunkel.');
        if (body.mode !== choice.mode || MODES.some((m) => body[m])) choice.rev += 1;
        choice.mode = body.mode;
      }
      saveChoice(choice);
      saveOwn(own);
      return current();
    });
  },

  /** files: { bild: Buffer, hoch?: Buffer, kachel?: Buffer }. The type is decided by the content, never by name or header. */
  add(files, { name, low, high, color } = {}) {
    if (!files.bild) throw new HttpError(400, 'Es fehlt ein Bild (Feld „bild“).');
    if (readOwn().length >= MAX_OWN) throw new HttpError(409, `Mehr als ${MAX_OWN} eigene Bilder gehen nicht. Lösch zuerst eins.`);
    const id = 'w_' + crypto.randomBytes(8).toString('hex');
    const entry = {
      id, name: String(name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60) || 'Eigenes Bild', files: {},
      low: share(low, 'low'), high: share(high, 'high'), color: /^#[0-9a-f]{6}$/i.test(color || '') ? color.toLowerCase() : null,
      dims: {}, sizeBytes: 0, createdAt: new Date().toISOString()
    };
    for (const part of PARTS) {
      if (!files[part]) continue;
      const info = imageInfo(files[part]);
      if (!info) throw new HttpError(415, 'Das ist kein Bild, das hier geht. Erlaubt sind PNG, JPEG, WebP und AVIF.');
      if (info.width < 1 || info.height < 1 || info.width > MAX_SIDE || info.height > MAX_SIDE) throw new HttpError(400, `Das Bild darf höchstens ${MAX_SIDE} Pixel breit und hoch sein.`);
      entry.files[part] = { name: `${id}-${part}.${info.ext}`, type: info.type };
      entry.sizeBytes += files[part].length;
    }
    if (entry.sizeBytes > MAX_BYTES) throw new HttpError(413, 'Das Bild ist zu groß (höchstens 25 MB).');
    fs.mkdirSync(ownDir, { recursive: true });
    try {
      for (const [part, f] of Object.entries(entry.files)) fs.writeFileSync(path.join(ownDir, f.name), files[part], { flag: 'wx' });
      saveOwn([...readOwn(), entry]);
    } catch (err) {
      removeFiles(entry);
      throw err;
    }
    return presentOwn(entry);
  },

  remove(id) {
    const own = readOwn();
    const w = own.find((x) => x.id === id);
    if (!w) throw new HttpError(404, 'Dieses Bild gibt es nicht.');
    tx(() => {
      saveOwn(own.filter((x) => x !== w));
      const choice = readChoice();
      for (const mode of MODES) if (choice[mode].id === id) choice[mode] = DEFAULTS[mode];
      saveChoice(choice);
    });
    removeFiles(w);
    return current();
  },

  /** Path and type of one own picture. Only names from the stored list are ever opened. */
  file(id, part) {
    const w = readOwn().find((x) => x.id === id);
    const f = w && PARTS.includes(part) ? w.files[part] : null;
    const file = f && path.join(ownDir, path.basename(f.name));
    return file && fs.existsSync(file) ? { file, type: f.type } : null;
  }
};
