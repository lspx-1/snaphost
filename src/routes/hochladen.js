// Hochladen in Stücken (services/stuecke.js) und die einstellbare Größe.
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { config } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import { beginne, haengeAn, nimm, stand, verwirf } from '../services/stuecke.js';
import { setzeUploadGrenze, uploadGrenze } from '../services/uploadgrenze.js';
import { HttpError } from '../utils/errors.js';

const tempDir = path.join(config.dataDir, 'temp');
fs.mkdirSync(tempDir, { recursive: true });

const antworteFehler = (req, res, err) => {
  if (res.headersSent || res.destroyed) return;
  if (!(err instanceof HttpError)) console.error(`[Hochladen] ${req.method} ${req.path}:`, err.message);
  res.status(err.status || 500).json({ ok: false, success: false, error: err instanceof HttpError ? err.message : 'Das Hochladen hat nicht geklappt.' });
};
const route = (fn) => async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, ...await fn(req) });
  } catch (err) { antworteFehler(req, res, err); }
};

/** Datei eines Deploys: im Formular (`file`) oder vorab in Stücken geschickt (`upload`). Danach steht sie in req.file. */
export function empfange(req, res, next) {
  multer({ dest: tempDir, limits: { fileSize: uploadGrenze() } }).single('file')(req, res, (err) => {
    if (err) return next(err);
    if (req.file || typeof req.body?.upload !== 'string') return next();
    try { req.file = nimm(req.body.upload); } catch (e) { return antworteFehler(req, res, e); }
    next();
  });
}

const router = express.Router();
router.post('/uploads', requireAuth, route((req) => beginne(req.body || {})));
router.get('/uploads/:id', requireAuth, route((req) => stand(req.params.id)));
router.put('/uploads/:id', requireAuth, route((req) => haengeAn(req.params.id, Number(req.query.offset), req)));
router.delete('/uploads/:id', requireAuth, route((req) => { verwirf(req.params.id); return {}; }));
router.patch('/server/limits', requireAuth, route((req) => ({ upload: { maxBytes: setzeUploadGrenze(req.body?.uploadMb) } })));
export default router;
