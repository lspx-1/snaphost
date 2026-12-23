import express from 'express';
import { appDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { previews } from '../services/previews.js';

const router = express.Router();

function sende(req, res, name) {
  const datei = previews.file(req.params.id, name);
  if (!datei) return res.status(404).set('Cache-Control', 'no-store').json({ ok: false, success: false, error: 'Kein Bild vorhanden' });
  // Die Adresse trägt eine Versionsmarke und ändert sich mit jedem neuen Bild
  res.sendFile(datei, { cacheControl: false, dotfiles: 'allow', headers: { 'Content-Type': 'image/webp', 'Cache-Control': req.query.v ? 'private, max-age=31536000, immutable' : 'private, no-cache' } }, (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
}

router.get('/apps/:id/preview/:size', requireAuth, (req, res) => sende(req, res, req.params.size));
router.get('/apps/:id/icon', requireAuth, (req, res) => sende(req, res, 'icon'));

// Neu aufnehmen. Läuft im Hintergrund, das Ergebnis steht danach im App-Objekt (preview.pending wird false).
router.post('/apps/:id/preview', requireAuth, (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.id);
  if (!app || app.deleted_at) return res.status(404).json({ ok: false, success: false, error: 'App nicht gefunden' });
  if (app.status !== 'running') return res.status(409).json({ ok: false, success: false, error: 'Nur laufende Projekte können aufgenommen werden.' });
  if (!previews.enqueue(app.id)) return res.status(503).json({ ok: false, success: false, error: 'Auf diesem Server gibt es keinen Browser für Vorschaubilder.' });
  res.status(202).json({ ok: true, success: true, message: 'Vorschau wird neu aufgenommen.', ...previews.describe(app) });
});

export default router;
