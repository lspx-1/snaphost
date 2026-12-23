import crypto from 'crypto';
import express from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { config } from '../config.js';
import { appDb, tx } from '../db.js';
import { deployerService } from '../services/deployer.js';
import { dockerService } from '../services/docker.js';
import { library, iconNames } from '../services/library.js';
import { trash } from '../services/trash.js';
import { wallpapers } from '../services/wallpapers.js';
import { homeExtras } from '../services/startseite.js';
import { findCleanupCandidates } from '../services/cleanup.js';
import { hasContent } from '../services/storage.js';
import { leere } from '../services/datentausch.js';
import { liveStatuses, presentApp, presentTrashed, PASSWORD_MASK } from '../services/view.js';
import { HttpError } from '../utils/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { sanitizeSubdomain } from '../utils/slug.js';
import { withAppLock } from '../utils/lock.js';
import { orStillBuilding, orStillWorking, wantsEarly } from '../utils/warten.js';
import { getVersion } from '../services/updater.js';
import AdmZip from 'adm-zip';
import { DatabaseSync } from 'node:sqlite';

export const apiRouter = express.Router();

// Ensure temp upload dir exists
const tempUploadDir = path.join(config.dataDir, 'temp');
fs.mkdirSync(tempUploadDir, { recursive: true });

// Configure Multer for ZIP file uploads
const upload = multer({
  dest: tempUploadDir,
  limits: { fileSize: config.maxUploadSizeBytes }
});

// API keys belong to agents and scripts: they never get a password in clear text
const viewOptions = (req) => ({ folderNames: library.folderNames(), forApiKey: req.authType === 'api_key' });

/** Moved by the user in the interface, not by an agent: the sorting rules then leave the app alone. */
const byHand = (req) => req.authType === 'session';

/** Route that answers errors as JSON: HttpError with its own status, everything else as 500. */
const route = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (res.headersSent) return res.end();
    if (!(err instanceof HttpError)) console.error(`[API] ${req.method} ${req.originalUrl}:`, err);
    res.status(err.status || 500).json({ ok: false, success: false, error: err.message });
  }
};

/** After a failed build: the app exists nevertheless. Whoever does not know that creates a second one. */
function failedBuildHint(before, slug) {
  const app = before ? appDb.getAppById(before.id) : slug && appDb.getAppBySubdomain(slug);
  if (app?.status !== 'error' || app.version === before?.version) return undefined;
  return before
    ? `Version ${app.version} von '${app.subdomain}' ist gespeichert, startet aber nicht. get_logs zeigt den Grund. Bessere nach, oder nimm rollback_app, dann läuft wieder die vorige Version.`
    : `'${app.subdomain}' ist angelegt, startet aber nicht. get_logs zeigt den Grund. Bessere mit edit_files nach oder schick deploy mit slug: "${app.subdomain}", ohne slug entsteht eine zweite App.`;
}

/** Free text about a project: what it is, what is still open. */
function cleanNote(value) {
  const text = String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim();
  if (text.length > 4000) throw new HttpError(400, `Die Notiz ist mit ${text.length} Zeichen zu lang, höchstens 4000.`);
  return text || null;
}

/** Folder on the PC of the last upload. Only shown, never opened by the server. */
const cleanSource = (value) => (['string', 'number'].includes(typeof value) ? String(value).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 500) : '') || null;

