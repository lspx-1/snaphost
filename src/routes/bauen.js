// Bauen: Dateien ansehen und ändern, Testkopien, Umgebungsvariablen, Versionen vergleichen.
import express from 'express';
import { appDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { appOr404, cleanPath, dateien, storedVersions } from '../services/dateien.js';
import { copyApp, diffVersions } from '../services/kopie.js';
import { environment } from '../services/umgebung.js';
import { HttpError } from '../utils/errors.js';
import { orStillBuilding } from '../utils/warten.js';

const router = express.Router();

const route = (fn) => async (req, res) => {
  try {
    await fn(req, res, appOr404(req.params.identifier));
  } catch (err) {
    if (res.headersSent) return res.end();
    if (!(err instanceof HttpError)) console.error(`[API] ${req.method} ${req.path}:`, err.message);
    res.status(err.status || 500).json({ ok: false, success: false, error: err.message });
  }
};

/** expected_version from a body: a whole number or nothing. */
function expected(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (!['string', 'number'].includes(typeof value) || !(Number.isInteger(Number(value)) && Number(value) > 0)) throw new HttpError(400, '"expected_version" ist die Nummer einer Version, z. B. 3.');
  return Number(value);
}

router.get('/apps/:identifier/files', requireAuth, route(async (req, res, app) => {
  res.json({ ok: true, app: app.subdomain, ...await dateien.list(app, { version: req.query.version, folder: req.query.folder }) });
}));

router.get('/apps/:identifier/files/content', requireAuth, route(async (req, res, app) => {
  const { version, path: file, from, to } = req.query;
  res.json({ ok: true, app: app.subdomain, ...await dateien.read(app, { version, file, from, to }) });
}));

router.get('/apps/:identifier/files/search', requireAuth, route(async (req, res, app) => {
  const { version, text, folder, exact } = req.query;
  res.json({ ok: true, app: app.subdomain, ...await dateien.search(app, { version, text, folder, exactCase: ['1', 'true'].includes(exact) }) });
}));

router.post('/apps/:identifier/files/edit', requireAuth, route(async (req, res, app) => {
  const { edits, expected_version: version, dry_run: dryRun, type } = req.body || {};
  const work = dateien.edit(app, { edits, expectedVersion: expected(version), dryRun: dryRun === true, type });
  const result = await orStillBuilding(work, app.subdomain);
  if (!result.dryRun && !result.building) {
    const again = ['stopped', 'expired'].includes(app.status) ? ' Die App war offline und ist jetzt wieder online.' : '';
    result.message = `'${result.subdomain}' hat jetzt Version ${result.version}.${again} Zurück geht es mit rollback_app.${result.hint ? ` ${result.hint}` : ''}`;
  }
  res.json({ ok: true, app: app.subdomain, ...result });
}));

router.get('/apps/:identifier/versions/diff', requireAuth, route(async (req, res, app) => {
  const { from, to, path: file, with: other } = req.query;
  res.json({ ok: true, app: app.subdomain, stored: storedVersions(app), ...await diffVersions(app, { from, to, file: file ? cleanPath(file) : undefined, other: other ? appOr404(other) : undefined }) });
}));

router.post('/apps/:identifier/copy', requireAuth, route(async (req, res, app) => {
  const b = req.body || {};
  for (const k of ['slug', 'title', 'ttl', 'folder', 'password']) if (b[k] !== undefined && b[k] !== null && typeof b[k] !== 'string') throw new HttpError(400, `"${k}" muss Text sein.`);
  const work = copyApp(app, { slug: b.slug, title: b.title, ttl: b.ttl, folder: b.folder, password: b.password, withData: b.with_data === true, expectedVersion: expected(b.expected_version) });
  const result = await orStillBuilding(work, app.subdomain);
  if (!result.building) {
    result.message = result.action === 'updated'
      ? `Der Stand von '${app.subdomain}' ist jetzt Version ${result.version} von '${result.subdomain}'. Daten und Einstellungen dort sind geblieben, zurück geht es mit rollback_app.`
      : `Testkopie von '${app.subdomain}'. Fertig ausprobiert? deploy mit from_app: "${result.subdomain}" und slug: "${app.subdomain}" bringt sie in die echte App.`;
  }
  res.status(result.action === 'created' ? 201 : 200).json({ ok: true, ...result });
}));

router.get('/apps/:identifier/env', requireAuth, route(async (req, res, app) => {
  res.json({ ok: true, app: app.subdomain, type: app.type, names: environment.names(app) });
}));

router.patch('/apps/:identifier/env', requireAuth, route(async (req, res, app) => {
  const result = await orStillBuilding(environment.change(app, { set: req.body?.set, remove: req.body?.remove }), app.subdomain);
  res.json({ ok: true, app: app.subdomain, status: appDb.getAppById(app.id)?.status, ...result });
}));

export default router;
