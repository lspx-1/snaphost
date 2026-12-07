import httpProxy from 'http-proxy';
import { dockerService } from './docker.js';
import { appDb } from '../db.js';
import { escapeHtml } from '../utils/html.js';

const proxy = httpProxy.createProxyServer({
  ws: true,
  xfwd: true,
  timeout: 60000,
  proxyTimeout: 60000
});

// Handle proxy errors gracefully
proxy.on('error', (err, req, res) => {
  console.error('[Proxy Error]', err.message);
  if (res && res.writeHead && !res.headersSent) {
    res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`
      <!DOCTYPE html>
      <html lang="de">
      <head><meta charset="utf-8"><title>502 Bad Gateway - SnapHost</title>
      <style>body{font-family:sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;}</style>
      </head>
      <body>
        <div>
          <h1>⏳ App startet oder antwortet nicht</h1>
          <p>Der Container fährt möglicherweise gerade hoch oder ist auf einen Fehler gestoßen.</p>
          <p><small>${escapeHtml(err.code || err.message)}</small></p>
          <p><a href="javascript:location.reload()" style="color:#38bdf8;">Neu laden ↻</a></p>
        </div>
      </body>
      </html>
    `);
  }
});

// Restream body if it was parsed by any middleware upstream
proxy.on('proxyReq', (proxyReq, req) => {
  if (!req.body || (typeof req.body === 'object' && Object.keys(req.body).length === 0)) return;
  const contentType = (req.headers['content-type'] || '').toLowerCase();
  let bodyData;
  if (typeof req.body === 'object' || Array.isArray(req.body)) {
    if (contentType.includes('application/x-www-form-urlencoded')) {
      bodyData = new URLSearchParams(req.body).toString();
    } else {
      bodyData = JSON.stringify(req.body);
    }
  } else if (typeof req.body === 'string') {
    bodyData = req.body;
  }
  if (bodyData) {
    proxyReq.setHeader('Content-Length', Buffer.byteLength(bodyData));
    proxyReq.write(bodyData);
  }
});

// Docker can assign a new host port when a container restarts (restart policy, manual restart).
// Resolve the live endpoint from Docker and cache it briefly instead of trusting the stored port.
const ENDPOINT_TTL_MS = 15000;
const endpointCache = new Map(); // container_id -> { host, port, at }

async function resolveTarget(app) {
  const fallback = { host: app.internal_host || '127.0.0.1', port: app.internal_port || app.container_port || 3000 };
  if (!app.container_id) return fallback;

  const cached = endpointCache.get(app.container_id);
  if (cached && Date.now() - cached.at < ENDPOINT_TTL_MS) return cached;

  try {
    const resolved = await dockerService.getContainerEndpoint(app.container_id, app.container_port || 3000);
    if (resolved) {
      const entry = { ...resolved, at: Date.now() };
      endpointCache.set(app.container_id, entry);
      if (resolved.host !== app.internal_host || resolved.port !== app.internal_port) {
        appDb.updateApp(app.id, { internal_host: resolved.host, internal_port: resolved.port });
      }
      return entry;
    }
  } catch (err) {
    console.warn(`[Proxy] Container-Endpoint für ${app.subdomain} nicht auflösbar:`, err.message);
  }
  return fallback;
}

export const proxyService = {
  /**
   * Forward HTTP request to container
   */
  async proxyHttp(req, res, app) {
    const { host, port } = await resolveTarget(app);
    proxy.web(req, res, {
      target: `http://${host}:${port}`,
      changeOrigin: false,
      headers: {
        'x-forwarded-host': req.headers.host || '',
        'x-forwarded-proto': req.headers['x-forwarded-proto'] || 'http'
      }
    }, (err) => {
      endpointCache.delete(app.container_id);
      proxy.emit('error', err, req, res);
    });
  },

  /**
   * Forward WebSocket upgrade connection to container
   */
  async proxyWs(req, socket, head, app) {
    const { host, port } = await resolveTarget(app);
    proxy.ws(req, socket, head, {
      target: `http://${host}:${port}`,
      changeOrigin: false
    }, () => {
      endpointCache.delete(app.container_id);
      socket.destroy();
    });
  }
};