// -------------------------------------------------------------
// 1. Deploy App (ZIP file upload)
// Accessible by Admin OR API Key (AI Assistant)
// -------------------------------------------------------------
apiRouter.post('/deploy', requireAuth, upload.single('file'), async (req, res) => {
  const hasFile = !!req.file;
  const rawHtml = req.body.html;

  if (!hasFile && !rawHtml) {
    return res.status(400).json({
      ok: false,
      success: false,
      error: 'Keine Datei übermittelt. Bitte ein ZIP-Archiv, eine einzelne .html-Datei oder ein "html"-Feld senden.'
    });
  }

  const uploadedPath = req.file?.path;
  const originalFilename = req.file?.originalname || '';
  const wanted = req.body.slug || req.body.name || req.body.subdomain;
  const before = typeof wanted === 'string' ? appDb.getAppBySubdomain(sanitizeSubdomain(wanted)) : null;
  let address = before?.subdomain;
  let work = null;

  try {
    work = deployerService.deploy({
      filePath: uploadedPath,
      originalFilename,
      rawHtml,
      customSubdomain: wanted,
      ttl: req.body.ttl,
      requestedType: req.body.type,
      title: library.cleanTitle(req.body.title || req.body.name || ''),
      internalPort: req.body.port ? parseInt(req.body.port, 10) : undefined,
      password: req.body.password,
      spa: req.body.spa,
      folder: req.body.folder,
      source: cleanSource(req.body.source),
      onAddress: (slug) => { address = slug; }
    });
    const result = wantsEarly(req) ? await orStillBuilding(work, () => address) : await work;
    if (result.building) return res.status(202).json({ ok: true, success: true, ...result, url: address ? deployerService.formatUrl(address) : undefined });

    const appOrSite = result.app || result;
    res.status(201).json({
      ok: true,
      success: true,
      message: result.action === 'updated' ? `App '${result.subdomain}' aktualisiert (Version ${result.version}).` : 'Deployment erfolgreich erstellt!',
      ...result,
      site: appOrSite,
      app: appOrSite
    });
  } catch (err) {
    console.error('[API Deploy Error]', err.message);
    res.status(400).json({
      ok: false,
      success: false,
      error: err.message,
      hint: failedBuildHint(before, address)
    });
  } finally {
    // Clean up temporary uploaded file, but not while the work may still read it
    Promise.resolve(work).catch(() => {}).then(() => { if (uploadedPath) fs.rm(uploadedPath, { force: true }, () => {}); });
  }
});

// -------------------------------------------------------------
// 2. List Apps / Sites
// -------------------------------------------------------------
apiRouter.get(['/apps', '/sites'], requireAuth, route(async (req, res) => {
  const statusOf = await liveStatuses();
  const options = viewOptions(req);
  const apps = appDb.listApps().map((app) => presentApp(app, { ...options, liveStatus: statusOf(app) }));
  res.json({ ok: true, success: true, apps, sites: apps });
}));

// -------------------------------------------------------------
// 2b. Everything the start page needs, in one answer
// -------------------------------------------------------------
apiRouter.get('/home', requireAuth, route(async (req, res) => {
  const statusOf = await liveStatuses();
  const options = viewOptions(req);
  const body = {
    ok: true,
    apps: appDb.listApps()
      .sort((a, b) => a.position - b.position || (a.created_at < b.created_at ? 1 : -1))
      .map((app) => presentApp(app, { ...options, liveStatus: statusOf(app) })),
    folders: library.listFolders(),
    trashCount: appDb.countTrash(),
    canUndo: library.canUndo(),
    wallpaper: wallpapers.current(),
    ...homeExtras(),
    info: buildInfo()
  };
  // The time is not part of the ETag, otherwise no answer would ever be "unchanged"
  const etag = `"${crypto.createHash('sha1').update(JSON.stringify(body)).digest('base64url')}"`;
  res.set('ETag', etag);
  res.set('Cache-Control', 'private, no-cache');
  // Compared here because fetch() adds "Cache-Control: no-cache", which makes Express ignore the tag.
  // Cloudflare turns the tag into a weak one (W/).
  if ((req.headers['if-none-match'] || '').split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) return res.status(304).end();
  res.json({ ...body, now: new Date().toISOString() });
}));

// -------------------------------------------------------------
// 3. Get Single App / Site (by ID or Subdomain)
// -------------------------------------------------------------
apiRouter.get(['/apps/:identifier', '/sites/:identifier'], requireAuth, route(async (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) throw new HttpError(404, 'App/Site nicht gefunden');

  let liveStatus = app.status;
  if (app.type === 'docker' && app.container_id) {
    liveStatus = await dockerService.getStatus(app.container_id);
  }
  const appObj = presentApp(app, { ...viewOptions(req), liveStatus });
  res.json({ ok: true, success: true, app: appObj, site: appObj });
}));

