import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { appDb } from './db.js';
import { staticService } from './services/static.js';
import { proxyService } from './services/proxy.js';
import { janitor } from './services/janitor.js';
import { systemRouter } from './routes/system.js';
import { dockerService } from './services/docker.js';
import { authRouter } from './routes/auth.js';
import { apiRouter } from './routes/api.js';
import previewsRouter from './routes/previews.js';
import wallpapersRouter from './routes/wallpapers.js';
import bauenRouter from './routes/bauen.js';
import sehenRouter from './routes/sehen.js';
import startRouter from './routes/start.js';
import betriebRouter from './routes/betrieb.js';
import hochladenRouter from './routes/hochladen.js';
import { zuGross } from './services/uploadgrenze.js';
import { previews } from './services/previews.js';
import { besuche } from './services/besuche.js';
import { gesundheit } from './services/gesundheit.js';
import { raeumeAuf, starteWieder } from './services/datentausch.js';
import { requireAuth } from './middleware/auth.js';
import { createHttpHandler } from './mcp.js';
import { sendeFehler } from './utils/fehlerseite.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');

const app = express();

// Behind NPM / Cloudflare: trust the proxy so req.secure (Secure cookie) and req.ip are correct
app.set('trust proxy', config.trustProxy);
app.disable('x-powered-by');

// Standard middlewares (headers only, do not consume body stream before proxying)
app.use(cookieParser());

// Subdomain resolver helper
function resolveSubdomain(hostHeader) {
  if (!hostHeader) return null;
  const host = hostHeader.split(':')[0].toLowerCase().trim();

  // If local testing with .localhost (e.g. app.localhost)
  if (host.endsWith('.localhost')) {
    const sub = host.slice(0, -10);
    return sub || null;
  }

  // If root domain configured
  if (config.rootDomain && config.rootDomain !== 'localhost') {
    const root = config.rootDomain;
    // Check if exactly root domain or admin subdomain
    if (host === root) return null;
    if (config.adminSubdomain && host === `${config.adminSubdomain}.${root}`) return null;

    if (host.endsWith(`.${root}`)) {
      const sub = host.slice(0, -(root.length + 1));
      return sub || null;
    }
  }

  return null;
}

// Basic Auth check for password-protected apps (shared by HTTP and WebSocket upgrade)
function hasValidAppPassword(req, appRecord) {
  if (!appRecord.password) return true;
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Basic ')) return false;

  const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
  const idx = decoded.indexOf(':');
  const pw = idx >= 0 ? decoded.slice(idx + 1) : decoded;

  const given = crypto.createHash('sha256').update(pw).digest();
  const expected = crypto.createHash('sha256').update(String(appRecord.password)).digest();
  return crypto.timingSafeEqual(given, expected);
}

// -------------------------------------------------------------
// Core Request Handler (Routing between Apps and Dashboard)
// -------------------------------------------------------------
app.use(async (req, res, next) => {
  const subdomain = resolveSubdomain(req.headers.host);

  // If request is targeted at a specific App subdomain
  if (subdomain) {
    // Own screenshots: no visit, no password. Always ask, because this also removes the secret header.
    const internal = previews.isInternal(req);
    const appRecord = appDb.getAppBySubdomain(subdomain);

    if (!appRecord) {
      return sendeFehler(req, res, 'weg', subdomain);
    }

    if (appRecord.status === 'expired') {
      return sendeFehler(req, res, 'abgelaufen', subdomain);
    }

    if (appRecord.status === 'stopped') {
      return sendeFehler(req, res, 'aus', subdomain);
    }

    // While an update is built, the old container may still answer. Then the proxy decides.
    if (appRecord.status === 'building' && !appRecord.container_id) {
      return sendeFehler(req, res, 'bau', subdomain);
    }

    if (appRecord.status === 'error') {
      return sendeFehler(req, res, 'kaputt', subdomain); // the reason is only shown in SnapHost
    }

    // Password Protection / Basic Auth
    if (!internal && !hasValidAppPassword(req, appRecord)) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Geschützte Seite", charset="UTF-8"');
      return sendeFehler(req, res, 'passwort', subdomain);
    }

    if (!internal) {
      appDb.touchApp(appRecord.id);
      besuche.zaehle(req, res, appRecord.id);
    }

    if (appRecord.type === 'static') {
      return staticService.serve(req, res, appRecord);
    } else if (appRecord.type === 'docker') {
      return proxyService.proxyHttp(req, res, appRecord);
    }
  }

  // Otherwise, handle as SnapHost Admin / API / Dashboard
  next();
});

