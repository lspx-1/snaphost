import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const dataDir = path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data'));

// Bekannte Platzhalter: wer sie nicht ersetzt, bekommt ein zufälliges, pro Installation gespeichertes Geheimnis.
const PLACEHOLDER_SECRETS = new Set([
  '',
  'snaphost-super-secret-key-change-me-in-production',
  'super-geheimer-zufalls-schluessel-mindestens-32-zeichen-lang'
]);

function resolveJwtSecret() {
  const fromEnv = (process.env.JWT_SECRET || '').trim();
  if (!PLACEHOLDER_SECRETS.has(fromEnv) && fromEnv.length >= 16) return fromEnv;

  const secretFile = path.join(dataDir, '.jwt-secret');
  try {
    const stored = fs.readFileSync(secretFile, 'utf-8').trim();
    if (stored.length >= 32) return stored;
  } catch (_) {}

  const generated = crypto.randomBytes(48).toString('hex');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(secretFile, generated, { encoding: 'utf-8', mode: 0o600 });
  console.warn('[SnapHost] JWT_SECRET fehlt oder ist ein Platzhalter. Ein zufälliges Geheimnis wurde in data/.jwt-secret gespeichert.');
  return generated;
}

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
  adminPasswordIsDefault: !process.env.ADMIN_PASSWORD,
  jwtSecret: resolveJwtSecret(),

  // Hinter einem Reverse-Proxy (NPM/Cloudflare): Anzahl vertrauenswürdiger Proxy-Hops für req.ip / req.secure
  trustProxy: parseInt(process.env.TRUST_PROXY || '1', 10),

  // Storage
  dataDir,
  appsDir: path.resolve(process.env.DATA_DIR ? path.join(process.env.DATA_DIR, 'apps') : path.join(rootDir, 'data', 'apps')),
  dbPath: path.resolve(process.env.DATA_DIR ? path.join(process.env.DATA_DIR, 'snaphost.db') : path.join(rootDir, 'data', 'snaphost.db')),

  // Docker
  dockerSocket: process.env.DOCKER_SOCKET || (process.platform === 'win32' ? '//./pipe/docker_engine' : '/var/run/docker.sock'),
  dockerNetwork: process.env.DOCKER_NETWORK || 'snaphost-net',
  dockerMemoryLimit: parseInt(process.env.DOCKER_MEMORY_LIMIT_MB || '512', 10) * 1024 * 1024, // 512 MB default
  dockerCpuLimit: parseFloat(process.env.DOCKER_CPU_LIMIT || '1'), // CPU-Kerne pro Container
  dockerPidsLimit: parseInt(process.env.DOCKER_PIDS_LIMIT || '512', 10),

  // Janitor / TTL
  cleanupIntervalMs: parseInt(process.env.CLEANUP_INTERVAL_MS || '60000', 10), // 1 min
  defaultTtl: process.env.DEFAULT_TTL || '24h',

  // Limits
  maxUploadSizeBytes: parseInt(process.env.MAX_UPLOAD_SIZE_MB || '250', 10) * 1024 * 1024, // 250 MB
  // Schutz vor ZIP-Bomben: maximale entpackte Größe eines Uploads
  maxExtractedSizeBytes: parseInt(process.env.MAX_EXTRACTED_SIZE_MB || '1024', 10) * 1024 * 1024
};