// -------------------------------------------------------------
// 4. Update App / Site Settings (Subdomain rename, TTL, title, password, etc.)
// -------------------------------------------------------------
apiRouter.patch(['/apps/:identifier', '/sites/:identifier'], requireAuth, route(async (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) throw new HttpError(404, 'App/Site nicht gefunden');

  const body = req.body || {};
  for (const key of ['ttl', 'title', 'name', 'password', 'start', 'build', 'note', 'source']) {
    if (body[key] !== undefined && body[key] !== null && !['string', 'number'].includes(typeof body[key])) {
      throw new HttpError(400, `"${key}" muss Text sein.`);
    }
  }
  if (body.env !== undefined && body.env !== null && typeof body.env !== 'object') throw new HttpError(400, '"env" muss ein Objekt sein.');

  const updates = {};
  const requestedSlug = body.slug || body.subdomain;

  // Rename Subdomain / Slug
  if (requestedSlug && requestedSlug !== app.subdomain) {
    const sanitized = sanitizeSubdomain(requestedSlug);
    if (!sanitized) {
      throw new HttpError(400, 'Ungültiger Subdomain-Name. Min. 3 Kleinbuchstaben/Zahlen/Bindestriche.');
    }
    const existing = appDb.getAppBySubdomain(sanitized);
    if (existing && existing.id !== app.id) {
      throw new HttpError(400, `Subdomain '${sanitized}' ist bereits durch eine andere App belegt.`);
    }
    updates.subdomain = sanitized;
  }

  // Change TTL / Expiration
  let comesBack = false;
  if (body.ttl !== undefined) {
    updates.ttl = String(body.ttl || 'permanent');
    updates.expires_at = deployerService.calculateExpiresAt(updates.ttl);
    if (app.status === 'expired') {
      if (!hasContent(app.id)) throw new HttpError(409, 'Die Dateien dieser abgelaufenen App sind schon gelöscht. Lade sie neu hoch.');
      comesBack = true;
    }
  }

  if (body.password !== undefined && !(req.authType === 'api_key' && body.password === PASSWORD_MASK)) {
    updates.password = body.password === '' || body.password === null ? null : String(body.password);
  }

  if (body.spa !== undefined) updates.spa = body.spa === true || body.spa === 'true' || body.spa === 1;

  if (body.port !== undefined && body.port !== '') {
    updates.container_port = parseInt(body.port, 10); // counts from the next build on
    if (!(updates.container_port > 0 && updates.container_port < 65536)) throw new HttpError(400, 'Der Port ist ungültig.');
  }

  if (body.start !== undefined) updates.start_cmd = body.start;
  if (body.build !== undefined) updates.build_cmd = body.build;
  if (body.env !== undefined) updates.env_vars = body.env;
  if (body.note !== undefined) updates.note = cleanNote(body.note);
  if (body.source !== undefined) {
    updates.source = cleanSource(body.source);
    updates.source_version = null; // only an upload knows which version came from there
  }

  // Name, folder, place, dock and icon belong to the library: same rules and same undo as sorting
  const move = {};
  if (body.title !== undefined || body.name !== undefined) move.title = String(body.title ?? body.name ?? '');
  for (const key of ['folder', 'position', 'dock', 'icon']) if (body[key] !== undefined) move[key] = body[key];
  if (body.folderId !== undefined && move.folder === undefined) move.folder = body.folderId;

  const undoId = tx(() => {
    const moved = Object.keys(move).length
      ? library.organize({ moves: [{ app: app.id, ...move }], reason: `${app.subdomain} geändert` }, { byHand: byHand(req) })
      : null;
    appDb.updateApp(app.id, updates);
    return moved?.undoId || null;
  });
  if (comesBack) await withAppLock(app.id, () => deployerService.bringOnline(app.id));

  const updated = presentApp(appDb.getAppById(app.id), viewOptions(req));
  res.json({ ok: true, success: true, message: 'App/Site erfolgreich aktualisiert', app: updated, site: updated, undoId });
}));

// -------------------------------------------------------------
// 4b. Get App / Site Deployments History
// -------------------------------------------------------------
apiRouter.get(['/apps/:identifier/deployments', '/sites/:identifier/deployments'], requireAuth, (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) return res.status(404).json({ ok: false, success: false, error: 'App/Site nicht gefunden' });
  const deployments = appDb.listDeployments(app.id);
  res.json({ ok: true, success: true, deployments });
});

