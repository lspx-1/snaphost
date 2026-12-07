import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import AdmZip from 'adm-zip';
import { config } from '../config.js';
import { appDb } from '../db.js';
import { generateSlug, sanitizeSubdomain, extractBaseSlug, resolveUniqueSlug } from '../utils/slug.js';
import { parseEnvVars } from '../utils/env.js';
import { dockerService } from './docker.js';

function normalizeType(type) {
  return type === 'node' || type === 'nodejs' || type === 'container' ? 'docker' : type;
}

function readManifest(contentDir, label) {
  const manifestPath = path.join(contentDir, 'deploy.json');
  if (!fs.existsSync(manifestPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  } catch (err) {
    console.warn(`[Deployer] Ungültiges deploy.json in ${label}:`, err.message);
    return {};
  }
}

function parsePort(value) {
  const port = parseInt(value, 10);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
}

/**
 * Write the upload (raw HTML, single .html file or ZIP) into destDir.
 * Rejects ZIP bombs before anything is extracted. Returns { isHtmlDirect, sizeBytes }.
 */
function writeUpload({ filePath, originalFilename = '', rawHtml }, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const lower = originalFilename.toLowerCase();

  if (rawHtml && typeof rawHtml === 'string') {
    fs.writeFileSync(path.join(destDir, 'index.html'), rawHtml, 'utf-8');
    return { isHtmlDirect: true, sizeBytes: Buffer.byteLength(rawHtml, 'utf-8') };
  }

  if (!filePath) throw new Error('Keine Datei oder HTML-Inhalt zum Bereitstellen übergeben.');
  const sizeBytes = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;

  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    fs.copyFileSync(filePath, path.join(destDir, 'index.html'));
    return { isHtmlDirect: true, sizeBytes };
  }

  let zip;
  try {
    zip = new AdmZip(filePath);
  } catch (err) {
    throw new Error(`Fehler beim Entpacken der ZIP-Datei: ${err.message}`);
  }

  const totalUncompressed = zip.getEntries().reduce((sum, e) => sum + (e.header?.size || 0), 0);
  if (totalUncompressed > config.maxExtractedSizeBytes) {
    throw new Error(`Das entpackte Archiv wäre ${Math.round(totalUncompressed / 1024 / 1024)} MB groß (Grenze: ${Math.round(config.maxExtractedSizeBytes / 1024 / 1024)} MB).`);
  }

  try {
    zip.extractAllTo(destDir, true);
  } catch (err) {
    throw new Error(`Fehler beim Entpacken der ZIP-Datei: ${err.message}`);
  }
  return { isHtmlDirect: false, sizeBytes };
}

// Replace dir `target` with the contents of `source` (both inside the same app folder)
function replaceDir(target, source) {
  fs.rmSync(target, { recursive: true, force: true });
  fs.renameSync(source, target);
}

// Copy `contentDir` to versions/v{N}, replacing an older copy of the same version
function backupContent(appDir, version) {
  const contentDir = path.join(appDir, 'content');
  if (!fs.existsSync(contentDir)) return null;
  const versionsDir = path.join(appDir, 'versions');
  fs.mkdirSync(versionsDir, { recursive: true });
  const backupDir = path.join(versionsDir, `v${version}`);
  fs.rmSync(backupDir, { recursive: true, force: true });
  fs.cpSync(contentDir, backupDir, { recursive: true });
  return backupDir;
}

