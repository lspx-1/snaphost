import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import AdmZip from 'adm-zip';
import { config } from '../config.js';
import { appDb, tx } from '../db.js';
import { HttpError } from '../utils/errors.js';
import { withAppLock } from '../utils/lock.js';
import { generateSlug, sanitizeSubdomain, extractBaseSlug, resolveUniqueSlug } from '../utils/slug.js';
import { dockerService, isAutomaticDockerfile } from './docker.js';
import { library } from './library.js';
import { previews } from './previews.js';
import { ruleFolderFor } from './sortieren.js';
import { hasContent, measure, sizes } from './storage.js';
import { gesundheit } from './gesundheit.js';
import { sichereVorher } from './sicherung.js';
import { parseJson, PASSWORD_MASK } from './view.js';

const MAX_TTL_MS = 10 * 365 * 24 * 60 * 60 * 1000;

/** Move a directory over another one. Falls back to copying when files are still open (Windows). */
function moveDir(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  try {
    fs.renameSync(from, to);
  } catch (_) {
    fs.cpSync(from, to, { recursive: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

/**
 * Put newDir online and keep the current files as versions/v{current}. `save` writes the new version to the
 * database in the same step: either both change or neither, else the next update would overwrite the real backup.
 */
function swapContent(app, newDir, save) {
  const appDir = path.join(config.appsDir, app.id);
  const contentDir = path.join(appDir, 'content');
  const backupDir = path.join(appDir, 'versions', `v${app.version || 1}`);
  let backedUp = false;
  try {
    tx(() => {
      save();
      fs.mkdirSync(path.dirname(backupDir), { recursive: true });
      if (fs.existsSync(contentDir)) {
        moveDir(contentDir, backupDir);
        backedUp = true;
      }
      moveDir(newDir, contentDir);
    });
  } catch (err) {
    if (backedUp) moveDir(backupDir, contentDir);
    fs.rmSync(newDir, { recursive: true, force: true });
    throw new Error(`Der Wechsel ließ sich nicht speichern, die bisherige Version bleibt online: ${err.message}`);
  }
}

/** Code for a server and not for a browser? */
function isNodeCode(file) {
  const code = fs.readFileSync(file, 'utf-8');
  return /\.listen\s*\(|\bcreateServer\b|\brequire\s*\(|\bprocess\.(env|argv)\b|\bfrom\s*['"](node:|express|fastify|koa|hono)/.test(code);
}

/** Upload fields must fit into the database before anything is changed. */
function checkFields({ ttl, title, password, internalPort }) {
  for (const [name, value] of Object.entries({ ttl, title, password })) {
    if (value !== undefined && value !== null && !['string', 'number'].includes(typeof value)) throw new HttpError(400, `"${name}" muss Text sein.`);
  }
  if (internalPort && !(internalPort > 0 && internalPort < 65536)) throw new HttpError(400, 'Der Port ist ungültig.');
}

/** "mein-spiel.zip" → "mein-spiel"; the MCP tool sends "_.zip" when there is no name. */
function titleFromFilename(filename) {
  const base = String(filename || '').split(/[/\\]/).pop().replace(/\.(zip|html?)$/i, '').trim();
  return base && base !== '_' ? base : null;
}

/** New pictures and size after the code of an app has changed. */
function contentChanged(appId) {
  previews.enqueue(appId);
  sizes.refresh(appId);
}

/** The app as it is now that it is our turn: it may be gone or in the trash by then. */
function currentApp(appId) {
  const app = appDb.getAppById(appId);
  if (!app) throw new HttpError(404, 'Diese App gibt es nicht mehr.');
  if (app.deleted_at) throw new HttpError(409, `„${app.original_subdomain}“ liegt im Papierkorb. Stell die App zuerst wieder her.`);
  return app;
}

/** Port inside the container. Apps from before container_port: ask Docker while the old container still exists. */
export async function containerPort(app) {
  return app.container_port || await dockerService.getExposedPort(app.container_id) || app.internal_port || 3000;
}

/** The container gets its Dockerfile from the settings again, see isAutomaticDockerfile. */
function dropAutomaticDockerfile(dir, app) {
  const file = path.join(dir, 'Dockerfile');
  if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) return;
  if (isAutomaticDockerfile(fs.readFileSync(file, 'utf-8'), { start: app.start_cmd, build: app.build_cmd })) fs.rmSync(file);
}

/** Environment of an app as an object. Very old entries are lists of "NAME=value". */
export function envOf(app) {
  const env = parseJson(app.env_vars, null);
  if (Array.isArray(env)) return Object.fromEntries(env.map(String).map((x) => [x.split('=')[0], x.slice(x.indexOf('=') + 1)]));
  return env && typeof env === 'object' ? env : {};
}

/**
 * What an edited deploy.json changes. Everything else in it is old news: since the last upload the app may have
 * got another name, a longer life or other values in the environment, and an edit must not take that back.
 */
function manifestChanges(before, after, app) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const changes = Object.fromEntries(Object.entries(after).filter(([key, value]) => key !== 'env' && !same(value, before[key])));
  for (const key of ['start', 'build']) if (before[key] !== undefined && after[key] === undefined) changes[key] = null;
  const [was, is] = [before.env || {}, after.env || {}];
  if (!same(was, is)) {
    changes.env = envOf(app);
    for (const name of Object.keys(was)) if (!(name in is)) delete changes.env[name];
    for (const [name, value] of Object.entries(is)) if (!same(value, was[name])) changes.env[name] = value;
  }
  return changes;
}

export const deployerService = {
  /**
   * Parse TTL string into ISO Date or null
   */
  calculateExpiresAt(ttlStr = config.defaultTtl) {
    if (!ttlStr || ttlStr === 'permanent' || ttlStr === 'never' || ttlStr === 'null') {
      return null;
    }

    const match = ttlStr.toString().toLowerCase().trim().match(/^(\d+)\s*([mhd])$/);
    let ms = 24 * 60 * 60 * 1000; // default 24h

    if (match) {
      const amount = parseInt(match[1], 10);
      const unit = match[2];
      if (unit === 'm') ms = amount * 60 * 1000;
      else if (unit === 'h') ms = amount * 60 * 60 * 1000;
      else if (unit === 'd') ms = amount * 24 * 60 * 60 * 1000;
    }

    return new Date(Date.now() + Math.min(ms, MAX_TTL_MS)).toISOString();
  },

  /** Expiry date for an app that goes online again: a date in the past starts anew from its ttl. */
  renewedExpiry(app) {
    if (!app.expires_at || Date.parse(app.expires_at) > Date.now()) return app.expires_at;
    return this.calculateExpiresAt(app.ttl);
  },

  /**
   * Auto-detect if app is static or docker. Many pages keep their script in app.js next to index.html:
   * only code for Node makes that a server app. When in doubt docker, a page would show its source code.
   */
  detectType(contentDir) {
    const has = (name) => fs.existsSync(path.join(contentDir, name));
    if (has('Dockerfile') || has('package.json') || has('server.js')) return 'docker';
    if (!has('app.js')) return 'static';
    return has('index.html') && !isNodeCode(path.join(contentDir, 'app.js')) ? 'static' : 'docker';
  },

  /**
   * Type of an update that does not name one: like before. Another one only if the files say so and also
   * agreed with the type until now, else it was chosen by hand.
   */
  typeOfUpdate(app, uploadDir) {
    const contentDir = path.join(config.appsDir, app.id, 'content');
    const detected = this.detectType(uploadDir);
    if (detected === app.type || !fs.existsSync(contentDir)) return detected;
    const server = (dir) => ['Dockerfile', 'server.js'].some((name) => fs.existsSync(path.join(dir, name)));
    if (server(uploadDir) && !server(contentDir)) return 'docker';
    return this.detectType(contentDir) === app.type ? detected : app.type;
  },

  /**
   * Format public URL for an app
   */
  formatUrl(subdomain) {
    return config.rootDomain === 'localhost'
      ? `http://${subdomain}.localhost:${config.port}`
      : `https://${subdomain}.${config.rootDomain}`;
  },

  /**
   * Deploy or Update an Application.
   * fill(contentDir) writes the files itself instead of an upload, settings then stand in for its deploy.json.
   * onAddress(subdomain) is called as soon as a new app exists, long before a server app is built.
   */
  async deploy({ filePath, originalFilename = '', rawHtml, customSubdomain, ttl, requestedType, title, internalPort, password, spa, folder, source, fill, settings, meta, onAddress }) {
    // 1. Check if a custom subdomain was given and if it already exists -> In-Place UPDATE / REDEPLOY
    let existingApp = null;
    let finalSubdomain = null;

    if (customSubdomain && typeof customSubdomain === 'string' && customSubdomain.trim()) {
      const sanitized = sanitizeSubdomain(customSubdomain.trim());
      if (!sanitized) {
        throw new Error('Ungültiger Subdomain-Name. Erlaubt sind min. 3 Kleinbuchstaben, Ziffern und Bindestriche.');
      }
      existingApp = appDb.getAppBySubdomain(sanitized);
      finalSubdomain = sanitized;
    }

    if (existingApp) {
      return this.updateExistingApp(existingApp, {
        filePath,
        originalFilename,
        rawHtml,
        ttl,
        requestedType,
        title,
        internalPort,
        password,
        spa,
        source
      });
    }

    // 2. Fresh deployment: derive from filename or fallback to random slug
    if (!finalSubdomain) {
      const candidateSlug = extractBaseSlug(originalFilename);
      if (candidateSlug) {
        finalSubdomain = resolveUniqueSlug(candidateSlug, (slug) => !!appDb.getAppBySubdomain(slug));
      } else {
        for (let i = 0; i < 10; i++) {
          const slug = generateSlug();
          if (!appDb.getAppBySubdomain(slug)) {
            finalSubdomain = slug;
            break;
          }
        }
        if (!finalSubdomain) {
          finalSubdomain = 'app-' + crypto.randomBytes(4).toString('hex');
        }
      }
    }

    const appId = 'app_' + crypto.randomBytes(6).toString('hex');
    const appDir = path.join(config.appsDir, appId);
    const contentDir = path.join(appDir, 'content');

    fs.mkdirSync(contentDir, { recursive: true });

    let isHtmlDirect = false;

    // Unpack or write content
    if (fill) {
      try {
        await fill(contentDir);
      } catch (err) {
        fs.rmSync(appDir, { recursive: true, force: true });
        throw err;
      }
      if (appDb.getAppBySubdomain(finalSubdomain)) { // taken while the files were being written
        fs.rmSync(appDir, { recursive: true, force: true });
        throw new HttpError(409, `Die Adresse '${finalSubdomain}' ist gerade vergeben worden. Nimm eine andere.`);
      }
    } else if (rawHtml && typeof rawHtml === 'string') {
      fs.writeFileSync(path.join(contentDir, 'index.html'), rawHtml, 'utf-8');
      isHtmlDirect = true;
    } else if (filePath && (originalFilename.toLowerCase().endsWith('.html') || originalFilename.toLowerCase().endsWith('.htm'))) {
      fs.copyFileSync(filePath, path.join(contentDir, 'index.html'));
      isHtmlDirect = true;
    } else if (filePath) {
      try {
        const zip = new AdmZip(filePath);
        zip.extractAllTo(contentDir, true);
      } catch (err) {
        fs.rmSync(appDir, { recursive: true, force: true });
        throw new Error(`Fehler beim Entpacken der ZIP-Datei: ${err.message}`);
      }
    } else {
      fs.rmSync(appDir, { recursive: true, force: true });
      throw new Error('Keine Datei oder HTML-Inhalt zum Bereitstellen übergeben.');
    }

    const manifest = settings || this.readManifest(contentDir, appId);
    if (settings) dropAutomaticDockerfile(contentDir, { start_cmd: settings.start, build_cmd: settings.build });

    // Calculate uploaded size
    let sizeBytes = 0;
    if (filePath && fs.existsSync(filePath)) {
      sizeBytes = fs.statSync(filePath).size;
    } else if (rawHtml) {
      sizeBytes = Buffer.byteLength(rawHtml, 'utf-8');
    } else {
      sizeBytes = (await measure(contentDir)).bytes;
    }

    let appType = isHtmlDirect ? 'static' : (requestedType || manifest.type);
    if (!appType || appType === 'auto') {
      appType = this.detectType(contentDir);
    }
    if (appType === 'node' || appType === 'nodejs' || appType === 'container') {
      appType = 'docker';
    }
    if (appType !== 'docker' && appType !== 'static') appType = this.detectType(contentDir);

    const resolvedTtl = ttl || manifest.ttl || config.defaultTtl;
    const expiresAt = this.calculateExpiresAt(resolvedTtl);
    const resolvedPort = internalPort || manifest.port || 3000;
    const startCmd = manifest.start || null;
    const buildCmd = manifest.build || null;
    const envVars = manifest.env || null;
    const resolvedSpa = (spa !== undefined ? (spa === true || spa === 'true' || spa === 1) : manifest.spa) ?? false;
    const resolvedPassword = (password !== undefined && password !== '') ? password : (manifest.password || null);

    const appRecord = {
      id: appId,
      subdomain: finalSubdomain,
      type: appType,
      status: 'building',
      title: title || manifest.name || titleFromFilename(originalFilename) || finalSubdomain,
      container_id: null,
      internal_port: resolvedPort,
      container_port: resolvedPort,
      internal_host: '127.0.0.1',
      created_at: new Date().toISOString(),
      expires_at: expiresAt,
      ttl: resolvedTtl,
      version: 1,
      password: resolvedPassword,
      status_message: null,
      spa: resolvedSpa,
      start_cmd: startCmd,
      build_cmd: buildCmd,
      env_vars: envVars,
      size_bytes: sizeBytes,
      meta: { version: 1, ...meta }
    };

    try {
      if (resolvedPassword === PASSWORD_MASK) throw new HttpError(400, `„${PASSWORD_MASK}“ steht nur für ein gesetztes Passwort. Gib ein echtes Passwort an.`);
      tx(() => {
        const place = library.placeNewApp(finalSubdomain, folder, folder ? null : ruleFolderFor(appRecord));
        appDb.createApp({ ...appRecord, ...place });
        if (folder && !place.folder_id) appDb.updateApp(appId, { hand_placed: true }); // explicitly on the home screen
        if (source) appDb.updateApp(appId, { source, source_version: 1 });
        appDb.recordDeployment(appId, 1, sizeBytes, appType);
      });
    } catch (err) {
      fs.rmSync(appDir, { recursive: true, force: true });
      throw err;
    }
    onAddress?.(finalSubdomain);

    if (appType === 'docker') {
      await withAppLock(appId, async () => {
        try {
          console.log(`[Deployer] Erstelle Docker-Container für ${finalSubdomain}...`);
          const containerInfo = await dockerService.buildAndRun(appId, contentDir, appRecord.container_port, {
            start: startCmd,
            build: buildCmd,
            env: envVars
          });
          appDb.updateApp(appId, {
            status: 'running',
            status_message: null,
            container_id: containerInfo.containerId,
            internal_host: containerInfo.internalHost,
            internal_port: containerInfo.internalPort
          });
        } catch (dockerErr) {
          console.error(`[Deployer] Docker Build fehlgeschlagen für ${appId}:`, dockerErr.message);
          appDb.updateApp(appId, {
            status: 'error',
            status_message: dockerErr.message,
            meta: { error: dockerErr.message, ...meta }
          });
          throw dockerErr;
        }
      });
    } else {
      appDb.updateApp(appId, { status: 'running', status_message: null });
    }
    contentChanged(appId);

    return {
      success: true,
      action: 'created',
      id: appId,
      subdomain: finalSubdomain,
      url: this.formatUrl(finalSubdomain),
      type: appType,
      version: 1,
      status: 'running',
      expiresAt,
      ttl: resolvedTtl,
      folder: library.folderNames().get(appDb.getAppById(appId)?.folder_id) || null
    };
  },

  /** Optional deploy.json in the upload. A broken one is ignored. */
  readManifest(contentDir, appId) {
    const manifestPath = path.join(contentDir, 'deploy.json');
    if (!fs.existsSync(manifestPath)) return {};
    try {
      const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
      if (!raw || typeof raw !== 'object') return {};
      const manifest = {};
      const text = (v) => typeof v === 'string';
      const accepted = {
        name: (v) => text(v) && !!v.trim(),
        type: text,
        ttl: (v) => text(v) || typeof v === 'number',
        port: (v) => Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) < 65536,
        start: text,
        build: text,
        env: (v) => !!v && typeof v === 'object' && !Array.isArray(v),
        spa: () => true,
        password: (v) => text(v) || v === null
      };
      for (const [key, ok] of Object.entries(accepted)) if (raw[key] !== undefined && ok(raw[key])) manifest[key] = raw[key];
      if (manifest.port) manifest.port = Number(manifest.port);
      if (manifest.name) manifest.name = manifest.name.trim().slice(0, 120);
      return manifest;
    } catch (err) {
      console.warn(`[Deployer] Ungültiges deploy.json in ${appId}:`, err.message);
      return {};
    }
  },

  /**
   * Update an existing deployment with new code (keeps versions for rollback)
   */
  updateExistingApp(app, upload) {
    return withAppLock(app.id, async () => {
      const result = await this._update(currentApp(app.id), upload);
      contentChanged(app.id);
      return result;
    });
  },

  /**
   * fill(uploadDir, app) writes the files itself instead of an upload. The settings of the app then stay,
   * only what is new in deploy.json counts. expectedVersion: refuse if someone else was faster.
   */
  async _update(app, { filePath, originalFilename = '', rawHtml, ttl, requestedType, title, internalPort, password, spa, source, fill, expectedVersion }) {
    checkFields({ ttl, title, password, internalPort });
    if (expectedVersion && Number(expectedVersion) !== (app.version || 1)) {
      throw new HttpError(409, `„${app.subdomain}“ hat inzwischen Version ${app.version || 1}, nicht ${expectedVersion}. Es wurde nichts geändert. Sieh dir den neuen Stand an (diff_versions, read_file) und versuch es damit noch einmal.`);
    }
    if (fill) requestedType ||= app.type; // decided here, with the lock: guessing could turn a server app into a page that shows its source code
    const appId = app.id;
    const appDir = path.join(config.appsDir, appId);
    // After a rollback the higher numbers are taken: never reuse one, its backup would be overwritten
    const nextVersion = Math.max(app.version || 1, ...appDb.listDeployments(appId).map((d) => d.version)) + 1;

    // 1. Unpack next to the live content, so a broken upload changes nothing
    for (const name of fs.existsSync(appDir) ? fs.readdirSync(appDir) : []) {
      if (name.startsWith('upload-')) fs.rmSync(path.join(appDir, name), { recursive: true, force: true });
    }
    const uploadDir = path.join(appDir, `upload-${crypto.randomBytes(4).toString('hex')}`);
    fs.mkdirSync(uploadDir, { recursive: true });

    let isHtmlDirect = false;
    try {
      if (fill) {
        await fill(uploadDir, app);
        dropAutomaticDockerfile(uploadDir, app);
      } else if (rawHtml && typeof rawHtml === 'string') {
        fs.writeFileSync(path.join(uploadDir, 'index.html'), rawHtml, 'utf-8');
        isHtmlDirect = true;
      } else if (filePath && /\.html?$/i.test(originalFilename)) {
        fs.copyFileSync(filePath, path.join(uploadDir, 'index.html'));
        isHtmlDirect = true;
      } else if (filePath) {
        new AdmZip(filePath).extractAllTo(uploadDir, true);
      } else {
        throw new Error('Keine Datei übergeben.');
      }
    } catch (err) {
      fs.rmSync(uploadDir, { recursive: true, force: true });
      if (err instanceof HttpError) throw err;
      throw new Error(`Die Datei ließ sich nicht entpacken, die bisherige Version bleibt online: ${err.message}`);
    }

    let manifest = this.readManifest(uploadDir, appId);
    if (fill) manifest = manifestChanges(this.readManifest(path.join(appDir, 'content'), appId), manifest, app);

    // Calculate uploaded size
    let sizeBytes = 0;
    if (filePath && fs.existsSync(filePath)) {
      sizeBytes = fs.statSync(filePath).size;
    } else if (rawHtml) {
      sizeBytes = Buffer.byteLength(rawHtml, 'utf-8');
    } else {
      sizeBytes = (await measure(uploadDir)).bytes;
    }

    // 2. Determine Type
    let appType = isHtmlDirect ? 'static' : [requestedType, manifest.type].find((t) => t && t !== 'auto');
    if (appType === 'node' || appType === 'nodejs' || appType === 'container') {
      appType = 'docker';
    }
    if (appType !== 'docker' && appType !== 'static') appType = this.typeOfUpdate(app, uploadDir);

    const port = internalPort || manifest.port || (appType === 'docker' ? await containerPort(app) : undefined);

    // A new version may change the saved data in a way the old one cannot read. Never stops the update
    const saved = await sichereVorher(app, `Vor dem Update auf Version ${nextVersion}`);

    // 3. Everything about the new version is saved together with its files, before the build: a change made
    // during the build stays, and after a crash the database still tells which version is there
    app = appDb.getAppById(appId); // may have changed while we asked for the port
    const updates = {
      type: appType,
      version: nextVersion,
      status: appType === 'docker' ? 'building' : 'running',
      status_message: null,
      expires_at: this.renewedExpiry(app),
      expired_at: null,
      container_port: port
    };

    if (source) Object.assign(updates, { source, source_version: nextVersion });
    if (title || manifest.name) updates.title = title || manifest.name;
    if (ttl || manifest.ttl) {
      updates.ttl = String(ttl || manifest.ttl);
      updates.expires_at = this.calculateExpiresAt(updates.ttl);
    }
    if (manifest.start !== undefined) updates.start_cmd = manifest.start;
    if (manifest.build !== undefined) updates.build_cmd = manifest.build;
    if (manifest.env !== undefined) updates.env_vars = manifest.env;
    if (spa !== undefined) updates.spa = (spa === true || spa === 'true' || spa === 1);
    else if (manifest.spa !== undefined) updates.spa = manifest.spa;

    // Agents only ever see the mask. Sent back, it means "as before".
    const newPassword = password !== undefined && password !== '' ? password : manifest.password;
    if (newPassword !== undefined && newPassword !== PASSWORD_MASK) updates.password = newPassword === null ? null : String(newPassword);

    swapContent(app, uploadDir, () => {
      appDb.updateApp(appId, updates);
      appDb.recordDeployment(appId, nextVersion, sizeBytes, appType);
    });

    // 4. New container, or only remove the old one
    const updated = await this._runContainer(appId);

    return {
      success: true,
      action: 'updated',
      id: appId,
      subdomain: app.subdomain,
      url: this.formatUrl(app.subdomain),
      version: nextVersion,
      type: appType,
      status: 'running',
      expiresAt: updated.expires_at,
      ttl: updated.ttl,
      folder: library.folderNames().get(updated.folder_id) || null,
      backup: saved.backup, // of the saved data, before this update
      hint: [
        // The folder was behind: changes made elsewhere (edit_files, another PC) are no longer online
        source && app.source_version && app.source_version !== app.version
          && `Vorher war Version ${app.version} online, aus einem Ordner kam zuletzt Version ${app.source_version}. Änderungen dazwischen fehlen jetzt vielleicht: diff_versions zeigt den Unterschied, rollback_app holt Version ${app.version} zurück.`,
        saved.hint
      ].filter(Boolean).join(' ') || undefined
    };
  },

  /**
   * Rebuild an existing application from its current content
   */
  async rebuild(identifier) {
    const found = appDb.getAppByIdOrSubdomain(identifier);
    if (!found) throw new HttpError(404, `App '${identifier}' nicht gefunden.`);
    return withAppLock(found.id, async () => {
      const result = await this._rebuild(currentApp(found.id));
      contentChanged(found.id);
      return result;
    });
  },

  async _rebuild(app) {
    if (!hasContent(app.id)) throw new HttpError(409, 'Die Dateien dieser App sind nicht mehr da. Lade sie neu hoch.');
    const isDocker = app.type === 'docker';
    const port = isDocker ? await containerPort(app) : undefined;
    appDb.updateApp(app.id, {
      status: isDocker ? 'building' : 'running',
      status_message: null,
      expires_at: this.renewedExpiry(appDb.getAppById(app.id)),
      expired_at: null,
      container_port: port
    });
    await this._runContainer(app.id);

    return {
      success: true,
      message: `App '${app.subdomain}' erfolgreich neu gebaut.`,
      url: this.formatUrl(app.subdomain)
    };
  },

  /**
   * Remove the old container and, for a docker app, build and start one from the current files and settings.
   * The outcome is saved with the app, also when it fails. Returns the saved app.
   */
  async _runContainer(appId) {
    const app = appDb.getAppById(appId);
    if (app.container_id) await dockerService.stopAndRemove(app.container_id);
    if (app.type !== 'docker') return appDb.updateApp(appId, { container_id: null });
    try {
      const container = await dockerService.buildAndRun(appId, path.join(config.appsDir, appId, 'content'), app.container_port, {
        start: app.start_cmd,
        build: app.build_cmd,
        env: parseJson(app.env_vars, null)
      });
      return appDb.updateApp(appId, {
        status: 'running',
        status_message: null,
        container_id: container.containerId,
        internal_host: container.internalHost,
        internal_port: container.internalPort
      });
    } catch (err) {
      appDb.updateApp(appId, { status: 'error', status_message: err.message, container_id: null });
      throw err;
    }
  },

  /**
   * Rollback an application to its previous version
   */
  async rollback(identifier, targetVersion) {
    const found = appDb.getAppByIdOrSubdomain(identifier);
    if (!found) throw new HttpError(404, `App '${identifier}' nicht gefunden.`);
    return withAppLock(found.id, async () => {
      const result = await this._rollback(currentApp(found.id), targetVersion);
      contentChanged(found.id);
      return result;
    });
  },

  async _rollback(app, targetVersion) {
    const appDir = path.join(config.appsDir, app.id);
    const versionsDir = path.join(appDir, 'versions');

    if (!fs.existsSync(versionsDir)) {
      throw new Error('Keine vorherigen Versionen für diese App hinterlegt.');
    }

    let versionToRestore = targetVersion;
    if (!versionToRestore) {
      // Find highest available backup version
      const entries = fs.readdirSync(versionsDir)
        .filter(n => n.startsWith('v'))
        .map(n => parseInt(n.slice(1), 10))
        .filter(n => !isNaN(n) && n < (app.version || 1))
        .sort((a, b) => b - a);

      if (entries.length === 0) {
        throw new Error('Keine frühere Version für ein Rollback vorhanden.');
      }
      versionToRestore = entries[0];
    }

    const restorePath = path.join(versionsDir, `v${versionToRestore}`);
    if (!fs.existsSync(restorePath)) {
      throw new Error(`Version v${versionToRestore} existiert nicht.`);
    }

    if (Number(versionToRestore) === (app.version || 1)) throw new HttpError(400, `Version v${versionToRestore} läuft schon.`);
    const stagingDir = path.join(appDir, `upload-${crypto.randomBytes(4).toString('hex')}`);
    fs.cpSync(restorePath, stagingDir, { recursive: true });
    const type = this.typeOfVersion(app, versionToRestore, stagingDir);
    const port = type === 'docker' ? await containerPort(app) : undefined;

    const saved = await sichereVorher(app, `Vor dem Wechsel auf Version ${versionToRestore}`);

    // The version we are leaving is kept too, so going forward again stays possible
    swapContent(app, stagingDir, () => appDb.updateApp(app.id, {
      version: versionToRestore,
      type,
      status: type === 'docker' ? 'building' : 'running',
      status_message: null,
      expires_at: this.renewedExpiry(appDb.getAppById(app.id)),
      expired_at: null,
      container_port: port
    }));
    await this._runContainer(app.id);

    return {
      success: true,
      message: `Erfolgreich auf Version v${versionToRestore} zurückgesetzt.`,
      version: versionToRestore,
      restoredVersion: versionToRestore,
      url: this.formatUrl(app.subdomain),
      backup: saved.backup,
      hint: saved.hint
    };
  },

  /**
   * Static or docker? A server app shown as static would give away its source code.
   * Versions from before this was recorded: look at the files, unless the current type was chosen by hand.
   */
  typeOfVersion(app, version, dir) {
    const recorded = appDb.listDeployments(app.id).find((d) => d.version === Number(version))?.type;
    if (recorded) return recorded;
    const detected = this.detectType(path.join(config.appsDir, app.id, 'content')) === app.type;
    return detected ? this.detectType(dir) : app.type;
  },

  /** Restart button: container again, or a static page back online. Waits for a build if one is needed. */
  async restart(identifier) {
    const found = appDb.getAppByIdOrSubdomain(identifier);
    if (!found) throw new HttpError(404, 'App nicht gefunden');
    return withAppLock(found.id, async () => {
      const app = currentApp(found.id);
      if (!hasContent(app.id)) throw new HttpError(409, 'Die Dateien dieser App sind nicht mehr da. Lade sie neu hoch.');
      if (app.type === 'docker' && !(await this._startContainer(app))) {
        await this._rebuild(app);
      } else {
        appDb.updateApp(app.id, { status: 'running', status_message: null, expires_at: this.renewedExpiry(appDb.getAppById(app.id)), expired_at: null });
      }
      previews.enqueue(app.id);
    });
  },

  /**
   * Bring an app back online after a restore or a new expiry date. A build that takes minutes
   * runs in the background (status "building"). Problems end up in the status, never as an error.
   */
  async bringOnline(appId) {
    const app = appDb.getAppById(appId);
    const updates = { status: 'running', status_message: null, expired_at: null };
    if (app.type === 'docker') {
      if (!dockerService.isAvailable) {
        updates.status = 'error';
        updates.status_message = 'Docker ist gerade nicht erreichbar. Starte die App neu, sobald Docker wieder läuft.';
      } else if (!(await this._startContainer(app))) {
        updates.status = 'building';
        this.rebuild(appId).catch((err) => console.warn(`[Deployer] Neu bauen von ${app.subdomain} fehlgeschlagen:`, err.message));
      }
    }
    appDb.updateApp(appId, updates);
  },

  /** Start the existing container. false = there is none any more, it has to be built. */
  async _startContainer(app) {
    if (!app.container_id) return false;
    if (!dockerService.isAvailable) throw new Error('Docker ist gerade nicht erreichbar.');
    try {
      await dockerService.restart(app.container_id);
    } catch (err) {
      console.warn(`[Deployer] Container von ${app.subdomain} startet nicht, baue neu:`, err.message);
      return false;
    }
    // Docker picks a new host port on every start
    const endpoint = await dockerService.getContainerEndpoint(app.container_id, app.container_port || app.internal_port);
    if (endpoint) appDb.updateApp(app.id, { internal_host: endpoint.host, internal_port: endpoint.port });
    gesundheit.vergiss(app.id);
    return true;
  },

  deployZip(opts) {
    return this.deploy({ filePath: opts.zipPath, ...opts });
  }
};
