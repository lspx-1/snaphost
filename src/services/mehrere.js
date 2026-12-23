import { appDb } from '../db.js';
import { HttpError } from '../utils/errors.js';
import { withAppLock } from '../utils/lock.js';
import { deployerService } from './deployer.js';
import { library } from './library.js';
import { hasContent } from './storage.js';
import { PASSWORD_MASK } from './view.js';

const MAX_APPS = 300;
const WAIT_MS = 45000; // Cloudflare gives up after 100 seconds

/**
 * One setting for many apps, with a result for each. ttl counts from now and never shortens the life of an app
 * unless shorten is set: "30 days for all" must not put an end to the permanent ones.
 */
export async function updateMany({ apps: refs, ttl, folder, password, shorten } = {}, { byHand = false } = {}) {
  if (!Array.isArray(refs) || !refs.length) throw new HttpError(400, 'Es fehlt die Liste der Apps (apps).');
  if (refs.length > MAX_APPS) throw new HttpError(400, `Höchstens ${MAX_APPS} Apps auf einmal.`);
  if (ttl === undefined && folder === undefined && password === undefined) throw new HttpError(400, 'Nichts zu ändern: ttl, folder oder password angeben.');
  if (refs.some((ref) => !['string', 'number'].includes(typeof ref))) throw new HttpError(400, 'In apps stehen Namen oder IDs als Text.');
  if (ttl !== undefined && !['string', 'number'].includes(typeof ttl)) throw new HttpError(400, 'Die Laufzeit muss Text sein, z. B. 24h, 7d, 30d oder permanent.');
  if (ttl !== undefined && !/^(permanent|0*[1-9]\d{0,4}\s*[mhd])$/i.test(String(ttl).trim())) throw new HttpError(400, `Die Laufzeit „${String(ttl).slice(0, 40)}“ geht nicht. Nimm z. B. 24h, 7d, 30d oder permanent.`);
  if (folder !== undefined && folder !== null && typeof folder !== 'string') throw new HttpError(400, 'Der Ordner muss ein Name sein. "" ist die Startseite.');
  if (password !== undefined && password !== null && !['string', 'number'].includes(typeof password)) throw new HttpError(400, 'Das Passwort muss Text sein. "" entfernt den Schutz.');
  if (password === PASSWORD_MASK) throw new HttpError(400, `„${PASSWORD_MASK}“ steht nur für ein gesetztes Passwort. Gib ein echtes Passwort an.`);

  const results = new Map(); // by app id, unknown names by themselves
  for (const ref of refs) {
    const app = appDb.getAppByIdOrSubdomain(ref);
    if (app) results.set(app.id, { app: app.subdomain, id: app.id, ok: true, done: [] });
    else results.set(`? ${ref}`, { app: String(ref).slice(0, 80), ok: false, message: appDb.findInTrash(ref) ? 'Liegt im Papierkorb. Zuerst wiederherstellen.' : 'Diese App gibt es nicht.' });
  }
  const known = [...results.values()].filter((r) => r.id);

  let undoId = null;
  if (folder !== undefined && known.length) {
    undoId = library.organize({ moves: known.map((r) => ({ app: r.id, folder: folder ?? '' })), reason: `${known.length} Apps verschoben` }, { byHand }).undoId;
    const name = library.folderNames();
    for (const r of known) r.done.push(`liegt ${appDb.getAppById(r.id).folder_id ? `in „${name.get(appDb.getAppById(r.id).folder_id)}“` : 'auf der Startseite'}`);
  }

  const comeBack = [];
  const life = ttl === undefined ? null : String(ttl).trim().toLowerCase();
  const until = life && deployerService.calculateExpiresAt(life);
  for (const r of known) {
    const app = appDb.getAppById(r.id);
    if (password !== undefined) {
      const text = password === null ? '' : String(password);
      appDb.updateApp(app.id, { password: text || null });
      r.done.push(text ? 'Passwort gesetzt' : 'kein Passwort mehr');
    }
    if (!life) continue;
    r.expiresBefore = app.expires_at;
    const expired = app.status === 'expired';
    if (expired && !hasContent(app.id)) {
      Object.assign(r, { ok: false, message: 'Die Dateien dieser abgelaufenen App sind schon gelöscht. Lade sie neu hoch.' });
      continue;
    }
    if (!expired && !shorten && until && (!app.expires_at || app.expires_at >= until)) {
      r.unchanged = true;
      r.expiresAt = app.expires_at;
      r.done.push(app.expires_at ? 'läuft schon länger, nicht gekürzt' : 'läuft schon dauerhaft, nicht gekürzt');
      continue;
    }
    appDb.updateApp(app.id, { ttl: life, expires_at: until });
    r.expiresAt = until;
    r.done.push(until ? 'Laufzeit geändert' : 'läuft jetzt dauerhaft');
    if (expired) comeBack.push(r);
  }

  if (comeBack.length) {
    for (const r of comeBack) r.done.push('startet noch');
    const work = (async () => {
      for (const r of comeBack) {
        try {
          await withAppLock(r.id, async () => {
            const app = appDb.getAppById(r.id);
            if (app && !app.deleted_at && app.status === 'expired') await deployerService.bringOnline(r.id);
          });
          r.done[r.done.length - 1] = 'wieder online';
          const now = appDb.getAppById(r.id);
          if (now?.status === 'error') Object.assign(r, { ok: false, message: now.status_message || 'Die App startet nicht. get_logs zeigt den Grund.' });
          else if (now?.status === 'building') r.done[r.done.length - 1] = 'wird neu gebaut';
        } catch (err) {
          Object.assign(r, { ok: false, message: err.message });
        }
      }
    })();
    let timer;
    await Promise.race([work, new Promise((done) => { timer = setTimeout(done, WAIT_MS); })]);
    clearTimeout(timer);
  }

  return {
    undoId,
    results: [...results.values()].map(({ done, message, ...r }) => ({ ...r, message: message ? `${message}${undoId ? ' Der Ordner ist geändert.' : ''}` : `${done.join(', ')}.` }))
  };
}
