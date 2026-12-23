import fs from 'fs';
import path from 'path';
import { config } from '../config.js';
import { appDb } from '../db.js';

/**
 * Folder of an app. Refuses ids that would leave the apps directory, because the result
 * is also used for deleting.
 */
export function appDir(appId) {
  const dir = path.join(config.appsDir, String(appId || ''));
  if (!appId || path.dirname(dir) !== path.resolve(config.appsDir)) throw new Error(`Ungültige App-ID: ${appId}`);
  return dir;
}

export const hasContent = (appId) => fs.existsSync(path.join(appDir(appId), 'content'));

/** Total bytes and number of files below dir. Links are not followed, a file with several names counts once. */
export async function measure(dir) {
  let bytes = 0;
  let files = 0;
  const open = [dir];
  const seen = new Set();
  while (open.length) {
    const current = open.pop();
    const entries = await fs.promises.readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) open.push(full);
      else if (entry.isFile()) {
        const stat = await fs.promises.stat(full).catch(() => null);
        const twice = stat?.nlink > 1 && seen.size === seen.add(`${stat.dev}:${stat.ino}`).size;
        if (stat && !twice) {
          bytes += stat.size;
          files++;
        }
      }
    }
  }
  return { bytes, files };
}

/** True if the app has stored something of its own in /data (lost for good when deleted). */
export async function hasSavedData(appId) {
  return (await measure(path.join(appDir(appId), 'data'))).bytes > 0;
}

const waiting = new Set();
let running = false;

async function work() {
  if (running) return;
  running = true;
  try {
    for (const appId of waiting) {
      waiting.delete(appId);
      try {
        const { bytes } = await measure(appDir(appId));
        const app = appDb.getAppById(appId);
        if (app && app.size_bytes !== bytes) appDb.updateApp(appId, { size_bytes: bytes });
      } catch (err) {
        console.warn(`[Speicher] Größe von ${appId} nicht messbar:`, err.message);
      }
    }
  } finally {
    running = false;
  }
}

/** Measure the disk usage in the background, one app after the other. */
export const sizes = {
  refresh(appId) {
    waiting.add(appId);
    work();
  },
  refreshAll() {
    for (const app of [...appDb.listApps(), ...appDb.listTrash()]) waiting.add(app.id);
    work();
  }
};
