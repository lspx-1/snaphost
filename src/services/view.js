import { config } from '../config.js';
import { appDb } from '../db.js';
import { dockerService } from './docker.js';
import { gesundheit } from './gesundheit.js';
import { library } from './library.js';
import { previews } from './previews.js';

/** Shown to API keys instead of the real password (agents only need to know that there is one). */
export const PASSWORD_MASK = '(gesetzt)';

export function formatAppUrl(subdomain) {
  return config.rootDomain === 'localhost'
    ? `http://${subdomain}.localhost:${config.port}`
    : `https://${subdomain}.${config.rootDomain}`;
}

export function parseJson(text, fallback) {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch (_) {
    return fallback;
  }
}

// -------------------------------------------------------------
// Container states: one list call for all apps instead of one inspect per app
// -------------------------------------------------------------
const STATUS_MAX_AGE_MS = 5000;
const STATUS_WAIT_MS = 400;
let states = new Map();
let statesAt = 0;
let refreshing = null;

function refreshStates() {
  refreshing ||= dockerService.docker.listContainers({ all: true })
    .then((list) => {
      states = new Map(list.map((c) => [c.Id, c.State === 'running' || c.State === 'restarting' ? c.State : 'stopped']));
      statesAt = Date.now();
    })
    .catch((err) => console.warn('[Docker] Container-Liste nicht lesbar:', err.message))
    .finally(() => { refreshing = null; });
  return refreshing;
}

/** Returns a function app → live status. Never waits long for Docker; then the last known state counts. */
export async function liveStatuses({ fresh = false } = {}) {
  const available = dockerService.isAvailable;
  if (available && (fresh || Date.now() - statesAt > STATUS_MAX_AGE_MS)) {
    let timer;
    await Promise.race([refreshStates(), new Promise((r) => { timer = setTimeout(r, STATUS_WAIT_MS); })]);
    clearTimeout(timer);
  }
  return (app) => {
    if (app.type !== 'docker' || !app.container_id || app.status !== 'running') return app.status;
    if (!available) return 'stopped';
    return statesAt ? states.get(app.container_id) || 'stopped' : app.status;
  };
}

const NO_PREVIEW = { state: 'offen', color: null, small: null, large: null, phone: null };

/** End of the TRASH_DAYS that start at `iso`. */
const trashDaysAfter = (iso) => new Date(Date.parse(iso) + config.trashDays * 86400000);

/** Database row → app object for the clients. */
export function presentApp(app, { liveStatus = app.status, folderNames = library.folderNames(), forApiKey = false } = {}) {
  let described = null;
  try {
    described = previews.describe(app);
  } catch (err) {
    console.warn(`[Vorschau] ${app.id}:`, err.message);
  }

  const {
    folder_id: folderId, page_title: pageTitle, size_bytes: sizeBytes,
    preview_state, preview_at, preview_color, preview_error, preview_build, deleted_at, original_subdomain, expired_at, hand_placed, ...rest
  } = app;
  return {
    ...rest,
    password: forApiKey && app.password ? PASSWORD_MASK : app.password,
    url: formatAppUrl(app.subdomain),
    liveStatus,
    problem: gesundheit.problem(app), // should be running but does not: { kind, reason, since }
    meta: parseJson(app.meta, {}),
    folderId: folderNames.has(folderId) ? folderId : null,
    folder: folderNames.get(folderId) || null,
    dock: !!app.dock,
    pageTitle: pageTitle || null,
    sizeBytes: sizeBytes || 0,
    filesUntil: app.status === 'expired' && expired_at ? trashDaysAfter(expired_at).toISOString() : null, // expired: until then a new ttl brings it back
    icon: described?.icon || null, // the chosen one, else the favicon of the page
    preview: described?.preview || NO_PREVIEW
  };
}

/** App in the trash: carries its former address again, plus when it is gone for good. */
export function presentTrashed(app, options) {
  const purgeAt = trashDaysAfter(app.deleted_at);
  const original = app.original_subdomain || app.subdomain;
  return {
    ...presentApp({ ...app, subdomain: original }, options),
    deletedAt: app.deleted_at,
    purgeAt: purgeAt.toISOString(),
    daysLeft: Math.max(0, Math.ceil((purgeAt - Date.now()) / 86400000)),
    addressTaken: !!appDb.getAppBySubdomain(original)
  };
}