// -------------------------------------------------------------
// 5. In-Place Redeploy / Update Code
// -------------------------------------------------------------
apiRouter.post(['/apps/:identifier/deploy', '/sites/:identifier/deploy'], requireAuth, upload.single('file'), async (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) return res.status(404).json({ ok: false, success: false, error: 'App/Site nicht gefunden' });

  const hasFile = !!req.file;
  const rawHtml = req.body.html;

  if (!hasFile && !rawHtml) {
    return res.status(400).json({ ok: false, success: false, error: 'Keine Datei oder HTML für das Update übergeben.' });
  }

  const uploadedPath = req.file?.path;
  const originalFilename = req.file?.originalname || '';

  try {
    const result = await deployerService.updateExistingApp(app, {
      filePath: uploadedPath,
      originalFilename,
      rawHtml,
      ttl: req.body.ttl,
      requestedType: req.body.type,
      title: library.cleanTitle(req.body.title || req.body.name || ''),
      internalPort: req.body.port ? parseInt(req.body.port, 10) : undefined,
      password: req.body.password,
      spa: req.body.spa,
      source: cleanSource(req.body.source)
    });

    const appOrSite = result.app || result;
    res.json({
      ok: true,
      success: true,
      message: `App '${app.subdomain}' erfolgreich aktualisiert (Version ${result.version}).`,
      ...result,
      app: appOrSite,
      site: appOrSite
    });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, error: err.message });
  } finally {
    if (uploadedPath && fs.existsSync(uploadedPath)) {
      fs.unlinkSync(uploadedPath);
    }
  }
});

