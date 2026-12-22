import express from 'express';
import { appDb } from '../db.js';
import { generateAdminToken, verifyAdminSession, isCrossOriginMutation } from '../middleware/auth.js';

export const authRouter = express.Router();

// Simple in-memory brute-force protection: 8 failed attempts per IP per 15 minutes
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;
const failedLogins = new Map();

function clientIp(req) {
  return (req.headers['cf-connecting-ip'] || req.ip || '').toString();
}

function isLockedOut(ip) {
  const entry = failedLogins.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.first > LOGIN_WINDOW_MS) {
    failedLogins.delete(ip);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILURES;
}

function recordFailure(ip) {
  const entry = failedLogins.get(ip);
  if (!entry || Date.now() - entry.first > LOGIN_WINDOW_MS) {
    failedLogins.set(ip, { count: 1, first: Date.now() });
  } else {
    entry.count++;
  }
  // Keep the map bounded
  if (failedLogins.size > 10000) failedLogins.delete(failedLogins.keys().next().value);
}

// HTTPS seen by NPM (X-Forwarded-Proto) or by Cloudflare (CF-Visitor, if CF talks HTTP to the origin)
function isHttps(req) {
  return req.secure || /"scheme"\s*:\s*"https"/.test(req.headers['cf-visitor'] || '');
}

function cookieOptions(req) {
  return {
    httpOnly: true,
    secure: isHttps(req),
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000 // 30 days
  };
}

// Block credentialed requests from other origins (e.g. a deployed app on a sibling subdomain)
authRouter.use((req, res, next) => {
  if (isCrossOriginMutation(req)) {
    return res.status(403).json({ success: false, error: 'Anfrage von fremder Herkunft blockiert.' });
  }
  next();
});

// Admin Login
authRouter.post('/login', (req, res) => {
  const ip = clientIp(req);
  if (isLockedOut(ip)) {
    return res.status(429).json({
      success: false,
      error: 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.'
    });
  }

  const { password } = req.body || {};
  if (!password || !appDb.verifyAdminPassword(password)) {
    recordFailure(ip);
    return res.status(401).json({
      success: false,
      error: 'Das Passwort stimmt nicht.'
    });
  }

  failedLogins.delete(ip);
  const token = generateAdminToken();
  res.cookie('snaphost_token', token, cookieOptions(req));

  return res.json({
    success: true,
    token,
    message: 'Erfolgreich angemeldet'
  });
});

// Admin Logout
authRouter.post('/logout', (req, res) => {
  res.clearCookie('snaphost_token');
  res.json({ success: true, message: 'Erfolgreich abgemeldet' });
});

// Check Session Status
authRouter.get('/me', (req, res) => {
  const session = verifyAdminSession(req);
  res.json(session ? { authenticated: true, role: 'admin' } : { authenticated: false });
});

// Admin Change Password (logs out all other sessions, then issues a fresh cookie)
authRouter.post('/change-password', (req, res) => {
  if (!verifyAdminSession(req)) {
    return res.status(401).json({ success: false, error: 'Nicht angemeldet.' });
  }

  const ip = clientIp(req);
  if (isLockedOut(ip)) {
    return res.status(429).json({ success: false, error: 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.' });
  }

  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !appDb.verifyAdminPassword(currentPassword)) {
    recordFailure(ip);
    return res.status(400).json({ success: false, error: 'Das aktuelle Passwort stimmt nicht.' });
  }

  try {
    appDb.setAdminPassword(newPassword);
    res.cookie('snaphost_token', generateAdminToken(), cookieOptions(req));
    return res.json({ success: true, message: 'Passwort geändert. Andere Geräte wurden abgemeldet.' });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});
