// Ansehen: Bildschirmfotos und Fehler einer App.
import express from 'express';
import { appDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { previews } from '../services/previews.js';
import { staticService } from '../services/static.js';

const router = express.Router();

// Eine laufende App jetzt ansehen. Body: {path, device, wait_ms, full_page, steps}. Zählt nicht als Besuch.
router.post(['/apps/:id/look', '/sites/:id/look'], requireAuth, async (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.id);
  if (!app) return res.status(404).json({ ok: false, success: false, error: 'App/Site nicht gefunden' });
  if (app.status !== 'running') return res.status(409).json({ ok: false, success: false, error: app.status === 'error' ? 'Die App startet nicht. Mit get_logs den Fehler ansehen.' : app.status === 'building' ? 'Die App wird noch gebaut. Versuch es gleich noch einmal.' : 'Die App ist offline. Mit restart_app (oder bei abgelaufenen mit update_app und neuer ttl) wieder starten.' });
  try {
    const ansichten = await previews.look(app, req.body || {});
    // Webseiten antworten auf jeden unbekannten Pfad mit der Startseite, am Status sieht man das nicht
    const { pathname } = new URL(String(req.body?.path || '/'), 'http://app/');
    const hinweis = app.type === 'static' && !app.spa && !staticService.hasPage(app.id, pathname) ? `Unter „${pathname.slice(0, 200)}“ liegt keine Datei, SnapHost zeigt dafür die Startseite. list_files nennt die richtigen Pfade.` : undefined;
    res.set('Cache-Control', 'no-store').json({ ok: true, success: true, subdomain: app.subdomain, hinweis, ansichten });
  } catch (err) {
    if (!err.status) console.error('[Blick]', err);
    res.status(err.status || 500).json({ ok: false, success: false, error: err.status ? err.message : 'Die Aufnahme ist an einem unerwarteten Fehler gescheitert.' });
  }
});

export default router;