// -------------------------------------------------------------
// 6. Rebuild App Container
// -------------------------------------------------------------
apiRouter.post(['/apps/:identifier/rebuild', '/sites/:identifier/rebuild'], requireAuth, async (req, res) => {
  try {
    const work = deployerService.rebuild(req.params.identifier);
    const result = wantsEarly(req) ? await orStillBuilding(work, req.params.identifier) : await work;
    res.json({ ok: true, success: true, ...result });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 7. Rollback to Previous Version
// -------------------------------------------------------------
apiRouter.post(['/apps/:identifier/rollback', '/sites/:identifier/rollback'], requireAuth, async (req, res) => {
  try {
    const targetVersion = req.body?.version ? parseInt(req.body.version, 10) : null;
    const work = deployerService.rollback(req.params.identifier, targetVersion);
    const result = wantsEarly(req) ? await orStillBuilding(work, req.params.identifier) : await work;
    res.json({ ok: true, success: true, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 8. Restart / Start (Docker apps & Static apps)
// -------------------------------------------------------------
apiRouter.post(['/apps/:identifier/restart', '/sites/:identifier/restart'], requireAuth, route(async (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) throw new HttpError(404, 'App nicht gefunden');
  const work = deployerService.restart(app.id).then(() => ({}));
  const late = wantsEarly(req) ? await orStillBuilding(work, app.subdomain) : await work;
  if (late.building) return res.json({ ok: true, success: true, ...late });
  res.json({ ok: true, success: true, message: app.type === 'static' ? 'Statische Seite wieder online gestellt.' : 'Container erfolgreich neu gestartet' });
}));

// -------------------------------------------------------------
// 9. Stop / Offline Nehmen
// -------------------------------------------------------------
apiRouter.post(['/apps/:identifier/stop', '/sites/:identifier/stop'], requireAuth, route(async (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) throw new HttpError(404, 'App nicht gefunden');
  if (app.status === 'expired') throw new HttpError(409, 'Die App ist abgelaufen und schon offline.');

  await withAppLock(app.id, async () => {
    const current = appDb.getAppById(app.id);
    if (!current || current.deleted_at) throw new HttpError(404, 'App nicht gefunden');
    if (current.type === 'docker' && current.container_id) await dockerService.stop(current.container_id);
    appDb.updateApp(app.id, { status: 'stopped' });
  });
  res.json({ ok: true, success: true, message: app.type === 'static' ? 'Statische Seite offline genommen.' : 'Container erfolgreich angehalten (offline)' });
}));

// -------------------------------------------------------------
// 10. Get Logs (Build Logs + Container stdout/stderr)
// -------------------------------------------------------------
apiRouter.get(['/apps/:identifier/logs', '/sites/:identifier/logs'], requireAuth, async (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) return res.status(404).json({ ok: false, success: false, error: 'App nicht gefunden' });

  let combined = '';
  const buildLogFile = path.join(config.appsDir, app.id, 'build.log');
  if (fs.existsSync(buildLogFile)) {
    try {
      combined += '=== BUILD LOG ===\n' + fs.readFileSync(buildLogFile, 'utf-8') + '\n\n';
    } catch (_) {}
  }

  if (app.status_message && !combined.includes(app.status_message)) {
    combined += '=== STATUS / FEHLERMELDUNG ===\n' + app.status_message + '\n\n';
  }

  if (app.type === 'docker' && app.container_id) {
    const cLogs = await dockerService.getLogs(app.container_id, Math.min(Math.max(parseInt(req.query.tail, 10) || 200, 1), 5000));
    combined += '=== CONTAINER RUNTIME LOGS ===\n' + cLogs;
  } else if (app.type === 'docker' && (!combined || !['error', 'building'].includes(app.status))) {
    combined += '=== CONTAINER RUNTIME LOGS ===\nKein Container vorhanden, darum gibt es keine Logs. Ein Neustart (restart_app) baut ihn neu.';
  } else if (!combined) {
    combined = 'Statische Seite aktiv. Keine Fehlermeldungen oder Server-Logs vorhanden.';
  }

  res.json({ ok: true, success: true, logs: combined.trim() });
});

// -------------------------------------------------------------
// 10b. Download App Source Bundle (ZIP)
// -------------------------------------------------------------
apiRouter.get(['/apps/:identifier/download', '/sites/:identifier/download', '/apps/:identifier/bundle'], requireAuth, async (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) return res.status(404).json({ ok: false, success: false, error: 'App nicht gefunden' });

  const contentDir = path.join(config.appsDir, app.id, 'content');
  if (!fs.existsSync(contentDir)) {
    return res.status(404).json({ ok: false, success: false, error: 'Keine Quellcodedateien für diese App gefunden.' });
  }

  try {
    const zip = new AdmZip();

    // Recursively add files from contentDir, skipping node_modules, .git, etc.
    function addDir(localPath, zipPrefix = '') {
      const entries = fs.readdirSync(localPath, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.DS_Store' || entry.name === '.next' || entry.name === '.cache') continue;
        const fullPath = path.join(localPath, entry.name);
        const zipEntryPath = zipPrefix ? `${zipPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          addDir(fullPath, zipEntryPath);
        } else if (entry.isFile()) {
          zip.addLocalFile(fullPath, zipPrefix);
        }
      }
    }

    addDir(contentDir);
    const buffer = zip.toBuffer();

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${app.subdomain}-v${app.version || 1}.zip"`);
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ ok: false, success: false, error: 'Fehler beim Erstellen des ZIP-Archivs: ' + err.message });
  }
});

// -------------------------------------------------------------
// 10c. Persistent Data & Database Management (/data Volume)
// -------------------------------------------------------------
function scanDataDir(dirPath, relativePrefix = '') {
  let files = [];
  let totalBytes = 0;
  if (!fs.existsSync(dirPath)) return { files, totalBytes };

  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const relPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
    try {
      const stat = fs.statSync(fullPath);
      if (entry.isDirectory()) {
        const sub = scanDataDir(fullPath, relPath);
        files = files.concat(sub.files);
        totalBytes += sub.totalBytes;
      } else if (entry.isFile()) {
        const isSqlite = /\.(sqlite|sqlite3|db)$/i.test(entry.name);
        const isJson = /\.json$/i.test(entry.name);
        files.push({
          name: entry.name,
          path: relPath,
          sizeBytes: stat.size,
          mtime: stat.mtime.toISOString(),
          isSqlite,
          isJson
        });
        totalBytes += stat.size;
      }
    } catch (_) {}
  }
  return { files, totalBytes };
}

function inspectSqliteTables(sqliteFilePath) {
  let db = null;
  try {
    db = new DatabaseSync(sqliteFilePath, { readOnly: true });
    const tablesRaw = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    const tables = [];
    for (const t of tablesRaw) {
      const tableName = t.name;
      let rowCount = 0;
      let columns = [];
      try {
        const countRes = db.prepare(`SELECT count(*) as cnt FROM "${tableName}"`).get();
        rowCount = countRes ? countRes.cnt : 0;
      } catch (_) {}
      try {
        const colInfo = db.prepare(`PRAGMA table_info("${tableName}")`).all();
        columns = colInfo.map(c => ({ name: c.name, type: c.type, pk: !!c.pk }));
      } catch (_) {}
      tables.push({ name: tableName, rowCount, columns });
    }
    return tables;
  } catch (_) {
    return [];
  } finally {
    if (db) {
      try { db.close(); } catch (_) {}
    }
  }
}

// 1. Overview & SQLite Schema
apiRouter.get(['/apps/:identifier/data', '/sites/:identifier/data'], requireAuth, (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) return res.status(404).json({ ok: false, success: false, error: 'App nicht gefunden' });

  const dataDir = path.join(config.appsDir, app.id, 'data');
  const { files, totalBytes } = scanDataDir(dataDir);

  // Find first SQLite database file if any
  const sqliteFiles = files.filter(f => f.isSqlite);
  let sqliteInfo = null;

  if (sqliteFiles.length > 0) {
    const primaryDbFile = sqliteFiles[0];
    const fullDbPath = path.join(dataDir, primaryDbFile.path);
    const tables = inspectSqliteTables(fullDbPath);
    sqliteInfo = {
      hasDb: true,
      file: primaryDbFile.path,
      allDbFiles: sqliteFiles.map(f => f.path),
      tables
    };
  }

  res.json({
    ok: true,
    success: true,
    storage: {
      exists: fs.existsSync(dataDir),
      mountPath: '/data',
      altMountPath: '/app/data',
      totalSizeBytes: totalBytes,
      fileCount: files.length,
      files,
      sqlite: sqliteInfo
    }
  });
});

// 2. Query SQLite Table rows (read-only)
apiRouter.get(['/apps/:identifier/data/table', '/sites/:identifier/data/table'], requireAuth, (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) return res.status(404).json({ ok: false, success: false, error: 'App nicht gefunden' });

  const dataDir = path.join(config.appsDir, app.id, 'data');
  const targetTable = (req.query.table || '').toString().trim();
  if (!targetTable) {
    return res.status(400).json({ ok: false, success: false, error: 'Parameter "table" ist erforderlich' });
  }

  const reqFile = (req.query.file || 'app.db').toString().trim();
  // Only files that scanDataDir lists, also in subfolders: "../" never matches
  const safeFileName = scanDataDir(dataDir).files.find((f) => f.path === reqFile)?.path || path.basename(reqFile);
  const dbPath = path.join(dataDir, safeFileName);

  if (!fs.existsSync(dbPath)) {
    return res.status(404).json({ ok: false, success: false, error: `Datenbankdatei '${safeFileName}' nicht gefunden` });
  }

  let db = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const validTable = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(targetTable);
    if (!validTable) {
      return res.status(404).json({ ok: false, success: false, error: `Tabelle '${targetTable}' nicht in ${safeFileName} gefunden` });
    }

    const colInfo = db.prepare(`PRAGMA table_info("${targetTable}")`).all();
    const columns = colInfo.map(c => ({ name: c.name, type: c.type, pk: !!c.pk }));

    const countRes = db.prepare(`SELECT count(*) as cnt FROM "${targetTable}"`).get();
    const total = countRes ? countRes.cnt : 0;

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

    const rows = db.prepare(`SELECT * FROM "${targetTable}" LIMIT ? OFFSET ?`).all(limit, offset);

    res.json({
      ok: true,
      success: true,
      table: targetTable,
      file: safeFileName,
      columns,
      rows,
      total,
      limit,
      offset
    });
  } catch (err) {
    res.status(500).json({ ok: false, success: false, error: 'Fehler beim Lesen der Tabelle: ' + err.message });
  } finally {
    if (db) {
      try { db.close(); } catch (_) {}
    }
  }
});