function restoreContent(appDir, backupDir) {
  if (!backupDir || !fs.existsSync(backupDir)) return;
  const contentDir = path.join(appDir, 'content');
  fs.rmSync(contentDir, { recursive: true, force: true });
  fs.cpSync(backupDir, contentDir, { recursive: true });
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

    return new Date(Date.now() + ms).toISOString();
  },

  /**
   * Auto-detect if app is static or docker
   */
  detectType(contentDir) {
    if (fs.existsSync(path.join(contentDir, 'Dockerfile'))) return 'docker';
    if (fs.existsSync(path.join(contentDir, 'package.json'))) return 'docker';
    if (fs.existsSync(path.join(contentDir, 'server.js')) || fs.existsSync(path.join(contentDir, 'app.js'))) return 'docker';
    return 'static';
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
   * Next free version number. Uses the deployment history so a rollback followed
   * by an update never reuses an existing version number.
   */
  nextVersion(app) {
    const highest = appDb.listDeployments(app.id).reduce((max, d) => Math.max(max, d.version || 0), 0);
    return Math.max(highest, app.version || 1) + 1;
  },

  /**
   * Build and start the container for an app. If the build fails while an older
   * container is still serving, that container keeps running and the app stays
   * online; the error is kept in status_message.
   */
  async startContainer(app, contentDir, options) {
    try {
      const info = await dockerService.buildAndRun(app.id, contentDir, options.containerPort, {
        start: options.start,
        build: options.build,
        env: options.env
      });
      return {
        ok: true,
        updates: {
          status: 'running',
          status_message: null,
          container_id: info.containerId,
          internal_host: info.internalHost,
          internal_port: info.internalPort,
          container_port: info.containerPort
        }
      };
    } catch (err) {
      const oldStillRunning = app.container_id && (await dockerService.getStatus(app.container_id)) === 'running';
      return {
        ok: false,
        error: err,
        oldStillRunning,
        updates: oldStillRunning
          ? { status: 'running', status_message: `Letzter Build fehlgeschlagen, die vorherige Version läuft weiter.\n${err.message}` }
          : { status: 'error', status_message: err.message }
      };
    }
  },

  /**
   * Deploy or Update an Application
   */
  async deploy({ filePath, originalFilename = '', rawHtml, customSubdomain, ttl, requestedType, title, internalPort, password, spa }) {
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
        spa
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

    let upload;
    try {
      upload = writeUpload({ filePath, originalFilename, rawHtml }, contentDir);
    } catch (err) {
      fs.rmSync(appDir, { recursive: true, force: true });
      throw err;
    }

    const manifest = readManifest(contentDir, appId);

    let appType = upload.isHtmlDirect ? 'static' : normalizeType(requestedType || manifest.type);
    if (!appType || appType === 'auto') {
      appType = this.detectType(contentDir);
    }

    const resolvedTtl = ttl || manifest.ttl || config.defaultTtl;
    const expiresAt = this.calculateExpiresAt(resolvedTtl);
    const containerPort = parsePort(internalPort) || parsePort(manifest.port) || 3000;
    const startCmd = manifest.start || null;
    const buildCmd = manifest.build || null;
    const envVars = parseEnvVars(manifest.env);
    const resolvedSpa = (spa !== undefined ? (spa === true || spa === 'true' || spa === 1) : manifest.spa) ?? false;
    const resolvedPassword = (password !== undefined && password !== '') ? password : (manifest.password || null);

    const appRecord = appDb.createApp({
      id: appId,
      subdomain: finalSubdomain,
      type: appType,
      status: 'building',
      title: title || manifest.name || finalSubdomain,
      container_id: null,
      internal_port: containerPort,
      container_port: containerPort,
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
      meta: { version: 1 }
    });
    appDb.recordDeployment(appId, 1, upload.sizeBytes);

    if (appType === 'docker') {
      console.log(`[Deployer] Erstelle Docker-Container für ${finalSubdomain}...`);
      const result = await this.startContainer(appRecord, contentDir, { containerPort, start: startCmd, build: buildCmd, env: envVars });
      appDb.updateApp(appId, result.updates);
      if (!result.ok) {
        console.error(`[Deployer] Docker Build fehlgeschlagen für ${appId}:`, result.error.message);
        throw result.error;
      }
    } else {
      appDb.updateApp(appId, { status: 'running', status_message: null });
    }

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
      ttl: resolvedTtl
    };
  },

  /**
   * Update an existing deployment with new code (keeps versions for rollback).
   * The new upload is unpacked into a staging folder first: a broken ZIP or a failed
   * build never leaves the app empty or without its previous version.
   */
  async updateExistingApp(app, { filePath, originalFilename = '', rawHtml, ttl, requestedType, title, internalPort, password, spa }) {
    const appId = app.id;
    const appDir = path.join(config.appsDir, appId);
    const contentDir = path.join(appDir, 'content');
    const stagingDir = path.join(appDir, `.staging-${crypto.randomBytes(4).toString('hex')}`);
    const currentVersion = app.version || 1;
    const nextVersion = this.nextVersion(app);

    // 1. Unpack into staging (nothing live is touched yet)
    let upload;
    try {
      upload = writeUpload({ filePath, originalFilename, rawHtml }, stagingDir);
    } catch (err) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
      throw err;
    }

    const manifest = readManifest(stagingDir, `Update für ${appId}`);

    let appType;
    if (upload.isHtmlDirect) appType = 'static';
    else if (requestedType && requestedType !== 'auto') appType = normalizeType(requestedType);
    else if (manifest.type) appType = normalizeType(manifest.type);
    else appType = this.detectType(stagingDir);

    // 2. Back up the live version, then swap in the new content
    const backupDir = backupContent(appDir, currentVersion);
    replaceDir(contentDir, stagingDir);

    const updates = { type: appType, version: nextVersion };

    if (title || manifest.name) updates.title = title || manifest.name;
    const newPort = parsePort(internalPort) || parsePort(manifest.port);
    if (newPort) updates.container_port = newPort;
    if (ttl || manifest.ttl) {
      const resolvedTtl = ttl || manifest.ttl;
      updates.ttl = resolvedTtl;
      updates.expires_at = this.calculateExpiresAt(resolvedTtl);
    }
    if (manifest.start !== undefined) updates.start_cmd = manifest.start;
    if (manifest.build !== undefined) updates.build_cmd = manifest.build;
    if (manifest.env !== undefined) updates.env_vars = parseEnvVars(manifest.env);
    if (spa !== undefined) updates.spa = (spa === true || spa === 'true' || spa === 1);
    else if (manifest.spa !== undefined) updates.spa = manifest.spa;

    if (password !== undefined && password !== '') updates.password = password;
    else if (manifest.password !== undefined) updates.password = manifest.password;

    // 3. Start the new version
    if (appType === 'docker') {
      const result = await this.startContainer(app, contentDir, {
        containerPort: updates.container_port || app.container_port || 3000,
        start: updates.start_cmd !== undefined ? updates.start_cmd : app.start_cmd,
        build: updates.build_cmd !== undefined ? updates.build_cmd : app.build_cmd,
        env: updates.env_vars !== undefined ? updates.env_vars : parseEnvVars(app.env_vars)
      });

      if (!result.ok) {
        // Put the previous code back so content/ matches what is actually running
        restoreContent(appDir, backupDir);
        appDb.updateApp(appId, result.updates);
        throw result.error;
      }
      Object.assign(updates, result.updates);
    } else {
      if (app.type === 'docker' && app.container_id) {
        await dockerService.stopAndRemove(app.container_id);
        updates.container_id = null;
      }
      updates.status = 'running';
      updates.status_message = null;
    }

    appDb.recordDeployment(appId, nextVersion, upload.sizeBytes);
    const updated = appDb.updateApp(appId, updates);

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
      ttl: updated.ttl
    };
  },

  /**
   * Rebuild an existing application from its current content
   */
  async rebuild(identifier) {
    const app = appDb.getAppByIdOrSubdomain(identifier);
    if (!app) throw new Error(`App '${identifier}' nicht gefunden.`);

    const contentDir = path.join(config.appsDir, app.id, 'content');

    if (app.type === 'docker') {
      const result = await this.startContainer(app, contentDir, {
        containerPort: app.container_port || 3000,
        start: app.start_cmd,
        build: app.build_cmd,
        env: parseEnvVars(app.env_vars)
      });
      appDb.updateApp(app.id, result.updates);
      if (!result.ok) throw result.error;
    } else {
      appDb.updateApp(app.id, { status: 'running', status_message: null });
    }

    return {
      success: true,
      message: `App '${app.subdomain}' erfolgreich neu gebaut.`,
      url: this.formatUrl(app.subdomain)
    };
  },

  /**
   * Rollback an application to an earlier version. The current version is saved
   * first, so rolling back never loses code and can itself be undone.
   */
  async rollback(identifier, targetVersion) {
    const app = appDb.getAppByIdOrSubdomain(identifier);
    if (!app) throw new Error(`App '${identifier}' nicht gefunden.`);

    const appDir = path.join(config.appsDir, app.id);
    const contentDir = path.join(appDir, 'content');
    const versionsDir = path.join(appDir, 'versions');
    const currentVersion = app.version || 1;

    if (!fs.existsSync(versionsDir)) {
      throw new Error('Keine vorherigen Versionen für diese App hinterlegt.');
    }

    let versionToRestore = targetVersion;
    if (!versionToRestore) {
      // Highest saved version below the current one
      const entries = fs.readdirSync(versionsDir)
        .filter(n => n.startsWith('v'))
        .map(n => parseInt(n.slice(1), 10))
        .filter(n => !isNaN(n) && n < currentVersion)
        .sort((a, b) => b - a);

      if (entries.length === 0) {
        throw new Error('Keine frühere Version für ein Rollback vorhanden.');
      }
      versionToRestore = entries[0];
    }

    if (versionToRestore === currentVersion) {
      throw new Error(`Version v${versionToRestore} ist bereits aktiv.`);
    }

    const restorePath = path.join(versionsDir, `v${versionToRestore}`);
    if (!fs.existsSync(restorePath)) {
      throw new Error(`Version v${versionToRestore} existiert nicht.`);
    }

    // Save the current version, then restore the requested one
    const backupDir = backupContent(appDir, currentVersion);
    fs.rmSync(contentDir, { recursive: true, force: true });
    fs.cpSync(restorePath, contentDir, { recursive: true });

    if (app.type === 'docker') {
      const result = await this.startContainer(app, contentDir, {
        containerPort: app.container_port || 3000,
        start: app.start_cmd,
        build: app.build_cmd,
        env: parseEnvVars(app.env_vars)
      });
      if (!result.ok) {
        restoreContent(appDir, backupDir);
        appDb.updateApp(app.id, result.updates);
        throw result.error;
      }
      appDb.updateApp(app.id, { ...result.updates, version: versionToRestore });
    } else {
      appDb.updateApp(app.id, {
        version: versionToRestore,
        status: 'running',
        status_message: null
      });
    }

    return {
      success: true,
      message: `Erfolgreich auf Version v${versionToRestore} zurückgesetzt.`,
      version: versionToRestore,
      restoredVersion: versionToRestore,
      url: this.formatUrl(app.subdomain)
    };
  },

  deployZip(opts) {
    return this.deploy({ filePath: opts.zipPath, ...opts });
  }
};
