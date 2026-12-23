import fs from 'fs';
import { config } from '../config.js';
import { appDb, tx } from '../db.js';
import { HttpError } from '../utils/errors.js';
import { withAppLock } from '../utils/lock.js';
import { resolveUniqueSlug } from '../utils/slug.js';
import { deployerService } from './deployer.js';
import { dockerService } from './docker.js';
import { library } from './library.js';
import { previews } from './previews.js';
import { appDir, hasContent, sizes } from './storage.js';

/**
 * Trash: apps in it are offline and in no list, but files, versions, data and container stay.
 * The address becomes free at once: the row gets "~<id>", which can never be a real subdomain.
 */

const PURGE_CONCURRENCY = 3;

function stopInBackground(app) {
  if (app.type !== 'docker') return;
  withAppLock(app.id, async () => {
    const current = appDb.getAppById(app.id); // a build that was still running may have replaced the container
    if (current?.deleted_at && current.container_id) await dockerService.stop(current.container_id);
  }).catch((err) => console.warn(`[Papierkorb] Container von ${app.id} nicht gestoppt:`, err.message));
}

/** Files, versions, data, pictures, container and row are gone after this. Only for apps in the trash. */
function purge(appId) {
  return withAppLock(appId, async () => {
    const app = appDb.getAppById(appId);
    if (!app) return null;
    if (!app.deleted_at) throw new HttpError(409, `„${app.subdomain}“ wurde inzwischen wiederhergestellt und bleibt.`);
    if (app.container_id) await dockerService.stopAndRemove(app.container_id);
    await fs.promises.rm(appDir(app.id), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    try {
      await previews.remove(app.id);
    } catch (err) {
      console.warn(`[Papierkorb] Vorschaubilder von ${app.id} nicht gelöscht:`, err.message);
    }
    appDb.deleteApp(app.id);
    return app;
  });
}

/** Purge several; one failure does not stop the others (that app simply stays in the trash). */
async function purgeAll(apps) {
  const result = { deleted: 0, failed: [] };
  const queue = [...apps];
  await Promise.all(Array.from({ length: PURGE_CONCURRENCY }, async () => {
    for (let app = queue.shift(); app; app = queue.shift()) {
      try {
        if (await purge(app.id)) result.deleted++;
      } catch (err) {
        console.warn(`[Papierkorb] ${app.original_subdomain} (${app.id}) nicht gelöscht:`, err.message);
        result.failed.push({ id: app.id, subdomain: app.original_subdomain, error: err.message });
      }
    }
  }));
  return result;
}

export const trash = {
  /** Put apps into the trash. An unknown name means that nothing at all is moved. */
  put(identifiers) {
    if (!Array.isArray(identifiers) || !identifiers.length) throw new HttpError(400, '"apps" muss eine Liste mit mindestens einer App sein.');
    if (identifiers.length > 500) throw new HttpError(400, 'Höchstens 500 Apps auf einmal.');

    const apps = tx(() => {
      const found = new Map();
      const unknown = [];
      for (const identifier of identifiers) {
        const app = appDb.getAppByIdOrSubdomain(identifier);
        if (app) found.set(app.id, app);
        else unknown.push(String(identifier).slice(0, 80));
      }
      if (unknown.length) throw new HttpError(404, `Nichts gelöscht. Nicht gefunden: ${unknown.slice(0, 20).join(', ')}.`);
      const now = new Date().toISOString();
      for (const app of found.values()) {
        appDb.updateApp(app.id, { deleted_at: now, original_subdomain: app.subdomain, subdomain: `~${app.id}` });
      }
      return [...found.values()];
    });

    apps.forEach(stopInBackground);
    return apps;
  },

  list: () => appDb.listTrash(),

  find(identifier) {
    const app = appDb.findInTrash(identifier);
    if (!app) throw new HttpError(404, `„${String(identifier).slice(0, 80)}“ liegt nicht im Papierkorb.`);
    return app;
  },

  /** For deleting: a former name that fits several apps is not good enough. */
  findExact(identifier) {
    const app = this.find(identifier);
    if (app.id !== identifier && appDb.listTrash().filter((a) => a.original_subdomain === app.original_subdomain).length > 1) {
      throw new HttpError(409, `Mehrere Apps im Papierkorb hießen „${app.original_subdomain}“. Nimm die App-ID.`);
    }
    return app;
  },

  /** Back to the former address (or name-2 if it is taken), folder and state. */
  async restore(identifier) {
    const { id } = this.find(identifier);
    const result = await withAppLock(id, async () => {
      const app = appDb.getAppById(id);
      if (!app) throw new HttpError(404, 'Diese App ist inzwischen endgültig gelöscht.');
      if (!app.deleted_at) throw new HttpError(409, `„${app.subdomain}“ ist schon wieder da.`);

      const wanted = app.original_subdomain;
      const filesLeft = hasContent(app.id);
      const updates = { deleted_at: null, original_subdomain: null };
      if (!library.folderExists(app.folder_id)) Object.assign(updates, library.placeNewApp(wanted));
      if (filesLeft) updates.expires_at = deployerService.renewedExpiry(app); // else the janitor would take it right away
      tx(() => {
        updates.subdomain = resolveUniqueSlug(wanted, (slug) => !!appDb.getAppBySubdomain(slug));
        appDb.updateApp(app.id, updates);
      });

      if (filesLeft && !['stopped', 'error'].includes(app.status)) await deployerService.bringOnline(app.id);
      return { wanted, filesLeft };
    });
    sizes.refresh(id);
    previews.enqueue(id);
    const app = appDb.getAppById(id);
    return { app, renamed: app.subdomain !== result.wanted, wanted: result.wanted, filesLeft: result.filesLeft };
  },

  /** Delete for good, from the trash or directly. A live app passes through the trash, so it is offline first. */
  async destroy(app) {
    if (!app.deleted_at) this.put([app.id]);
    await purge(app.id);
  },

  empty: () => purgeAll(appDb.listTrash()),

  purgeOld() {
    const cutoff = new Date(Date.now() - config.trashDays * 86400000).toISOString();
    return purgeAll(appDb.listTrash().filter((a) => a.deleted_at <= cutoff));
  },

  /** After a restart of SnapHost: containers whose stop got lost. */
  stopLeftovers() {
    appDb.listTrash().filter((a) => a.container_id).forEach(stopInBackground);
  }
};