// 3. Download Data Volume as ZIP
apiRouter.get(['/apps/:identifier/data/download', '/sites/:identifier/data/download'], requireAuth, (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) return res.status(404).json({ ok: false, success: false, error: 'App nicht gefunden' });

  const dataDir = path.join(config.appsDir, app.id, 'data');
  if (!fs.existsSync(dataDir)) {
    return res.status(404).json({ ok: false, success: false, error: 'Kein Datenverzeichnis für diese App gefunden' });
  }

  try {
    const zip = new AdmZip();
    const entries = fs.readdirSync(dataDir);
    if (entries.length === 0) {
      zip.addFile('README.txt', Buffer.from('SnapHost Datenverzeichnis ist leer.\n'));
    } else {
      zip.addLocalFolder(dataDir);
    }
    const buffer = zip.toBuffer();

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${app.subdomain}-data.zip"`);
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ ok: false, success: false, error: 'Fehler beim Erstellen des Daten-Archivs: ' + err.message });
  }
});

// 4. Reset / Clear Data Volume
apiRouter.delete(['/apps/:identifier/data', '/sites/:identifier/data'], requireAuth, async (req, res) => {
  const app = appDb.getAppByIdOrSubdomain(req.params.identifier);
  if (!app) return res.status(404).json({ ok: false, success: false, error: 'App nicht gefunden' });

  try {
    const work = leere(app.id, { ohneSicherung: ['1', 'true'].includes(String(req.query.without_backup ?? '')) });
    const { vorher, working, message } = wantsEarly(req) ? await orStillWorking(work, () => ({ working: true, message: `Die Daten von '${app.subdomain}' werden noch gelöscht. Sieh in etwa einer Minute mit get_data nach. Schick denselben Auftrag nicht noch einmal.` })) : await work;
    if (working) return res.json({ ok: true, success: true, working, message });
    res.json({
      ok: true,
      success: true,
      message: `Persistenter Speicher für '${app.subdomain}' wurde erfolgreich zurückgesetzt.${vorher ? ` Der bisherige Stand liegt als Sicherung ${vorher.id} bereit, restore_backup holt ihn zurück.` : ''}`,
      backup: vorher?.id
    });
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(`[API] ${req.method} ${req.originalUrl}:`, err);
    res.status(err.status || 500).json({ ok: false, success: false, error: err.message });
  }
});

