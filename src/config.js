import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const megabytes = (value, standard) => { const n = Number(value ?? ''); return (value && n >= 0 ? n : standard) * 1024 * 1024; };

export const config = {
  // Server Port & Host
  port: parseInt(process.env.PORT || '3000', 10),
  host: process.env.HOST || '0.0.0.0',

  // Domain Configuration
  // e.g. "apps.deinedomain.de" or "deinedomain.de" or "localhost"
  rootDomain: (process.env.ROOT_DOMAIN || 'localhost').toLowerCase().trim(),
  adminSubdomain: (process.env.ADMIN_SUBDOMAIN || 'admin').toLowerCase().trim(),

  // Authentication
  adminPassword: process.env.ADMIN_PASSWORD || 'admin123',
  jwtSecret: process.env.JWT_SECRET || 'snaphost-super-secret-key-change-me-in-production',

  // Hinter einem Reverse-Proxy (NPM/Cloudflare): Anzahl vertrauenswürdiger Proxy-Hops für req.ip / req.secure
  trustProxy: parseInt(process.env.TRUST_PROXY || '1', 10),

  // Storage
  dataDir: path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data')),
  appsDir: path.resolve(process.env.DATA_DIR ? path.join(process.env.DATA_DIR, 'apps') : path.join(rootDir, 'data', 'apps')),
  dbPath: path.resolve(process.env.DATA_DIR ? path.join(process.env.DATA_DIR, 'snaphost.db') : path.join(rootDir, 'data', 'snaphost.db')),

  // Docker
  dockerSocket: process.env.DOCKER_SOCKET || (process.platform === 'win32' ? '//./pipe/docker_engine' : '/var/run/docker.sock'),
  dockerNetwork: process.env.DOCKER_NETWORK || 'snaphost-net',
  dockerMemoryLimit: parseInt(process.env.DOCKER_MEMORY_LIMIT_MB || '512', 10) * 1024 * 1024, // 512 MB default

  // Janitor / TTL
  cleanupIntervalMs: parseInt(process.env.CLEANUP_INTERVAL_MS || '60000', 10), // 1 min
  defaultTtl: process.env.DEFAULT_TTL || '24h',
  trashDays: Math.max(1, parseInt(process.env.TRASH_DAYS || '14', 10) || 14), // Papierkorb wird danach endgültig geleert

  // Vorschaubilder (Chrome lokal oder, wenn keins da ist, als Docker-Container)
  previewsDir: path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data'), 'previews'),
  previewsEnabled: !/^(off|0|false|no|aus)$/i.test((process.env.PREVIEWS || '').trim()),
  previewConcurrency: Math.min(4, Math.max(1, parseInt(process.env.PREVIEW_CONCURRENCY || '2', 10) || 2)),
  previewTimeoutMs: Math.max(10, parseInt(process.env.PREVIEW_TIMEOUT_S || '90', 10) || 90) * 1000, // Obergrenze je Projekt
  previewMemoryLimit: Math.max(512, parseInt(process.env.PREVIEW_MEMORY_MB || '1024', 10) || 1024) * 1024 * 1024,
  // Leer: SnapHost baut sich aus chromedp/headless-shell selbst ein kleines Image mit Schriften
  previewImage: (process.env.PREVIEW_IMAGE || '').trim(),
  chromePath: (process.env.CHROME_PATH || '').trim(),

  // Eigene Hintergründe der Startseite
  wallpapersDir: path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data'), 'waende'),

  // Datensicherungen von /data (automatisch vor Updates, Zurückholen und Leeren)
  backupAutoBytes: megabytes(process.env.BACKUP_AUTO_MAX_MB, 500), // eine automatische
  backupMaxBytes: megabytes(process.env.BACKUP_MAX_MB, 2048), // eine von Hand
  backupTotalBytes: megabytes(process.env.BACKUP_TOTAL_MB, 10240), // alle zusammen
  backupKeepFreeBytes: megabytes(process.env.BACKUP_KEEP_FREE_MB, 2048), // so viel bleibt auf der Platte frei

  // Limits
  maxUploadSizeMb: parseInt(process.env.MAX_UPLOAD_SIZE_MB, 10) || 1024 // Startwert, änderbar in den Einstellungen (services/uploadgrenze.js)
};