// Security headers for the dashboard (apps set their own)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// Serve Admin UI static files. Browsers keep them but ask every time (304 via ETag), Cloudflare never stores them.
app.use(express.static(publicDir, {
  setHeaders: (res, filePath) => {
    if (/\.woff2$/.test(filePath)) res.setHeader('Access-Control-Allow-Origin', '*'); // error pages on app addresses use the same font
    if (/\.(html|js|css)$/.test(filePath)) res.setHeader('Cache-Control', 'private, no-cache');
    // Backgrounds carry a version in their address and never change under it
    else if (/\.(avif|webp)$/.test(filePath) && res.req.query.v) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  }
}));

// Body parsers for SnapHost Dashboard & Management API (placed AFTER subdomain proxy)
// Held in memory and read before the login check, so this does not grow with the upload limit
app.use(express.json({ limit: '250mb' }));
app.use(express.urlencoded({ extended: true, limit: '250mb' }));

// Auto-Deploy & laufende Version (aufgerufen von .github/workflows/deploy.yml)
app.use('/api/system', systemRouter);

// Routes for Dashboard and API
app.use('/auth', authRouter);
app.use('/api', previewsRouter);
app.use('/api', wallpapersRouter);
app.use('/api', bauenRouter);
app.use('/api', sehenRouter);
app.use('/api', startRouter);
app.use('/api', betriebRouter);
app.use('/api', hochladenRouter);
app.use('/api', apiRouter);

// MCP-Endpunkt (Model Context Protocol) für KI-Clients: Tools rufen die REST-API per Loopback auf
const loopbackHost = ['0.0.0.0', '::', ''].includes(config.host) ? '127.0.0.1' : config.host;
const mcpHandler = createHttpHandler({
  apiBaseUrl: `http://${loopbackHost.includes(':') ? `[${loopbackHost}]` : loopbackHost}:${config.port}`
});
app.post('/mcp', requireAuth, mcpHandler);
app.all('/mcp', (req, res) => res.set('Allow', 'POST').status(405).json({ error: 'Nur POST wird unterstützt (zustandsloser MCP-Server).' }));

// Helper to resolve admin/server URL vs apps root domain
function getServerUrls() {
  const isLocal = config.rootDomain === 'localhost';
  const adminHost = isLocal
    ? `localhost:${config.port}`
    : (config.adminSubdomain ? `${config.adminSubdomain}.${config.rootDomain}` : config.rootDomain);
  const serverUrl = isLocal ? `http://${adminHost}` : `https://${adminHost}`;
  const appsRoot = isLocal ? `localhost:${config.port}` : config.rootDomain;
  return { adminHost, serverUrl, appsRoot };
}

// Dynamic CLI Script & Prompt Download Endpoints
app.get(['/DEPLOY.md', '/deploy.md', '/AI-DEPLOY.md', '/ai-deploy.md'], (req, res) => {
  const { adminHost, serverUrl, appsRoot } = getServerUrls();
  let content = fs.readFileSync(path.join(rootDir, 'DEPLOY.md'), 'utf-8');

  // Replace apps root domain for sites, server URL for API/dashboard endpoints
  content = content.replace(/<slug>\.DEINE_SNAPHOST_DOMAIN/g, `<slug>.${appsRoot}`);
  content = content.replace(/https:\/\/DEINE_SNAPHOST_DOMAIN/g, serverUrl);
  content = content.replace(/DEINE_SNAPHOST_DOMAIN/g, adminHost);

  // DEIN_API_KEY stays: only hashes of the keys are stored, the settings page fills in a freshly created one
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="DEPLOY.md"');
  res.send(content);
});

app.get(['/DEPLOY-CLI.md', '/deploy-cli.md', '/CLI.md'], (req, res) => {
  const { adminHost, serverUrl, appsRoot } = getServerUrls();
  const filePath = path.join(rootDir, 'DEPLOY-CLI.md');
  let content = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : '';

  content = content.replace(/<slug>\.DEINE_SNAPHOST_DOMAIN/g, `<slug>.${appsRoot}`);
  content = content.replace(/https:\/\/DEINE_SNAPHOST_DOMAIN/g, serverUrl);
  content = content.replace(/DEINE_SNAPHOST_DOMAIN/g, adminHost);

  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="DEPLOY-CLI.md"');
  res.send(content);
});