// -------------------------------------------------------------
// 11. Delete App / Site: into the trash, or for good with ?permanent=1
// -------------------------------------------------------------
apiRouter.delete(['/apps/:identifier', '/sites/:identifier'], requireAuth, route(async (req, res) => {
  const { identifier } = req.params;
  const permanent = ['1', 'true'].includes(String(req.query.permanent ?? ''));
  const live = appDb.getAppByIdOrSubdomain(identifier);
  const trashed = permanent ? appDb.findInTrash(identifier) : null;
  if (live && trashed) {
    throw new HttpError(409, `„${live.subdomain}“ gibt es zweimal: online (${live.id}) und im Papierkorb (${trashed.id}). Nimm die App-ID.`);
  }
  const app = live || (trashed && trash.findExact(identifier));
  if (!app) throw new HttpError(404, 'App nicht gefunden');

  const name = app.original_subdomain || app.subdomain;
  if (permanent) {
    await trash.destroy(app);
    return res.json({ ok: true, success: true, permanent: true, message: `App '${name}' endgültig gelöscht.` });
  }
  trash.put([app.id]);
  res.json({ ok: true, success: true, permanent: false, id: app.id, message: `App '${name}' liegt im Papierkorb und wird nach ${config.trashDays} Tagen endgültig gelöscht.` });
}));

// -------------------------------------------------------------
// 12. Trash
// -------------------------------------------------------------
apiRouter.get('/trash', requireAuth, route(async (req, res) => {
  const options = viewOptions(req);
  res.json({ ok: true, trashDays: config.trashDays, apps: trash.list().map((app) => presentTrashed(app, options)) });
}));

apiRouter.post('/trash', requireAuth, route(async (req, res) => {
  const apps = trash.put(req.body?.apps);
  res.json({
    ok: true,
    message: `${apps.length} ${apps.length === 1 ? 'App liegt' : 'Apps liegen'} im Papierkorb und ${apps.length === 1 ? 'wird' : 'werden'} nach ${config.trashDays} Tagen endgültig gelöscht.`,
    trashed: apps.map((a) => ({ id: a.id, subdomain: a.subdomain, title: a.title })),
    trashCount: appDb.countTrash()
  });
}));

apiRouter.post('/trash/:identifier/restore', requireAuth, route(async (req, res) => {
  const { app, renamed, wanted, filesLeft } = await trash.restore(req.params.identifier);
  let message = `App '${app.subdomain}' ist wieder da.`;
  if (renamed) message += ` Die Adresse '${wanted}' ist inzwischen vergeben.`;
  if (!filesLeft) message += ' Ihre Dateien waren schon vorher gelöscht. Lade sie neu hoch.';
  res.json({ ok: true, message, renamed, app: presentApp(app, viewOptions(req)) });
}));

apiRouter.delete('/trash/:identifier', requireAuth, route(async (req, res) => {
  const app = trash.findExact(req.params.identifier);
  await trash.destroy(app);
  res.json({ ok: true, message: `App '${app.original_subdomain}' endgültig gelöscht.`, trashCount: appDb.countTrash() });
}));

