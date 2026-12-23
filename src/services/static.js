import fs from 'fs';
import path from 'path';
import mime from 'mime-types';
import { config } from '../config.js';
import { sendeFehler } from '../utils/fehlerseite.js';

export const staticService = {
  /**
   * Determine the root content folder of the app
   * (Checks if files are nested in dist/, build/, public/ or at root)
   */
  getContentRoot(appId) {
    return this.rootIn(path.join(config.appsDir, appId, 'content'));
  },

  /** The same for any folder with the files of an app, e.g. an older version. */
  rootIn(baseDir) {
    if (!fs.existsSync(baseDir)) return null;

    // Check if index.html is directly in root
    if (fs.existsSync(path.join(baseDir, 'index.html'))) {
      return baseDir;
    }

    // Check common build subdirectories
    for (const sub of ['dist', 'build', 'out', 'public']) {
      const candidate = path.join(baseDir, sub);
      if (fs.existsSync(path.join(candidate, 'index.html'))) {
        return candidate;
      }
    }

    // Check if there is only one single subfolder in content/ (e.g. zipped folder)
    const entries = fs.readdirSync(baseDir, { withFileTypes: true });
    if (entries.length === 1 && entries[0].isDirectory()) {
      const singleSub = path.join(baseDir, entries[0].name);
      if (fs.existsSync(path.join(singleSub, 'index.html'))) {
        return singleSub;
      }
    }

    return baseDir;
  },

  /** Is there a file for this path? If not, visitors get the index.html of the root instead, also with status 200. */
  hasPage(appId, reqPath) {
    const root = this.getContentRoot(appId);
    let file;
    try { file = path.normalize(path.join(root, decodeURIComponent(reqPath))); } catch { return false; }
    if (!file.startsWith(root)) return false;
    return [file, path.join(file, 'index.html')].some((f) => fs.existsSync(f) && fs.statSync(f).isFile());
  },

  /**
   * Serve a file for an HTTP request
   */
  serve(req, res, app) {
    const root = this.getContentRoot(app.id);
    if (!root || !fs.existsSync(root)) {
      return sendeFehler(req, res, 'leer', app.subdomain);
    }

    // Parse requested path and sanitize
    let reqPath = decodeURIComponent(req.path);
    if (reqPath.endsWith('/')) {
      reqPath += 'index.html';
    }

    // Never serve dotfiles/dot-directories (.env, .git, ...). Only /.well-known is allowed.
    const hasHiddenSegment = reqPath
      .split(/[\\/]+/)
      .some((seg) => seg.startsWith('.') && seg !== '.well-known' && seg !== '.' && seg !== '..');
    if (hasHiddenSegment) {
      return sendeFehler(req, res, 'pfad', app.subdomain);
    }

    let filePath = path.normalize(path.join(root, reqPath));

    // Security check: Prevent directory traversal
    if (!filePath.startsWith(root)) {
      return res.status(403).send('Forbidden: Path Traversal');
    }

    // If file exists and is a file
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const contentType = mime.lookup(filePath) || 'application/octet-stream';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=300'); // 5 min cache
      const stream = fs.createReadStream(filePath);
      return stream.pipe(res);
    }

    // If directory was requested, try index.html inside it
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      const indexFile = path.join(filePath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return fs.createReadStream(indexFile).pipe(res);
      }
    }

    // SPA Fallback: If not found, serve index.html from root if it exists
    const rootIndex = path.join(root, 'index.html');
    if (fs.existsSync(rootIndex)) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return fs.createReadStream(rootIndex).pipe(res);
    }

    // 404
    sendeFehler(req, res, req.path === '/' ? 'leer' : 'pfad', app.subdomain);
  }
};
