// Startseite: dauerhafte Sortierregeln, Aussehen, mehrere Apps auf einmal.
import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import { sorting } from '../services/sortieren.js';
import { changeHome, homeSettings } from '../services/startseite.js';
import { updateMany } from '../services/mehrere.js';
import { HttpError } from '../utils/errors.js';

const router = express.Router();

const route = (fn) => async (req, res) => {
  try {
    res.set('Cache-Control', 'private, no-store').json({ ok: true, ...(await fn(req)) });
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(`[API] ${req.method} ${req.path}:`, err);
    res.status(err.status || 500).json({ ok: false, success: false, error: err.message });
  }
};
const isTrue = (v) => v === true || v === 1 || v === 'true' || v === '1';

router.get('/sort-rules', requireAuth, route(() => sorting.describe()));
// Nur die genannten Regeln ändern sich. Leere words löschen eine Regel.
router.patch('/sort-rules', requireAuth, route((req) => sorting.change(req.body || {})));
// Regeln auf lose Apps der Startseite anwenden. dry_run zeigt es nur.
router.post('/sort-home', requireAuth, route((req) => sorting.sortHome({ dryRun: isTrue(req.body?.dry_run) })));

router.get('/home-settings', requireAuth, route(() => homeSettings()));
router.patch('/home-settings', requireAuth, route((req) => changeHome(req.body || {})));

// Eine Einstellung für mehrere Apps: { apps, ttl?, folder?, password?, shorten? }
router.patch('/apps', requireAuth, route((req) => updateMany({ ...req.body, shorten: isTrue(req.body?.shorten) }, { byHand: req.authType === 'session' })));

export default router;