apiRouter.delete('/trash', requireAuth, route(async (req, res) => {
  // "/api/trash/" is what a client sends when the id is missing by mistake. Never empty everything then.
  if (req.path.endsWith('/')) throw new HttpError(400, 'Die App-ID fehlt.');
  const { deleted, failed } = await trash.empty();
  res.status(failed.length ? 500 : 200).json({
    ok: !failed.length,
    deleted,
    failed,
    trashCount: appDb.countTrash(),
    ...(failed.length ? { error: `${deleted} gelöscht, ${failed.length} nicht. Versuch es noch einmal.` } : { message: 'Der Papierkorb ist leer.' })
  });
}));

// -------------------------------------------------------------
// 13. Folders, sorting, undo
// -------------------------------------------------------------
apiRouter.get('/folders', requireAuth, route(async (req, res) => {
  res.json({ ok: true, folders: library.listFolders() });
}));

apiRouter.post('/folders', requireAuth, route(async (req, res) => {
  res.status(201).json({ ok: true, ...library.addFolder(req.body?.name) });
}));

apiRouter.patch('/folders/:id', requireAuth, route(async (req, res) => {
  res.json({ ok: true, ...library.editFolder(req.params.id, req.body || {}) });
}));

apiRouter.delete('/folders/:id', requireAuth, route(async (req, res) => {
  const { name, moved, undoId } = library.removeFolder(req.params.id);
  res.json({ ok: true, moved, undoId, message: `Ordner '${name}' aufgelöst. Die Apps darin liegen auf der Startseite.` });
}));

apiRouter.post('/organize', requireAuth, route(async (req, res) => {
  const { changes, undoId } = library.organize(req.body || {}, { byHand: byHand(req) });
  res.json({ ok: true, changes, undoId, folders: library.listFolders() });
}));

apiRouter.post('/organize/undo', requireAuth, route(async (req, res) => {
  res.json({ ok: true, ...library.undo(req.body?.id), canUndo: library.canUndo() });
}));

apiRouter.get('/organize/history', requireAuth, route(async (req, res) => {
  res.json({ ok: true, history: library.history() });
}));

// -------------------------------------------------------------
// 14. Cleanup suggestions and icon names
// -------------------------------------------------------------
apiRouter.get('/cleanup', requireAuth, route(async (req, res) => {
  const candidates = await findCleanupCandidates();
  res.json({ ok: true, candidates, totalBytes: candidates.reduce((sum, c) => sum + c.sizeBytes, 0) });
}));

apiRouter.get('/icons', requireAuth, (req, res) => {
  res.json({ ok: true, icons: iconNames() });
});

// -------------------------------------------------------------
// 8. API Keys Management
// -------------------------------------------------------------
apiRouter.get('/keys', requireAuth, (req, res) => {
  res.json({ success: true, keys: appDb.listApiKeys() });
});

apiRouter.post('/keys', requireAuth, (req, res) => {
  const name = req.body.name || 'AI Assistant';
  const newKey = appDb.createApiKey(name);
  res.status(201).json({ success: true, key: newKey });
});

apiRouter.delete('/keys/:id', requireAuth, (req, res) => {
  appDb.deleteApiKey(req.params.id);
  res.json({ success: true, message: 'API-Key gelöscht' });
});

// -------------------------------------------------------------
// 9. System Info & AI Prompt Helper
// -------------------------------------------------------------
function buildInfo() {
  const deployUrl = config.rootDomain === 'localhost'
    ? `http://localhost:${config.port}/api/deploy`
    : `https://${config.adminSubdomain ? config.adminSubdomain + '.' : ''}${config.rootDomain}/api/deploy`;

  return {
    success: true,
    rootDomain: config.rootDomain,
    adminSubdomain: config.adminSubdomain,
    dockerAvailable: dockerService.isAvailable,
    defaultTtl: config.defaultTtl,
    deployEndpoint: deployUrl,
    sampleApiKey: '$DEPLOY_TOKEN', // keys are only stored as hashes
    repo: getVersion().repo, // GitHub-Repo (owner/name) für `npx github:<repo>` im MCP-Panel
    version: getVersion().sha
  };
}

apiRouter.get('/info', requireAuth, (req, res) => {
  res.json(buildInfo());
});