app.get('/deploy.ps1', (req, res) => {
  const { serverUrl } = getServerUrls();
  const scriptPath = path.join(rootDir, 'src', 'scripts', 'deploy.ps1');
  const script = fs.readFileSync(scriptPath, 'utf-8').replace(/\{\{SERVER_URL\}\}/g, serverUrl);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="deploy.ps1"');
  res.send(script);
});

app.get('/deploy.sh', (req, res) => {
  const { serverUrl } = getServerUrls();
  const scriptPath = path.join(rootDir, 'src', 'scripts', 'deploy.sh');
  const script = fs.readFileSync(scriptPath, 'utf-8').replace(/\{\{SERVER_URL\}\}/g, serverUrl);
  res.setHeader('Content-Type', 'text/x-sh; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="deploy.sh"');
  res.send(script);
});

// Serve dashboard on root
app.get('/', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

// 404 fallback for admin
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, success: false, error: 'Endpoint nicht gefunden' });
  }
  res.sendFile(path.join(publicDir, 'index.html'));
});

// Errors before a route runs (broken JSON, upload too large): readable for the dashboard and agents
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : err.status || err.statusCode || (err.name === 'MulterError' || err instanceof URIError ? 400 : 500);
  if (status >= 500) console.error('[Server]', err);
  const error = err.code === 'LIMIT_FILE_SIZE' ? zuGross()
    : status === 413 ? 'Die Anfrage ist zu groß (höchstens 250 MB).'
    : status >= 500 ? 'Unerwarteter Fehler auf dem Server.' : err.type === 'entity.parse.failed' ? 'Die Anfrage enthält kein gültiges JSON.' : err.message;
  res.status(status).json({ ok: false, success: false, error });
});

// -------------------------------------------------------------
// HTTP Server & WebSocket Upgrade Handler
// -------------------------------------------------------------
const server = http.createServer(app);

server.on('upgrade', (req, socket, head) => {
  // Without a listener, a visitor who drops the connection would end the whole process
  socket.on('error', () => socket.destroy());

  const subdomain = resolveSubdomain(req.headers.host);
  if (!subdomain) {
    socket.destroy();
    return;
  }

  const internal = previews.isInternal(req);
  const appRecord = appDb.getAppBySubdomain(subdomain);
  if (appRecord && appRecord.type === 'docker' && appRecord.status === 'running') {
    if (!internal && !hasValidAppPassword(req, appRecord)) {
      socket.write(
        'HTTP/1.1 401 Unauthorized\r\n' +
        'WWW-Authenticate: Basic realm="Geschützte Seite", charset="UTF-8"\r\n' +
        'Connection: close\r\n' +
        'Content-Length: 0\r\n\r\n'
      );
      socket.destroy();
      return;
    }
    proxyService.proxyWs(req, socket, head, appRecord);
  } else {
    socket.destroy();
  }
});

// -------------------------------------------------------------
// Start Server & Background Services
// -------------------------------------------------------------
raeumeAuf(); // data folders that were being swapped when SnapHost stopped

server.listen(config.port, config.host, () => {
  console.log(`
┌─────────────────────────────────────────────────────────────┐
│  ⚡ SnapHost Server läuft auf Port ${config.port}                     │
├─────────────────────────────────────────────────────────────┤
│  • Root Domain:       ${config.rootDomain.padEnd(36)} │
│  • Admin Subdomain:   ${config.adminSubdomain.padEnd(36)} │
│  • Lokale URL:        http://localhost:${config.port.toString().padEnd(27)} │
│  • Docker Status:     ${(dockerService.isAvailable ? 'Aktiv (Verbunden)' : 'Inaktiv (Nur Statisch)').padEnd(36)} │
└─────────────────────────────────────────────────────────────┘
  `);

  // A build cannot survive a restart of SnapHost
  for (const app of appDb.listApps().filter((a) => a.status === 'building')) {
    appDb.updateApp(app.id, { status: 'error', status_message: 'SnapHost wurde während des Bauens neu gestartet. Bitte neu bauen.' });
  }

  // Start TTL janitor and screenshots
  janitor.start();
  previews.start();
  besuche.start();
  gesundheit.start();
  starteWieder().catch((err) => console.error('[Sicherung]', err.message));
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n[SnapHost] Fahre Server herunter...');
  janitor.stop();
  server.close(() => {
    process.exit(0);
  });
});

// systemctl stop/restart: end through process.exit, so that the last visits are saved
process.on('SIGTERM', () => process.exit(0));

export { app, server };
export default app;
