import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { appDb } from '../db.js';
import { hasSavedData } from './storage.js';
import { staticService } from './static.js';

/**
 * Finds apps that are probably no longer needed. Only suggests, never deletes.
 */

const DAY = 86400000;
const LONG_UNVISITED_DAYS = 60;
const NEVER_VISITED_DAYS = 14;
const OLD_ERROR_DAYS = 7;
const NEW_DAYS = 3; // young apps are still being worked on
const RECENT_VISIT_DAYS = 7;
const MAX_HASH_BYTES = 20 * 1024 * 1024;

const TEST_WORDS = new Set([
  'test', 'tests', 'testing', 'teste', 'testseite', 'testapp', 'tmp', 'temp', 'kopie', 'copy', 'backup', 'alt', 'old',
  'versuch', 'probe', 'asdf', 'asd', 'foo', 'bar', 'xxx', 'untitled', 'unbenannt', 'wegwerf', 'dummy', 'deleteme'
]);

const CONFIDENCE = ['niedrig', 'mittel', 'hoch'];

const time = (iso) => (iso ? Date.parse(iso) || 0 : 0);
const days = (n) => `${n} ${n === 1 ? 'Tag' : 'Tagen'}`;

const hashes = new Map(); // appId → {file, mtimeMs, size, hash}

/** Hash of the start page, cached until the file changes. null = no comparable page. */
async function startPageHash(app) {
  const root = staticService.getContentRoot(app.id);
  if (!root) return null;
  for (const file of [path.join(root, 'index.html'), path.join(root, 'public', 'index.html')]) {
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat?.isFile() || stat.size < 200 || stat.size > MAX_HASH_BYTES) continue;
    const known = hashes.get(app.id);
    if (known?.file === file && known.mtimeMs === stat.mtimeMs && known.size === stat.size) return known.hash;
    const text = await fs.promises.readFile(file, 'utf8').catch(() => null);
    if (text === null) return null;
    const hash = crypto.createHash('sha1').update(text.replace(/\s+/g, ' ').trim()).digest('hex');
    hashes.set(app.id, { file, mtimeMs: stat.mtimeMs, size: stat.size, hash });
    return hash;
  }
  return null;
}

/** The copy worth keeping comes first: dock, saved data, last visit, folder, newest. */
const keepOrder = (a, b) =>
  (b.dock ? 1 : 0) - (a.dock ? 1 : 0) || b.hasData - a.hasData || time(b.last_hit_at) - time(a.last_hit_at) ||
  (b.folder_id ? 1 : 0) - (a.folder_id ? 1 : 0) || time(b.created_at) - time(a.created_at) || (a.id < b.id ? -1 : 1);

function testNameReason(app, names) {
  if (app.subdomain.split('-').some((w) => TEST_WORDS.has(w))) return 'Name klingt nach Test oder Kopie';
  const numbered = /^(.+)-\d{1,2}$/.exec(app.subdomain);
  if (numbered && names.has(numbered[1])) return `Name klingt nach einer Kopie von ${numbered[1]}`;
  return null;
}

export async function findCleanupCandidates(now = Date.now()) {
  const apps = appDb.listApps();
  const names = new Set(apps.map((a) => a.subdomain));
  for (const id of hashes.keys()) if (!apps.some((a) => a.id === id)) hashes.delete(id);

  const samePage = new Map();
  for (const app of apps) {
    app.hasData = await hasSavedData(app.id);
    const hash = app.status === 'expired' ? null : await startPageHash(app);
    if (hash) samePage.set(hash, [...(samePage.get(hash) || []), app]);
  }
  const twinOf = new Map();
  for (const group of samePage.values()) {
    if (group.length < 2) continue;
    const [keep, ...rest] = group.sort(keepOrder);
    for (const app of rest) twinOf.set(app.id, keep.subdomain);
  }

  const candidates = [];
  for (const app of apps) {
    const lastDeploy = Math.max(time(app.created_at), ...appDb.listDeployments(app.id).map((d) => time(d.created_at)));
    const age = (now - lastDeploy) / DAY;
    const sinceVisit = app.last_hit_at ? (now - time(app.last_hit_at)) / DAY : Infinity;
    const reasons = [];
    let points = 0; // 3 = hoch, 2 = mittel, 1 = niedrig

    if (app.status === 'expired') {
      reasons.push(app.expires_at ? `Abgelaufen seit ${days(Math.max(0, Math.floor((now - time(app.expires_at)) / DAY)))}` : 'Abgelaufen');
      points += 3;
    } else {
      if (app.status === 'error') {
        reasons.push('Build-Fehler, die App läuft nicht');
        points += age > OLD_ERROR_DAYS ? 3 : 1;
      }
      if (!app.last_hit_at && age > NEVER_VISITED_DAYS) {
        reasons.push(`Nie besucht, seit ${days(Math.floor(age))} online`);
        points += 2;
      } else if (app.last_hit_at && sinceVisit > LONG_UNVISITED_DAYS && age > NEW_DAYS) {
        reasons.push(`Seit ${days(Math.floor(sinceVisit))} nicht besucht`);
        points += 2;
      }
      if (twinOf.has(app.id)) {
        reasons.push(`Gleiche Startseite wie ${twinOf.get(app.id)}`);
        points += 2;
      }
      const testName = testNameReason(app, names);
      if (testName && (age > NEW_DAYS || reasons.length)) {
        reasons.push(testName);
        points += 1;
      }
    }
    if (!reasons.length) continue;

    let level = points >= 3 ? 2 : points - 1;
    if (app.status !== 'expired' && (sinceVisit < RECENT_VISIT_DAYS || age < NEW_DAYS)) level = 0;
    if (app.hasData || app.dock) level = Math.min(level, 1);
    if (app.hasData) reasons.push('Achtung: hat gespeicherte Daten');
    if (app.dock) reasons.push('Achtung: liegt im Dock');

    candidates.push({
      app: app.id,
      subdomain: app.subdomain,
      title: app.title || app.subdomain,
      reasons,
      confidence: CONFIDENCE[level],
      sizeBytes: app.size_bytes || 0,
      lastHitAt: app.last_hit_at || null,
      hasData: app.hasData,
      dock: !!app.dock
    });
  }

  return candidates.sort((a, b) =>
    CONFIDENCE.indexOf(b.confidence) - CONFIDENCE.indexOf(a.confidence) || b.sizeBytes - a.sizeBytes || (a.subdomain < b.subdomain ? -1 : 1));
}
