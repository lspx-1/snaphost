import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { appDb } from '../db.js';

/**
 * Generate a JWT for the logged-in admin. `epoch` ties the session to the current
 * password: changing the password (or "log out everywhere") invalidates old tokens.
 */
export function generateAdminToken() {
  return jwt.sign({ role: 'admin', epoch: appDb.getSessionEpoch() }, config.jwtSecret, { expiresIn: '30d' });
}

/**
 * Returns the decoded admin session or null. Accepts the session cookie or a
 * `Bearer <jwt>` header (API keys start with `sh_` and are handled separately).
 */
export function verifyAdminSession(req) {
  const header = req.headers.authorization || '';
  const token = req.cookies?.snaphost_token || (header.startsWith('Bearer ') && !header.startsWith('Bearer sh_') ? header.slice(7).trim() : null);
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (decoded.role !== 'admin') return null;
    if ((decoded.epoch || 0) !== appDb.getSessionEpoch()) return null;
    return decoded;
  } catch (_) {
    return null;
  }
}

/**
 * Apps run on sibling subdomains (<slug>.rootDomain), which count as the same
 * "site" for SameSite cookies. A deployed app could therefore send credentialed
 * POSTs to the dashboard. Cookie-authenticated state changes must come from the
 * dashboard's own origin.
 */
export function isCrossOriginMutation(req) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return false;

  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return true;

  const origin = req.headers.origin;
  if (!origin) return false; // non-browser clients (curl, CLI) send no Origin
  try {
    return new URL(origin).host !== req.headers.host;
  } catch (_) {
    return true;
  }
}

/**
 * Middleware: Verify Admin Session (Cookie or Bearer Token) OR API Key
 */
export function requireAuth(req, res, next) {
  // 1. Check API Key header
  const apiKey = req.headers['x-api-key'] || (req.headers.authorization && req.headers.authorization.startsWith('Bearer sh_') ? req.headers.authorization.slice(7).trim() : null);
  if (apiKey) {
    const validKey = appDb.validateApiKey(apiKey);
    if (validKey) {
      req.authType = 'api_key';
      req.apiKey = validKey;
      return next();
    }
  }

  // 2. Check JWT in Cookie or Authorization Header
  const session = verifyAdminSession(req);
  if (session) {
    if (req.cookies?.snaphost_token && isCrossOriginMutation(req)) {
      return res.status(403).json({ ok: false, success: false, error: 'Anfrage von fremder Herkunft blockiert.' });
    }
    req.authType = 'session';
    req.user = session;
    return next();
  }

  // If request is an API request, return 401 JSON
  if (req.path.startsWith('/api/') || req.baseUrl?.startsWith('/api') || req.originalUrl?.startsWith('/api') || req.originalUrl?.startsWith('/mcp') || req.xhr || req.headers.accept?.includes('application/json')) {
    return res.status(401).json({
      ok: false,
      success: false,
      error: 'Unauthorized',
      message: 'Ungültiger oder fehlender Authentifizierungsschlüssel (API Key oder Login erforderlich)'
    });
  }

  // Otherwise redirect to login page
  res.redirect('/login');
}
