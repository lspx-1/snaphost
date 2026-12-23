import fs from 'fs';
import { config } from '../config.js';
import { appDb } from '../db.js';
import { withAppLock } from '../utils/lock.js';
import { dockerService } from './docker.js';
import { appDir, sizes } from './storage.js';
import { trash } from './trash.js';

const SIZES_EVERY_MS = 6 * 60 * 60 * 1000;

let intervalId = null;
let startTimer = null;
let running = null;
let sizesAt = 0;

/**
 * Take an expired app offline. Its files stay as long as those in the trash (TRASH_DAYS),
 * so a new expiry date or an update can still bring it back.
 */
async function expire(appId) {
  await withAppLock(appId, async () => {
    const app = appDb.getAppById(appId);
    const now = new Date().toISOString();
    // It may have been extended, updated or put into the trash while we waited
    if (!app || app.deleted_at || app.status === 'expired' || !app.expires_at || app.expires_at > now) return;
    console.log(`[Janitor] App abgelaufen: ${app.subdomain} (ID: ${app.id}, TTL: ${app.ttl})`);
    appDb.updateApp(app.id, { status: 'expired', expired_at: now, container_id: null });
    if (app.type === 'docker' && app.container_id) await dockerService.stopAndRemove(app.container_id);
  });
}

/** Delete the files of an app that has been expired for TRASH_DAYS. Its entry stays in the list. */
async function dropExpiredFiles(appId, cutoff) {
  await withAppLock(appId, async () => {
    const app = appDb.getAppById(appId);
    if (!app || app.deleted_at || app.status !== 'expired' || !app.expired_at || app.expired_at > cutoff) return;
    await fs.promises.rm(appDir(app.id), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    appDb.updateApp(app.id, { expired_at: null, size_bytes: 0 });
    console.log(`[Janitor] Dateien der abgelaufenen App ${app.subdomain} gelöscht.`);
  });
}

async function each(apps, fn) {
  for (const app of apps) {
    try {
      await fn(app);
    } catch (err) {
      console.error(`[Janitor] ${app.subdomain} (${app.id}):`, err.message);
    }
  }
}

async function runOnce() {
  try {
    await each(appDb.getExpiredApps(), (app) => expire(app.id));

    const cutoff = new Date(Date.now() - config.trashDays * 86400000).toISOString();
    await each(appDb.listApps().filter((a) => a.status === 'expired' && a.expired_at && a.expired_at <= cutoff), (app) => dropExpiredFiles(app.id, cutoff));

    const { deleted } = await trash.purgeOld();
    if (deleted) console.log(`[Janitor] ${deleted} App(s) nach ${config.trashDays} Tagen aus dem Papierkorb gelöscht.`);

    if (Date.now() - sizesAt > SIZES_EVERY_MS) {
      sizesAt = Date.now();
      sizes.refreshAll();
    }
  } catch (err) {
    console.error('[Janitor] Fehler während Bereinigungszyklus:', err);
  }
}

/** Never two runs at the same time: a slow one simply answers for the next. */
function run() {
  running ||= runOnce().finally(() => { running = null; });
  return running;
}

export const janitor = {
  start() {
    if (intervalId) return;
    console.log(`[Janitor] Hintergrund-Bereinigung aktiv (Intervall: ${config.cleanupIntervalMs / 1000}s)`);
    // Run once after 5 seconds, then periodically
    startTimer = setTimeout(() => {
      trash.stopLeftovers();
      run();
    }, 5000);
    intervalId = setInterval(run, config.cleanupIntervalMs);
  },

  stop() {
    if (intervalId) {
      clearTimeout(startTimer);
      clearInterval(intervalId);
      intervalId = null;
    }
  },

  triggerNow() {
    return run();
  }
};
