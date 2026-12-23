import express from 'express';
import multer from 'multer';
import { requireAuth } from '../middleware/auth.js';
import { wallpapers, MAX_BYTES } from '../services/wallpapers.js';
import { HttpError } from '../utils/errors.js';

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 3, fields: 8, fieldSize: 2000, parts: 12 }
}).fields([{ name: 'bild', maxCount: 1 }, { name: 'hoch', maxCount: 1 }, { name: 'kachel', maxCount: 1 }]);

const route = (fn) => (req, res) => {
  try {
    fn(req, res);
  } catch (err) {
    if (!(err instanceof HttpError)) console.error('[Wallpapers]', err);
    res.status(err.status || 500).json({ ok: false, success: false, error: err instanceof HttpError ? err.message : 'Das Bild ließ sich nicht speichern.' });
  }
};

router.get('/wallpapers', requireAuth, route((req, res) => {
  res.set('Cache-Control', 'private, no-cache').json({ ok: true, ...wallpapers.list() });
}));

router.patch('/wallpapers', requireAuth, route((req, res) => {
  res.json({ ok: true, current: wallpapers.choose(req.body) });
}));

router.post('/wallpapers', requireAuth, (req, res, next) => {
  upload(req, res, (err) => {
    if (!err) return next();
    const big = err.code === 'LIMIT_FILE_SIZE';
    res.status(big ? 413 : 400).json({ ok: false, success: false, error: big ? 'Das Bild ist zu groß (höchstens 25 MB).' : 'Das Bild kam nicht richtig an.' });
  });
}, route((req, res) => {
  const files = Object.fromEntries(Object.entries(req.files || {}).map(([part, [f]]) => [part, f.buffer]));
  res.status(201).json({ ok: true, wallpaper: wallpapers.add(files, req.body) });
}));

router.delete('/wallpapers/:id', requireAuth, route((req, res) => {
  res.json({ ok: true, current: wallpapers.remove(req.params.id) });
}));

// Own pictures only behind the login. Ids are random and never reused, so the answer can be kept forever.
router.get('/wallpapers/:id/:part', requireAuth, (req, res) => {
  const found = wallpapers.file(req.params.id, req.params.part);
  if (!found) return res.status(404).set('Cache-Control', 'no-store').json({ ok: false, success: false, error: 'Kein Bild vorhanden' });
  res.sendFile(found.file, {
    cacheControl: false, dotfiles: 'allow',
    headers: {
      'Content-Type': found.type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'private, max-age=31536000, immutable'
    }
  }, (err) => { if (err && !res.headersSent) res.status(404).end(); });
});

export default router;
