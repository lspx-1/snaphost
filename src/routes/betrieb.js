// Betrieb: Besucherzahlen, Zustand, Datensicherungen.
import express from 'express';
import { appDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { besuche } from '../services/besuche.js';
import { holeZurueck } from '../services/datentausch.js';
import { gesundheit } from '../services/gesundheit.js';
import { AUTO_JE_APP, EIGENE_JE_APP, liste, loesche, sichere, zeig } from '../services/sicherung.js';
import { serverStatus } from '../services/serverstatus.js';
import { sizes } from '../services/storage.js';
import { HttpError } from '../utils/errors.js';
import { withAppLock } from '../utils/lock.js';
import { orStillWorking, wantsEarly } from '../utils/warten.js';

const router = express.Router();

const route = (fn) => async (req, res) => {
  try {
    let app = null;
    if (req.params.id !== undefined) {
      app = appDb.getAppByIdOrSubdomain(req.params.id);
      if (!app) throw new HttpError(404, `App '${String(req.params.id).slice(0, 80)}' nicht gefunden. list_apps zeigt alle.`);
    }
    res.set('Cache-Control', 'no-store');
    await fn(req, res, app);
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(`[Betrieb] ${req.method} ${req.path}:`, err);
    res.status(err.status || 500).json({ ok: false, success: false, error: err instanceof HttpError ? err.message : 'Das hat auf dem Server nicht geklappt. Der Grund steht im Protokoll von SnapHost.' });
  }
};

const tage = (wert) => {
  if (wert === undefined || wert === '') return 30;
  const n = Number(wert);
  if (!Number.isInteger(n) || n < 1 || n > 366) throw new HttpError(400, '"days" muss eine Zahl von 1 bis 366 sein.');
  return n;
};

// ---------------------------------------------------------------- Besucherzahlen
router.get('/stats', requireAuth, route(async (req, res) => {
  res.json({ ok: true, since: besuche.seit(), ...besuche.alle(tage(req.query.days)) });
}));

router.get('/apps/:id/stats', requireAuth, route(async (req, res, app) => {
  res.json({ ok: true, app: app.subdomain, since: besuche.seit(), ...besuche.app(app.id, tage(req.query.days)) });
}));

// ---------------------------------------------------------------- Zustand
router.get('/server/status', requireAuth, route(async (req, res) => {
  res.json({ ok: true, ...await serverStatus() });
}));

router.get('/apps/:id/health', requireAuth, route(async (req, res, app) => {
  res.json({ ok: true, app: app.subdomain, status: app.status, problem: gesundheit.problem(app), checkedAt: gesundheit.zuletztGeprueft() });
}));

// ---------------------------------------------------------------- Datensicherungen
/** Sichern und Zurückholen dauern bei vielen Daten vielleicht länger, als die Verbindung hält. */
const frueher = (req, arbeit, message) => (wantsEarly(req) ? orStillWorking(arbeit, () => ({ working: true, message })) : arbeit);

router.get('/apps/:id/backups', requireAuth, route(async (req, res, app) => {
  res.json({ ok: true, app: app.subdomain, backups: await liste(app.id), keep: { auto: AUTO_JE_APP, manual: EIGENE_JE_APP } });
}));

router.post('/apps/:id/backups', requireAuth, route(async (req, res, app) => {
  const roh = req.body?.note;
  if (roh !== undefined && roh !== null && typeof roh !== 'string') throw new HttpError(400, '"note" muss Text sein.');
  const note = String(roh || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 120);
  const s = await frueher(req, withAppLock(app.id, async () => {
    const jetzt = appDb.getAppById(app.id);
    if (!jetzt || jetzt.deleted_at) throw new HttpError(404, 'Diese App gibt es nicht mehr.');
    const da = await sichere(jetzt, { kind: 'manual', reason: 'Von Hand', note });
    if (!da) throw new HttpError(409, `'${app.subdomain}' hat nichts gespeichert, es gibt nichts zu sichern.`);
    sizes.refresh(app.id);
    return da;
  }), `Die Daten von '${app.subdomain}' werden noch gesichert. Sieh in etwa einer Minute mit list_backups nach, ob die Sicherung da ist. Schick denselben Auftrag nicht noch einmal.`);
  if (s.working) return res.json({ ok: true, ...s });
  const weg = s.weggefallen.filter((x) => x.kind === 'manual').length;
  res.status(201).json({
    ok: true, backup: zeig(s),
    message: `Daten von '${app.subdomain}' gesichert.${weg ? ` Die älteste eigene Sicherung ist dafür weggefallen, es bleiben die letzten ${EIGENE_JE_APP}.` : ''}`
  });
}));

router.post('/apps/:id/backups/:backup/restore', requireAuth, route(async (req, res, app) => {
  const r = await frueher(req, holeZurueck(app.id, req.params.backup), `Die Daten von '${app.subdomain}' werden noch zurückgeholt. Hat es geklappt, steht in list_backups danach oben eine neue Sicherung mit dem Grund „Vor dem Zurückholen“. Sieh in etwa einer Minute nach. Schick denselben Auftrag nicht noch einmal.`);
  if (r.working) return res.json({ ok: true, ...r });
  const { sicherung, vorher, laeuft } = r;
  const online = app.type === 'docker' && app.status === 'running' && app.container_id;
  res.json({
    ok: true, restored: zeig(sicherung), previous: vorher ? zeig(vorher) : null, running: laeuft,
    message: [
      `Die Daten von '${app.subdomain}' sind wieder auf dem Stand der Sicherung.`,
      vorher && `Der Stand davor liegt als ${vorher.id} bereit.`,
      online && !laeuft && 'Die App lief schon vorher nicht und startet auch jetzt nicht, get_logs zeigt warum.',
      sicherung.version !== (app.version || 1) && `Die Sicherung ist aus Version ${sicherung.version}, online ist Version ${app.version || 1}. Passt etwas nicht zusammen, hilft rollback_app.`
    ].filter(Boolean).join(' ')
  });
}));

router.delete('/apps/:id/backups/:backup', requireAuth, route(async (req, res, app) => {
  await loesche(app, req.params.backup);
  sizes.refresh(app.id);
  res.json({ ok: true, message: 'Sicherung gelöscht.' });
}));

export default router;
