import httpProxy from 'http-proxy';
import { dockerService } from './docker.js';
import { appDb } from '../db.js';
import { sendeFehler } from '../utils/fehlerseite.js';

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
    const app = req.snapSlug && appDb.getAppBySubdomain(req.snapSlug);
    sendeFehler(req, res, app?.status === 'building' ? 'bau' : 'stumm', req.snapSlug || '');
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

export const proxyService = {
  /**
   * Forward HTTP request to container
   */
  async proxyHttp(req, res, app) {
    let targetHost = app.internal_host || '127.0.0.1';
    let targetPort = app.internal_port || 3000;

    // Dynamically resolve container host/port if unrouted container name or placeholder
    if ((targetHost.startsWith('snaphost-') || (targetHost === '127.0.0.1' && targetPort === 3000)) && app.container_id) {
      try {
        const resolved = await dockerService.getContainerEndpoint(app.container_id, targetPort);
        if (resolved) {
          targetHost = resolved.host;
          targetPort = resolved.port;
          appDb.updateApp(app.id, { internal_host: targetHost, internal_port: targetPort });
        }
      } catch (err) {
        console.warn(`[Proxy] Konnte Container-Endpoint für ${app.subdomain} nicht dynamisch auflösen:`, err.message);
      }
    }

    const target = `http://${targetHost}:${targetPort}`;
    req.snapSlug = app.subdomain; // for the error page

    proxy.web(req, res, {
      target,
      changeOrigin: false,
      headers: {
        'x-forwarded-host': req.headers.host || '',
        'x-forwarded-proto': req.headers['x-forwarded-proto'] || 'http'
      }
    });
  },

  /**
   * Forward WebSocket upgrade connection to container
   */
  async proxyWs(req, socket, head, app) {
    let targetHost = app.internal_host || '127.0.0.1';
    let targetPort = app.internal_port || 3000;

    if ((targetHost.startsWith('snaphost-') || (targetHost === '127.0.0.1' && targetPort === 3000)) && app.container_id) {
      try {
        const resolved = await dockerService.getContainerEndpoint(app.container_id, targetPort);
        if (resolved) {
          targetHost = resolved.host;
          targetPort = resolved.port;
          appDb.updateApp(app.id, { internal_host: targetHost, internal_port: targetPort });
        }
      } catch (_) {}
    }

    const target = `http://${targetHost}:${targetPort}`;

    proxy.ws(req, socket, head, {
      target,
      changeOrigin: false
    });
  }
};
