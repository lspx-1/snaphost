// SnapHost Dashboard
let currentApps = [];
let systemInfo = {};
let selectedFile = null;
let activeTab = 'tab-file';
let currentFilter = 'all';

// DOM Elements
const loginView = document.getElementById('login-view');
const appView = document.getElementById('app-view');
const loginForm = document.getElementById('login-form');
const loginPassword = document.getElementById('login-password');

// Mode Switcher Tabs
const tabBtnFile = document.getElementById('tab-btn-file');
const tabBtnCode = document.getElementById('tab-btn-code');
const tabFileContent = document.getElementById('tab-file');
const tabCodeContent = document.getElementById('tab-code');
const rawHtmlInput = document.getElementById('raw-html-input');

// Deployment Creation Controls
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');
const fileSelectedName = document.getElementById('file-selected-name');
const deployForm = document.getElementById('deploy-form');
const btnDeploySubmit = document.getElementById('btn-deploy-submit');
const deploySubdomain = document.getElementById('deploy-subdomain');
const deployTtl = document.getElementById('deploy-ttl');
const deployType = document.getElementById('deploy-type');

// View Mode Switcher (Table vs Cards) - Default is 'cards'

// Deployments Directory & Filters
const appsList = document.getElementById('apps-list');
const appsEmpty = document.getElementById('apps-empty');
const appsSearch = document.getElementById('apps-search');
const btnRefreshApps = document.getElementById('btn-refresh-apps');

// Dedicated Fullpage Detail View Elements
const fullpageAppDetail = document.getElementById('fullpage-app-detail');
const fullpageContentHost = document.getElementById('fullpage-content-host');
const inspectorModalWindow = document.getElementById('inspector-modal-window');
const btnDetailsExpandFullpage = document.getElementById('btn-details-expand-fullpage');
const btnFullpageBack = document.getElementById('btn-fullpage-back');
const btnFullpageClose = document.getElementById('btn-fullpage-close');
const fullpageTitle = document.getElementById('fullpage-title');
const fullpageStatusPill = document.getElementById('fullpage-status-pill');
const fullpageExternalLink = document.getElementById('fullpage-external-link');
const pageContainer = document.querySelector('.shell-body');

// Top Metrics
const navRootDomain = document.getElementById('nav-root-domain');

// Live Preview Inspector Elements
const modalPreview = document.getElementById('modal-preview');
const previewIframe = document.getElementById('preview-iframe');
const previewTitle = document.getElementById('preview-title');
const btnPreviewReload = document.getElementById('btn-preview-reload');
const btnPreviewExternal = document.getElementById('btn-preview-external');
const deviceFrameContainer = document.getElementById('device-frame-container');
const viewportBtns = document.querySelectorAll('.viewport-btn');

// QR Code Modal Elements
const modalQrcode = document.getElementById('modal-qrcode');
const qrImage = document.getElementById('qr-image');
const qrAppName = document.getElementById('qr-app-name');
const qrUrlText = document.getElementById('qr-url-text');
const btnQrCopy = document.getElementById('btn-qr-copy');

// Inline SVGs for crisp professional rendering
const ICONS = {
  copy: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`,
  external: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>`,
  preview: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`,
  qr: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>`,
  edit: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>`,
  clock: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`,
  logs: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>`,
  trash: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`,
  check: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
  alert: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`
};

// -------------------------------------------------------------
// Toast & Utility Helpers
// -------------------------------------------------------------
// Escape untrusted text for HTML (element content and quoted attributes)
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// One place for status label + CSS class
function statusInfo(app) {
  switch (app.status) {
    case 'stopped': return { text: 'Offline', cls: 'stopped' };
    case 'error': return { text: 'Fehler', cls: 'error' };
    case 'building': return { text: 'Baut...', cls: 'building' };
    case 'expired': return { text: 'Abgelaufen', cls: 'expired' };
    default: return { text: 'Online', cls: 'running' };
  }
}

// Error, or a failed rebuild while the previous version keeps running
function hasProblem(app) {
  return app.status === 'error' || !!app.status_message;
}

const DEPLOY_BUTTON_HTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg> <span>Bereitstellen</span>`;

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  toast.innerHTML = `<span>${type === 'success' ? ICONS.check : ICONS.alert}</span> <span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 200);
  }, 3000);
}

async function copyToClipboard(text, successMsg = 'In Zwischenablage kopiert') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg, 'success');
  } catch (err) {
    showToast('Kopieren fehlgeschlagen', 'error');
  }
}

function formatRemainingTime(expiresAt) {
  if (!expiresAt) return { text: 'Dauerhaft', isPermanent: true };
  const diff = new Date(expiresAt) - new Date();
  if (diff <= 0) return { text: 'Abgelaufen', isExpired: true };

  const hours = Math.floor(diff / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const days = Math.floor(hours / 24);

  if (days > 1) return { text: `Verbleibend: ${days} Tage`, isPermanent: false };
  if (hours > 0) return { text: `Verbleibend: ${hours}h ${minutes}m`, isPermanent: false };
  return { text: `Verbleibend: ${minutes}m`, isPermanent: false, isUrgent: true };
}

// -------------------------------------------------------------
// Authentication & Initialization
// -------------------------------------------------------------
async function checkAuth() {
  try {
    const res = await fetch('/auth/me');
    const data = await res.json();
    if (data.authenticated) {
      showAppView();
    } else {
      showLoginView();
    }
  } catch (_) {
    showLoginView();
  }
}

function showLoginView() {
  loginView.classList.remove('hidden');
  appView.classList.add('hidden');
}

async function showAppView() {
  loginView.classList.add('hidden');
  appView.classList.remove('hidden');
  loadSystemInfo();
  await loadApps();
  if (window.location.hash.startsWith('#/app/')) {
    handleHashRoute();
  }
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const password = loginPassword.value;
  try {
    const res = await fetch('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    const data = await res.json();
    if (data.success) {
      showToast('Erfolgreich autorisiert', 'success');
      loginPassword.value = '';
      showAppView();
    } else {
      showToast(data.error || 'Ungültiges Kennwort', 'error');
    }
  } catch (err) {
    showToast('Verbindungsfehler zum Server', 'error');
  }
});

// -------------------------------------------------------------
// Mode Switcher (File Archive vs Raw Code)
// -------------------------------------------------------------
tabBtnFile.addEventListener('click', () => switchTab('tab-file'));
tabBtnCode.addEventListener('click', () => switchTab('tab-code'));

function deriveBaseSlug(filename) {
  if (!filename || typeof filename !== 'string') return '';
  const raw = filename.split(/[/\\]/).pop().trim();
  const stripped = raw.replace(/\.(tar\.(gz|bz2|xz)|zip|tgz|tar|html|htm)$/i, '').trim();
  let slug = stripped.toLowerCase()
    .replace(/[\s_.]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length < 3) return '';
  if (slug.length > 48) slug = slug.substring(0, 48).replace(/-+$/, '');
  return slug;
}

function switchTab(tabId) {
  activeTab = tabId;
  const hintEl = document.getElementById('deploy-subdomain-hint');
  if (tabId === 'tab-file') {
    tabBtnFile.classList.add('active');
    tabBtnCode.classList.remove('active');
    tabFileContent.classList.remove('hidden');
    tabCodeContent.classList.add('hidden');
    btnDeploySubmit.disabled = !selectedFile;
    if (selectedFile) {
      const baseSlug = deriveBaseSlug(selectedFile.name);
      if (baseSlug) {
        deploySubdomain.placeholder = `Standard: ${baseSlug} (oder eigene Subdomain)`;
        if (hintEl) hintEl.textContent = `(Standard: ${baseSlug})`;
      }
    } else {
      deploySubdomain.placeholder = 'z. B. mein-spiel (leer = Standard wie Dateiname)';
      if (hintEl) hintEl.textContent = '(leer = Standard aus Dateiname)';
    }
  } else {
    tabBtnCode.classList.add('active');
    tabBtnFile.classList.remove('active');
    tabCodeContent.classList.remove('hidden');
    tabFileContent.classList.add('hidden');
    deployType.value = 'static';
    btnDeploySubmit.disabled = !rawHtmlInput.value.trim();
    deploySubdomain.placeholder = 'z. B. mein-snippet (leer = Zufallslink)';
    if (hintEl) hintEl.textContent = '(leer = Zufallslink)';
  }
}

rawHtmlInput.addEventListener('input', () => {
  if (activeTab === 'tab-code') {
    btnDeploySubmit.disabled = !rawHtmlInput.value.trim();
  }
});

// -------------------------------------------------------------
// System Metadata Loader
// -------------------------------------------------------------
async function loadSystemInfo() {
  try {
    const res = await fetch('/api/info');
    systemInfo = await res.json();
    if (systemInfo.success) {
      const appsDomain = systemInfo.rootDomain === 'localhost'
        ? `localhost${location.port ? ':' + location.port : ''}`
        : systemInfo.rootDomain;
      navRootDomain.textContent = `*.${appsDomain}`;
      const roleDomain = document.getElementById('sidebar-role-domain');
      if (roleDomain) roleDomain.textContent = appsDomain;
      updateAiPromptGuide();
    }
  } catch (err) {
    console.error('Systeminfo nicht verfügbar', err);
  }
}

// -------------------------------------------------------------
// File Drag & Drop & Upload Handling
// -------------------------------------------------------------
['dragenter', 'dragover'].forEach(name => {
  dropzone.addEventListener(name, (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
});

['dragleave', 'drop'].forEach(name => {
  dropzone.addEventListener(name, (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
  });
});

dropzone.addEventListener('drop', (e) => {
  const files = e.dataTransfer.files;
  if (files.length > 0) handleFileSelect(files[0]);
});

fileInput.addEventListener('change', (e) => {
  if (e.target.files.length > 0) handleFileSelect(e.target.files[0]);
});

function handleFileSelect(file) {
  const name = file.name.toLowerCase();
  const isArchive = name.endsWith('.zip') || name.endsWith('.tar.gz');
  const isHtml = name.endsWith('.html') || name.endsWith('.htm');

  if (!isArchive && !isHtml) {
    showToast('Nur .zip, .tar.gz oder .html Dateien unterstützt', 'error');
    return;
  }

  selectedFile = file;

  if (isHtml) {
    deployType.value = 'static';
    fileSelectedName.innerHTML = `Ausgewählt: <strong>${escapeHtml(file.name)}</strong> (HTML Dokument)`;
  } else {
    fileSelectedName.innerHTML = `Ausgewählt: <strong>${escapeHtml(file.name)}</strong> (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
  }

  fileSelectedName.style.color = 'var(--text-primary)';
  btnDeploySubmit.disabled = false;

  const baseSlug = deriveBaseSlug(file.name);
  const hintEl = document.getElementById('deploy-subdomain-hint');
  if (baseSlug) {
    deploySubdomain.placeholder = `Standard: ${baseSlug} (oder eigene Subdomain)`;
    if (hintEl) hintEl.textContent = `(Standard: ${baseSlug})`;
  } else {
    deploySubdomain.placeholder = 'z. B. mein-spiel (leer = Zufallslink)';
    if (hintEl) hintEl.textContent = '(optional)';
  }
}

deployForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  const rawHtml = rawHtmlInput.value.trim();
  if (activeTab === 'tab-file' ? !selectedFile : !rawHtml) {
    showToast(activeTab === 'tab-file' ? 'Bitte zuerst eine Datei auswählen' : 'Bitte HTML-Code eingeben', 'error');
    return;
  }

  const target = deployTargetApp;
  const formData = new FormData();
  const slug = target ? target.subdomain : deploySubdomain.value.trim();
  if (slug) formData.append('subdomain', slug);
  if (target?.title) formData.append('title', target.title);
  formData.append('ttl', deployTtl.value);
  formData.append('type', deployType.value);
  if (activeTab === 'tab-file') formData.append('file', selectedFile);
  else formData.append('html', rawHtml);
  const collection = deployCollection.value.trim();

  btnDeploySubmit.disabled = true;
  btnDeploySubmit.innerHTML = `<span>${target ? 'Neue Version wird gebaut …' : 'Wird bereitgestellt …'}</span>`;
  const started = Date.now();

  try {
    const res = await fetch('/api/deploy', { method: 'POST', body: formData });
    const data = await res.json();
    if (!data.success) {
      showToast(data.error || 'Bereitstellungsfehler', 'error');
      btnDeploySubmit.disabled = false;
      btnDeploySubmit.innerHTML = DEPLOY_BUTTON_HTML;
      return;
    }
    const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
    const subdomain = data.subdomain || data.app?.subdomain;
    modalDeploy.classList.add('hidden');
    resetDeployForm();
    await loadApps();
    let app = currentApps.find(a => a.subdomain === subdomain);
    if (app && collection !== (app.collection || '')) {
      await patchApp(app, { collection });
      app = currentApps.find(a => a.subdomain === subdomain) || app;
    }
    if (app) {
      listState.selectedId = app.id;
      renderApps();
      showDeploySuccess(app, seconds, !!target);
    } else {
      showToast(`Bereitgestellt: ${subdomain}`, 'success');
    }
  } catch (err) {
    showToast('Netzwerkfehler beim Upload', 'error');
    btnDeploySubmit.disabled = false;
    btnDeploySubmit.innerHTML = DEPLOY_BUTTON_HTML;
  }
});

// -------------------------------------------------------------
// Projektliste (Leitstand): Ansichten, Sammlungen, Suche, Sortierung
// -------------------------------------------------------------
const EXPIRING_WINDOW_MS = 48 * 60 * 60 * 1000;
const COLLECTION_COLORS = ['#FF8A3D', '#6CB6FF', '#3DD68C', '#C792EA', '#F5B83D', '#FF7AA8', '#4FD1C5', '#A3E635'];
const listState = {
  view: localStorage.getItem('snaphost_view') || 'all', // all | pinned | expiring | problems | col:<Name>
  type: 'all',
  sort: localStorage.getItem('snaphost_sort') || 'updated',
  selectedId: null
};

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function collectionColor(name) {
  return COLLECTION_COLORS[hashString(name || '') % COLLECTION_COLORS.length];
}

function isExpiringSoon(app) {
  if (!app.expires_at || app.status === 'expired') return false;
  return new Date(app.expires_at).getTime() - Date.now() < EXPIRING_WINDOW_MS;
}

function relativeTime(iso) {
  if (!iso) return '–';
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.round(min / 60);
  if (h < 24) return `vor ${h} Std.`;
  const d = Math.round(h / 24);
  if (d === 1) return 'gestern';
  if (d < 14) return `vor ${d} Tagen`;
  if (d < 60) return `vor ${Math.round(d / 7)} Wochen`;
  return new Date(iso).toLocaleDateString('de-DE');
}

function expiryText(app) {
  if (!app.expires_at) return { text: 'dauerhaft', cls: '' };
  const diff = new Date(app.expires_at).getTime() - Date.now();
  if (diff <= 0) return { text: 'abgelaufen', cls: 'is-error' };
  const min = Math.floor(diff / 60000);
  const h = Math.floor(min / 60);
  const d = Math.floor(h / 24);
  const text = d >= 2 ? `in ${d} Tagen` : h >= 1 ? `in ${h} Std.` : `in ${min} Min.`;
  return { text, cls: diff < EXPIRING_WINDOW_MS ? 'is-warn' : '' };
}

function appUpdatedAt(app) {
  return app.updated_at || app.created_at;
}

function allCollections() {
  const map = new Map();
  for (const a of currentApps) {
    if (a.collection) map.set(a.collection, (map.get(a.collection) || 0) + 1);
  }
  return [...map.entries()].sort((x, y) => x[0].localeCompare(y[0], 'de'));
}

function filteredApps() {
  const query = (appsSearch.value || '').toLowerCase().trim();
  let list = currentApps.filter(a => {
    if (listState.view === 'pinned') return !!a.pinned;
    if (listState.view === 'expiring') return isExpiringSoon(a);
    if (listState.view === 'problems') return hasProblem(a);
    if (listState.view.startsWith('col:')) return a.collection === listState.view.slice(4);
    return true;
  });
  if (listState.type !== 'all') list = list.filter(a => a.type === listState.type);
  if (query) {
    list = list.filter(a => [a.subdomain, a.title, a.collection].some(v => (v || '').toLowerCase().includes(query)));
  }
  const sorters = {
    name: (x, y) => (x.title || x.subdomain).localeCompare(y.title || y.subdomain, 'de'),
    expires: (x, y) => (x.expires_at ? new Date(x.expires_at).getTime() : Infinity) - (y.expires_at ? new Date(y.expires_at).getTime() : Infinity),
    visited: (x, y) => new Date(y.last_hit_at || 0) - new Date(x.last_hit_at || 0),
    updated: (x, y) => new Date(appUpdatedAt(y) || 0) - new Date(appUpdatedAt(x) || 0)
  };
  list.sort(sorters[listState.sort] || sorters.updated);
  // Angepinnte Projekte stehen in jeder Ansicht oben
  list.sort((x, y) => (y.pinned ? 1 : 0) - (x.pinned ? 1 : 0));
  return list;
}

function viewTitle() {
  if (listState.view === 'pinned') return 'Angepinnt';
  if (listState.view === 'expiring') return 'Läuft bald ab';
  if (listState.view === 'problems') return 'Probleme';
  if (listState.view.startsWith('col:')) return listState.view.slice(4);
  return 'Alle Projekte';
}

function setView(view) {
  listState.view = view;
  try { localStorage.setItem('snaphost_view', view); } catch (_) {}
  renderApps();
}

// Kleines Vorschaubild: echte Seite stark verkleinert (ohne Skripte), sonst ein Monogramm
function thumbHtml(app, size = 'row') {
  const live = app.status === 'running' && !app.has_password;
  const initials = escapeHtml((app.title || app.subdomain).replace(/[^A-Za-z0-9ÄÖÜäöü]/g, ' ').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?');
  const color = app.collection ? collectionColor(app.collection) : '#6B7380';
  if (!live) {
    return `<span class="thumb thumb-${size} thumb-mono" style="--thumb-color:${color}" aria-hidden="true">${initials}</span>`;
  }
  return `<span class="thumb thumb-${size}" style="--thumb-color:${color}" aria-hidden="true"><span class="thumb-fallback">${initials}</span><iframe src="${escapeHtml(app.url)}" loading="lazy" sandbox="" tabindex="-1" title=""></iframe></span>`;
}

function renderCollectionNav() {
  const nav = document.getElementById('collection-nav');
  const hint = document.getElementById('collection-empty-hint');
  const cols = allCollections();
  nav.innerHTML = cols.map(([name, count]) => `
    <button type="button" class="sidebar-nav-item ${listState.view === 'col:' + name ? 'active' : ''}" data-view="col:${escapeHtml(name)}">
      <span class="nav-col"><span class="col-dot" style="background:${collectionColor(name)}"></span>${escapeHtml(name)}</span>
      <span class="nav-count">${count}</span>
    </button>`).join('');
  hint.classList.toggle('hidden', cols.length > 0);
  const datalist = document.getElementById('collection-options');
  if (datalist) datalist.innerHTML = cols.map(([name]) => `<option value="${escapeHtml(name)}"></option>`).join('');
}

function updateMetrics() {
  const active = currentApps.filter(a => a.status !== 'expired');
  document.getElementById('count-all').textContent = active.length;
  document.getElementById('count-pinned').textContent = currentApps.filter(a => a.pinned).length;
  document.getElementById('count-expiring').textContent = currentApps.filter(isExpiringSoon).length;
  document.getElementById('count-problems').textContent = currentApps.filter(hasProblem).length;
  document.querySelectorAll('.nav-count').forEach(el => el.classList.toggle('is-zero', el.textContent === '0'));
}

function renderApps() {
  if (listState.view.startsWith('col:') && !allCollections().some(([n]) => 'col:' + n === listState.view)) {
    listState.view = 'all';
  }
  updateMetrics();
  renderCollectionNav();
  document.querySelectorAll('#view-nav > .sidebar-nav-item[data-view]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === listState.view);
  });

  const list = filteredApps();
  document.getElementById('list-title').textContent = viewTitle();
  const online = list.filter(a => a.status === 'running').length;
  document.getElementById('list-summary').textContent =
    `${list.length} ${list.length === 1 ? 'Projekt' : 'Projekte'} · ${online} online`;

  if (list.length === 0) {
    appsList.innerHTML = '';
    appsEmpty.classList.remove('hidden');
    const searching = !!appsSearch.value.trim();
    document.getElementById('apps-empty-title').textContent = currentApps.length === 0
      ? 'Noch keine Projekte'
      : searching ? 'Nichts gefunden' : 'Hier ist gerade nichts';
    document.getElementById('apps-empty-text').textContent = currentApps.length === 0
      ? 'Zieh eine ZIP- oder HTML-Datei irgendwohin oder lass eine KI über die CLI deployen.'
      : searching ? 'Keine Projekte passen zur Suche.' : 'In dieser Ansicht sind keine Projekte.';
    renderDetail();
    return;
  }
  appsEmpty.classList.add('hidden');

  if (!listState.selectedId || !currentApps.some(a => a.id === listState.selectedId)) {
    listState.selectedId = window.innerWidth > 1100 ? list[0].id : null;
  }

  appsList.innerHTML = `
    <div class="project-row project-head" aria-hidden="true">
      <span></span><span>Projekt</span><span class="col-collection">Sammlung</span><span>Status</span>
      <span class="col-version">Vers.</span><span class="col-expiry">Läuft ab</span><span class="col-updated">Geändert</span>
    </div>
    ${list.map(app => {
      const st = statusInfo(app);
      const problem = hasProblem(app) && app.status !== 'error';
      const exp = expiryText(app);
      const selected = app.id === listState.selectedId;
      return `
        <button type="button" class="project-row ${selected ? 'is-selected' : ''}" role="option" aria-selected="${selected}" data-id="${escapeHtml(app.id)}">
          ${thumbHtml(app)}
          <span class="row-main">
            <span class="row-title">${escapeHtml(app.title || app.subdomain)}${app.pinned ? '<span class="pin-mark" title="Angepinnt">●</span>' : ''}${app.has_password ? '<span class="lock-mark" title="Passwortgeschützt"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="11" width="18" height="11" rx="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg></span>' : ''}</span>
            <span class="row-url">${escapeHtml(app.url.replace(/^https?:\/\//, ''))}</span>
          </span>
          <span class="col-collection">${app.collection ? `<span class="col-dot" style="background:${collectionColor(app.collection)}"></span>${escapeHtml(app.collection)}` : '<span class="text-subdued">–</span>'}</span>
          <span class="row-status status-${st.cls}${problem ? ' has-warning' : ''}"><span class="status-dot ${st.cls}"></span>${problem ? 'Online, Build-Fehler' : st.text}</span>
          <span class="col-version font-mono">v${app.version || 1}</span>
          <span class="col-expiry ${exp.cls}">${exp.text}</span>
          <span class="col-updated">${relativeTime(appUpdatedAt(app))}</span>
        </button>`;
    }).join('')}`;

  renderDetail();
}

appsList.addEventListener('click', (e) => {
  const row = e.target.closest('.project-row[data-id]');
  if (!row) return;
  listState.selectedId = row.dataset.id;
  appsList.querySelectorAll('.project-row[data-id]').forEach(r => {
    const on = r === row;
    r.classList.toggle('is-selected', on);
    r.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  renderDetail();
  if (window.innerWidth <= 1100) {
    document.getElementById('detail-pane').classList.add('is-open');
    requestAnimationFrame(fitDetailPreview);
  }
});

appsList.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...appsList.querySelectorAll('.project-row[data-id]')];
  const idx = rows.indexOf(document.activeElement);
  if (idx === -1) return;
  e.preventDefault();
  const next = rows[Math.max(0, Math.min(rows.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)))];
  next.focus();
  next.click();
});

document.getElementById('view-nav').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-view]');
  if (btn) setView(btn.dataset.view);
});

document.getElementById('filter-type').addEventListener('change', (e) => {
  listState.type = e.target.value;
  renderApps();
});

const sortSelect = document.getElementById('sort-select');
sortSelect.value = listState.sort;
sortSelect.addEventListener('change', (e) => {
  listState.sort = e.target.value;
  try { localStorage.setItem('snaphost_sort', listState.sort); } catch (_) {}
  renderApps();
});

// -------------------------------------------------------------
// Rechte Seite: Vorschau und Aktionen des gewählten Projekts
// -------------------------------------------------------------
let detailDevice = 'desktop';
let detailRenderedFor = null;

function renderDetail() {
  const placeholder = document.getElementById('detail-placeholder');
  const host = document.getElementById('detail-content');
  const app = currentApps.find(a => a.id === listState.selectedId);
  if (!app) {
    placeholder.classList.remove('hidden');
    host.classList.add('hidden');
    host.innerHTML = '';
    detailRenderedFor = null;
    return;
  }
  placeholder.classList.add('hidden');
  host.classList.remove('hidden');

  // Vorschau-iframe nicht bei jeder Aktualisierung neu laden
  const previewKey = `${app.id}|${app.version}|${app.status}|${detailDevice}`;
  const keepPreview = detailRenderedFor === previewKey ? host.querySelector('.detail-preview') : null;

  const st = statusInfo(app);
  const exp = expiryText(app);
  const canPreview = app.status === 'running' || app.status === 'building';
  const typeLabel = app.type === 'docker' ? 'Node / Container' : 'Statische Seite';

  host.innerHTML = `
    <div class="detail-head">
      <button type="button" class="nav-icon-btn detail-back" id="btn-detail-back" aria-label="Zurück zur Liste">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"></polyline></svg>
      </button>
      <span class="status-pill status-${st.cls}"><span class="status-dot ${st.cls}"></span>${st.text}</span>
      <span class="detail-meta">${typeLabel} · v${app.version || 1}</span>
      <div class="segmented-control detail-device" role="group" aria-label="Vorschaugröße">
        <button type="button" class="segment-btn ${detailDevice === 'desktop' ? 'active' : ''}" data-device="desktop" aria-label="Desktop-Vorschau">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="13" rx="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line></svg>
        </button>
        <button type="button" class="segment-btn ${detailDevice === 'mobile' ? 'active' : ''}" data-device="mobile" aria-label="Handy-Vorschau">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="7" y="2" width="10" height="20" rx="2"></rect></svg>
        </button>
      </div>
    </div>

    <div class="detail-preview-slot"></div>

    <div class="detail-title-block">
      <h2>${escapeHtml(app.title || app.subdomain)}</h2>
      <div class="detail-url">
        <a href="${escapeHtml(app.url)}" target="_blank" rel="noopener">${escapeHtml(app.url)}</a>
        <button type="button" class="icon-action-btn" data-act="copy" aria-label="Link kopieren" title="Link kopieren">${ICONS.copy}</button>
        <button type="button" class="icon-action-btn" data-act="qr" aria-label="QR-Code zeigen" title="QR-Code">${ICONS.qr}</button>
        <a href="${escapeHtml(app.url)}" target="_blank" rel="noopener" class="icon-action-btn" aria-label="Im neuen Tab öffnen" title="Im neuen Tab öffnen">${ICONS.external}</a>
      </div>
      <span class="detail-expiry ${exp.cls}">${app.expires_at ? `Läuft ${exp.text} ab und wird dann gelöscht.` : 'Dauerhaft online.'}${app.has_password ? ' · Passwortgeschützt' : ''}</span>
    </div>

    ${hasProblem(app) ? `
      <div class="detail-problem">
        <strong>${app.status === 'error' ? 'Fehler' : 'Letzter Build fehlgeschlagen'}</strong>
        <span>${escapeHtml(app.status_message || 'Build- oder Startfehler.')}</span>
        <button type="button" class="link-btn" data-act="logs">Logs öffnen</button>
      </div>` : ''}

    <div class="detail-actions">
      <button type="button" class="btn btn-primary" data-act="upload">Neue Version hochladen</button>
      <button type="button" class="btn btn-secondary" data-act="${app.expires_at ? 'permanent' : 'pin'}">${app.expires_at ? 'Dauerhaft machen' : (app.pinned ? 'Nicht mehr anpinnen' : 'Anpinnen')}</button>
      <button type="button" class="btn btn-secondary" data-act="logs">Logs &amp; Daten</button>
      <button type="button" class="btn btn-secondary" data-act="settings">Einstellungen</button>
    </div>
    ${app.expires_at ? `<button type="button" class="link-btn detail-pin-link" data-act="pin">${app.pinned ? 'Nicht mehr anpinnen' : 'Anpinnen'}</button>` : ''}

    <div class="detail-section">
      <label class="detail-label" for="detail-collection">Sammlung</label>
      <div class="detail-collection-row">
        <input type="text" id="detail-collection" list="collection-options" maxlength="40" placeholder="Keine – z. B. Spiele" value="${escapeHtml(app.collection || '')}">
        <button type="button" class="btn btn-secondary btn-sm" data-act="collection">Speichern</button>
      </div>
    </div>

    <div class="detail-section">
      <div class="detail-label-row"><span class="detail-label">Versionen</span><button type="button" class="link-btn" data-act="versions">alle anzeigen</button></div>
      <div id="detail-versions" class="detail-versions"><span class="text-subdued">Lade …</span></div>
    </div>
  `;

  const slot = host.querySelector('.detail-preview-slot');
  if (keepPreview) {
    slot.replaceWith(keepPreview);
  } else if (canPreview) {
    slot.outerHTML = `
      <div class="detail-preview device-${detailDevice}">
        <div class="detail-preview-frame"><iframe src="${escapeHtml(app.url)}" title="Vorschau von ${escapeHtml(app.title || app.subdomain)}" loading="lazy"></iframe></div>
        <button type="button" class="detail-preview-expand" data-act="preview" aria-label="Große Vorschau öffnen" title="Große Vorschau">${ICONS.preview}</button>
      </div>`;
  } else {
    slot.outerHTML = `<div class="detail-preview detail-preview-off">${thumbHtml(app, 'large')}<span>${app.status === 'stopped' ? 'Das Projekt ist gestoppt.' : app.status === 'expired' ? 'Das Projekt ist abgelaufen.' : 'Keine Vorschau verfügbar.'}</span></div>`;
  }
  detailRenderedFor = previewKey;
  fitDetailPreview();
  loadDetailVersions(app);
}

// Die Vorschau zeigt die Seite in echter Breite (1280 bzw. 390 px) und skaliert sie auf den Platz
function fitDetailPreview() {
  const frame = document.querySelector('#detail-content .detail-preview-frame');
  const iframe = frame?.querySelector('iframe');
  if (!frame || !iframe || !frame.clientWidth) return;
  const baseWidth = detailDevice === 'mobile' ? 390 : 1280;
  iframe.style.transform = `scale(${frame.clientWidth / baseWidth})`;
}
window.addEventListener('resize', fitDetailPreview);

async function loadDetailVersions(app) {
  const el = document.getElementById('detail-versions');
  if (!el) return;
  try {
    const res = await fetch(`/api/apps/${encodeURIComponent(app.id)}/deployments`);
    const data = await res.json();
    if (listState.selectedId !== app.id) return;
    const list = (data.deployments || []).slice().sort((a, b) => b.version - a.version).slice(0, 4);
    if (list.length === 0) {
      el.innerHTML = `<div class="detail-version is-live"><span class="version-dot"></span><span class="font-mono">v${app.version || 1}</span><span class="detail-version-when">${relativeTime(app.created_at)}</span><span class="detail-version-act">live</span></div>`;
      return;
    }
    el.innerHTML = list.map(v => {
      const live = v.version === app.version;
      return `<div class="detail-version ${live ? 'is-live' : ''}">
        <span class="version-dot"></span>
        <span class="font-mono">v${v.version}</span>
        <span class="detail-version-when">${relativeTime(v.created_at)}</span>
        ${live ? '<span class="detail-version-act">live</span>' : `<button type="button" class="link-btn" data-rollback="${v.version}">Zurück zu dieser</button>`}
      </div>`;
    }).join('');
  } catch (_) {
    el.innerHTML = '<span class="text-subdued">Versionen konnten nicht geladen werden.</span>';
  }
}

async function patchApp(app, body, successMsg) {
  try {
    const res = await fetch(`/api/apps/${encodeURIComponent(app.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Speichern fehlgeschlagen');
    if (successMsg) showToast(successMsg, 'success');
    await loadApps();
    return true;
  } catch (err) {
    showToast(err.message || 'Netzwerkfehler', 'error');
    return false;
  }
}

document.getElementById('detail-pane').addEventListener('click', (e) => {
  const app = currentApps.find(a => a.id === listState.selectedId);
  if (!app) return;
  if (e.target.closest('#btn-detail-back')) {
    document.getElementById('detail-pane').classList.remove('is-open');
    return;
  }
  const deviceBtn = e.target.closest('[data-device]');
  if (deviceBtn) {
    detailDevice = deviceBtn.dataset.device;
    renderDetail();
    return;
  }
  const rb = e.target.closest('[data-rollback]');
  if (rb) {
    rollbackToVersion(app.id, parseInt(rb.dataset.rollback, 10));
    return;
  }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  switch (act) {
    case 'copy': copyToClipboard(app.url, 'Link kopiert'); break;
    case 'qr': openQrModal(app.url, app.subdomain); break;
    case 'preview': openLivePreview(app.url, app.subdomain); break;
    case 'upload': openDeployModal({ app }); break;
    case 'logs': openAppDetails(app.id, 'logs'); break;
    case 'settings': openAppDetails(app.id, 'tab-details-settings'); break;
    case 'versions': openAppDetails(app.id, 'versions'); break;
    case 'permanent': patchApp(app, { ttl: 'permanent' }, `${app.title || app.subdomain} bleibt jetzt dauerhaft online`); break;
    case 'pin': patchApp(app, { pinned: !app.pinned }, app.pinned ? 'Nicht mehr angepinnt' : 'Angepinnt'); break;
    case 'collection': {
      const value = document.getElementById('detail-collection').value.trim();
      patchApp(app, { collection: value }, value ? `In Sammlung „${value}“ verschoben` : 'Aus der Sammlung entfernt');
      break;
    }
  }
});

document.getElementById('detail-pane').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'detail-collection') {
    e.preventDefault();
    document.querySelector('#detail-pane [data-act="collection"]')?.click();
  }
});

appsSearch.addEventListener('input', () => renderApps());
btnRefreshApps.addEventListener('click', loadApps);

async function loadApps() {
  try {
    const res = await fetch('/api/apps');
    if (res.status === 401) return showLoginView();
    const data = await res.json();
    if (data.success) {
      currentApps = data.apps;
      renderApps();
    }
  } catch (err) {
    console.error('Fehler beim Abrufen der Projekte', err);
    showToast('Projekte konnten nicht geladen werden', 'error');
  }
}

// Ablaufzeiten in der Liste regelmäßig auffrischen
setInterval(() => {
  appsList.querySelectorAll('.project-row[data-id]').forEach(row => {
    const app = currentApps.find(a => a.id === row.dataset.id);
    const cell = row.querySelector('.col-expiry');
    if (app && cell) {
      const exp = expiryText(app);
      cell.textContent = exp.text;
      cell.className = `col-expiry ${exp.cls}`;
    }
  });
}, 30000);

// Im Hintergrund aktuell halten (z. B. wenn eine KI per CLI deployt)
setInterval(() => {
  if (!document.hidden && !appView.classList.contains('hidden')) loadApps();
}, 20000);

// -------------------------------------------------------------
// Upload-Fenster: neues Projekt oder neue Version
// -------------------------------------------------------------
const modalDeploy = document.getElementById('modal-deploy');
const deployCollection = document.getElementById('deploy-collection');
let deployTargetApp = null;

function resetDeployForm() {
  selectedFile = null;
  fileInput.value = '';
  rawHtmlInput.value = '';
  deploySubdomain.value = '';
  deploySubdomain.disabled = false;
  deployCollection.value = '';
  fileSelectedName.textContent = 'ZIP-Archive (Builds, Node.js-Server) oder einzelne .html-Dateien';
  fileSelectedName.style.color = '';
  btnDeploySubmit.innerHTML = DEPLOY_BUTTON_HTML;
  btnDeploySubmit.disabled = true;
}

window.openDeployModal = function({ app = null, file = null } = {}) {
  resetDeployForm();
  deployTargetApp = app;
  const hint = document.getElementById('deploy-update-hint');
  document.getElementById('deploy-modal-title').textContent = app ? `Neue Version: ${app.title || app.subdomain}` : 'Neues Projekt';
  if (app) {
    deploySubdomain.value = app.subdomain;
    deploySubdomain.disabled = true;
    deployCollection.value = app.collection || '';
    deployTtl.value = app.expires_at ? ([...deployTtl.options].some(o => o.value === app.ttl) ? app.ttl : '24h') : 'permanent';
    deployType.value = app.type === 'docker' ? 'docker' : 'static';
    hint.textContent = `Ersetzt den Inhalt von ${app.subdomain}. Die aktuelle Version v${app.version || 1} bleibt zum Zurückholen erhalten.`;
    hint.style.display = '';
  } else {
    hint.style.display = 'none';
    deployTtl.value = '24h';
    deployType.value = 'auto';
    if (listState.view.startsWith('col:')) deployCollection.value = listState.view.slice(4);
  }
  switchTab('tab-file');
  modalDeploy.classList.remove('hidden');
  if (file) handleFileSelect(file);
};

document.getElementById('btn-new-deploy').addEventListener('click', () => openDeployModal());
document.getElementById('btn-empty-deploy').addEventListener('click', () => openDeployModal());

// Datei irgendwo ins Fenster ziehen
const globalDrop = document.getElementById('global-drop-overlay');
let dragDepth = 0;
function isFileDrag(e) {
  return [...(e.dataTransfer?.types || [])].includes('Files');
}
window.addEventListener('dragenter', (e) => {
  if (!isFileDrag(e) || appView.classList.contains('hidden') || !modalDeploy.classList.contains('hidden')) return;
  dragDepth++;
  globalDrop.classList.remove('hidden');
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) globalDrop.classList.add('hidden');
});
window.addEventListener('dragover', (e) => {
  if (isFileDrag(e)) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  dragDepth = 0;
  globalDrop.classList.add('hidden');
  if (!modalDeploy.classList.contains('hidden') || appView.classList.contains('hidden')) return;
  const file = e.dataTransfer.files[0];
  if (file) openDeployModal({ file });
});

// Erfolgsfenster nach dem Hochladen
function showDeploySuccess(app, seconds, isUpdate) {
  const url = app.url;
  document.getElementById('success-title').textContent = `${app.title || app.subdomain} ist live.`;
  document.getElementById('success-status-text').textContent = `Online nach ${seconds} ${seconds === 1 ? 'Sekunde' : 'Sekunden'}${isUpdate ? ` · Version ${app.version}` : ''}`;
  const link = document.getElementById('success-link');
  link.href = url;
  link.textContent = url;
  document.getElementById('success-open').href = url;
  document.getElementById('success-qr').src = `/api/qr?text=${encodeURIComponent(url)}`;
  const exp = expiryText(app);
  document.getElementById('success-meta').textContent = app.expires_at
    ? `Läuft ${exp.text} ab. Unter „Dauerhaft machen“ bleibt es online.`
    : 'Dauerhaft online.';
  document.getElementById('btn-success-copy').onclick = () => copyToClipboard(url, 'Link kopiert');
  document.getElementById('btn-success-details').onclick = () => {
    document.getElementById('modal-deploy-success').classList.add('hidden');
    listState.selectedId = app.id;
    if (listState.view !== 'all' && !filteredApps().some(a => a.id === app.id)) setView('all');
    else renderApps();
    if (window.innerWidth <= 1100) document.getElementById('detail-pane').classList.add('is-open');
  };
  document.getElementById('modal-deploy-success').classList.remove('hidden');
}

// -------------------------------------------------------------
// Live Inspector Preview Modal
// -------------------------------------------------------------
window.openLivePreview = function(url, subdomain) {
  previewTitle.textContent = `Vorschau: ${subdomain}`;
  previewIframe.src = url;
  btnPreviewExternal.href = url;
  setPreviewDevice('desktop');
  modalPreview.classList.remove('hidden');
};

btnPreviewReload.addEventListener('click', () => {
  const current = previewIframe.src;
  previewIframe.src = 'about:blank';
  setTimeout(() => previewIframe.src = current, 40);
});

viewportBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const device = btn.getAttribute('data-device');
    setPreviewDevice(device);
  });
});

function setPreviewDevice(device) {
  viewportBtns.forEach(b => b.classList.remove('active'));
  document.querySelector(`.viewport-btn[data-device="${device}"]`)?.classList.add('active');

  deviceFrameContainer.className = 'device-frame ' + device;
}

// -------------------------------------------------------------
// QR Code Display Modal
// -------------------------------------------------------------
window.openQrModal = function(url, subdomain) {
  qrAppName.textContent = `Scanne den Code, um ${subdomain} auf dem Handy zu öffnen:`;
  qrUrlText.textContent = url;
  // High contrast clean QR code for phone cameras
  const encoded = encodeURIComponent(url);
  qrImage.src = `/api/qr?text=${encoded}`;

  btnQrCopy.onclick = () => copyToClipboard(url, 'Link kopiert');
  modalQrcode.classList.remove('hidden');
};

// -------------------------------------------------------------
// App Management Actions (Delete)
// -------------------------------------------------------------
window.deleteApp = async function(id, subdomain) {
  if (!confirm(`'${subdomain}' wirklich löschen? Dateien, Versionen und Daten werden entfernt.`)) return;

  try {
    const res = await fetch(`/api/apps/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) {
      showToast(`'${subdomain}' wurde entfernt`, 'success');
      loadApps();
    } else {
      showToast(data.error || 'Löschvorgang fehlgeschlagen', 'error');
    }
  } catch (_) {
    showToast('Netzwerkfehler', 'error');
  }
};

// -------------------------------------------------------------
// AI Guide Modal & Specification Prompt
// -------------------------------------------------------------
const btnCopyAiPrompt = document.getElementById('btn-copy-ai-prompt');
const btnCopyAiLabel = document.getElementById('btn-copy-ai-label');
const btnDownloadAiPrompt = document.getElementById('btn-download-ai-prompt');
const codeAiPrompt = document.getElementById('code-ai-prompt');
const btnPromptModeCli = document.getElementById('btn-prompt-mode-cli');
const btnPromptModeApi = document.getElementById('btn-prompt-mode-api');
const aiPromptModeHint = document.getElementById('ai-prompt-mode-hint');

let currentAiPromptMode = 'cli'; // 'cli' (default) or 'api'
let cachedDeployMd = '';
let cachedDeployCliMd = '';

function getQuickstartServerUrl() {
  if (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null') {
    return window.location.origin;
  }
  if (systemInfo.deployEndpoint) {
    return systemInfo.deployEndpoint.replace(/\/api\/deploy$/, '');
  }
  if (systemInfo.adminSubdomain && systemInfo.rootDomain && systemInfo.rootDomain !== 'localhost') {
    return `https://${systemInfo.adminSubdomain}.${systemInfo.rootDomain}`;
  }
  const root = systemInfo.rootDomain || 'localhost:3000';
  const protocol = (root.includes('localhost') || root.includes('127.0.0.1')) ? 'http://' : 'https://';
  return `${protocol}${root}`;
}

// Fill the server's DEPLOY-CLI.md / DEPLOY.md template. Keys are never embedded:
// the prompt always refers to $DEPLOY_TOKEN.
function fillPromptTemplate(rawMd, serverUrl, appsDomain) {
  if (!rawMd) return 'Anleitung wird geladen …';
  const hostOnly = serverUrl.replace(/^https?:\/\//, '');
  return rawMd
    .replace(/https:\/\/DEINE_SNAPHOST_DOMAIN/g, serverUrl)
    .replace(/<slug>\.DEINE_SNAPHOST_DOMAIN/g, `<slug>.${appsDomain}`)
    .replace(/DEINE_SNAPHOST_DOMAIN/g, hostOnly)
    .replace(/DEIN_API_KEY/g, '$DEPLOY_TOKEN');
}

function setAiPromptMode(mode) {
  currentAiPromptMode = mode;
  if (btnPromptModeCli) btnPromptModeCli.classList.toggle('active', mode === 'cli');
  if (btnPromptModeApi) btnPromptModeApi.classList.toggle('active', mode === 'api');

  if (aiPromptModeHint) {
    if (mode === 'cli') {
      aiPromptModeHint.innerHTML = '<strong style="color:var(--text-primary);">Empfohlen:</strong> CLI-Dokumentation für <code>npx snaphost</code>. Das Token wird automatisch lokal aus <code>~/.snaphost/config.json</code> geladen.';
    } else {
      aiPromptModeHint.innerHTML = '<strong style="color:var(--text-primary);">Klassische REST-API:</strong> Direkte HTTP-Aufrufe mit cURL. Der API-Schlüssel wird im Authorization-Header übergeben.';
    }
  }

  renderAiPrompt();
}

btnPromptModeCli?.addEventListener('click', () => setAiPromptMode('cli'));
btnPromptModeApi?.addEventListener('click', () => setAiPromptMode('api'));

function renderAiPrompt() {
  const codeEl = document.getElementById('code-ai-prompt');
  if (!codeEl) return;
  const serverUrl = getQuickstartServerUrl();
  const hostOnly = serverUrl.replace(/^https?:\/\//, '');
  const appsDomain = systemInfo.rootDomain && systemInfo.rootDomain !== 'localhost' ? systemInfo.rootDomain : hostOnly;
  codeEl.textContent = fillPromptTemplate(currentAiPromptMode === 'cli' ? cachedDeployCliMd : cachedDeployMd, serverUrl, appsDomain);
}

async function updateAiPromptGuide() {
  renderAiPrompt();

  const fetches = [];
  if (!cachedDeployCliMd) {
    fetches.push(
      fetch('/DEPLOY-CLI.md')
        .then(r => r.ok ? r.text() : '')
        .then(t => { if (t) cachedDeployCliMd = t; })
        .catch(() => {})
    );
  }
  if (!cachedDeployMd) {
    fetches.push(
      fetch('/DEPLOY.md')
        .then(r => r.ok ? r.text() : '')
        .then(t => { if (t) cachedDeployMd = t; })
        .catch(() => {})
    );
  }

  if (fetches.length > 0) {
    await Promise.all(fetches);
    renderAiPrompt();
  }
}

if (btnCopyAiPrompt) {
  btnCopyAiPrompt.addEventListener('click', () => {
    const text = codeAiPrompt ? codeAiPrompt.textContent : '';
    if (!text) return;
    const modeLabel = currentAiPromptMode === 'cli' ? 'CLI-Prompt' : 'API-Prompt';
    copyToClipboard(text, `${modeLabel} in Zwischenablage kopiert`);
    if (btnCopyAiLabel) {
      const origText = btnCopyAiLabel.textContent;
      btnCopyAiLabel.textContent = 'Kopiert!';
      setTimeout(() => { btnCopyAiLabel.textContent = origText; }, 2000);
    }
  });
}

if (btnDownloadAiPrompt) {
  btnDownloadAiPrompt.addEventListener('click', () => {
    const text = codeAiPrompt ? codeAiPrompt.textContent : '';
    if (!text) return;
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = currentAiPromptMode === 'cli' ? 'DEPLOY-CLI.md' : 'DEPLOY.md';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`${a.download} heruntergeladen`, 'success');
  });
}

// -------------------------------------------------------------
// Tokens Management
// -------------------------------------------------------------
const newKeySuccessBox = document.getElementById('new-key-success-box');
const newKeyTokenDisplay = document.getElementById('new-key-token-display');
const btnCopyNewKey = document.getElementById('btn-copy-new-key');
const btnCloseKeyAlert = document.getElementById('btn-close-key-alert');

if (btnCloseKeyAlert && newKeySuccessBox) {
  btnCloseKeyAlert.addEventListener('click', () => {
    newKeySuccessBox.classList.add('hidden');
  });
}

async function loadApiKeys() {
  const list = document.getElementById('api-keys-list');
  try {
    const res = await fetch('/api/keys');
    const data = await res.json();
    if (data.success) {
      if (!data.keys || data.keys.length === 0) {
        list.innerHTML = '<p class="text-subdued" style="text-align:center;padding:1.5rem 0;">Keine API-Tokens hinterlegt. Erstellen Sie oben einen neuen Schlüssel für Automatisierungen.</p>';
        return;
      }
      list.innerHTML = data.keys.map(k => {
        const createdDate = k.created_at ? new Date(k.created_at).toLocaleDateString('de-DE') : '--';
        const lastUsed = k.last_used_at ? new Date(k.last_used_at).toLocaleString('de-DE') : 'Noch nie';
        const displayPrefix = k.prefix || (k.key ? k.key.slice(0, 16) + '...' : 'sh_live_...');

        return `
          <div class="token-row">
            <div class="token-meta">
              <div class="token-name">
                <span>${escapeHtml(k.name)}</span>
              </div>
              <span class="token-hash">${escapeHtml(displayPrefix)}</span>
              <div class="token-usage-info">
                <span>Erstellt: ${createdDate}</span>
                <span>&bull;</span>
                <span>Zuletzt verwendet: ${lastUsed}</span>
              </div>
            </div>
            <div class="token-actions">
              <button class="btn btn-danger btn-sm" data-delete-key="${escapeHtml(k.id)}" data-key-name="${escapeHtml(k.name)}">
                <span>Widerrufen</span>
              </button>
            </div>
          </div>
        `;
      }).join('');
    }
  } catch (err) {
    list.innerHTML = '<p class="text-subdued">Fehler beim Laden der Schlüssel.</p>';
  }
}

document.getElementById('create-key-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nameInput = document.getElementById('new-key-name');
  const name = nameInput.value.trim();
  if (!name) return;

  try {
    const res = await fetch('/api/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    const data = await res.json();
    if (data.success && data.key) {
      showToast('API-Schlüssel erfolgreich generiert', 'success');
      nameInput.value = '';

      // Show one-time plaintext token alert
      if (data.key.rawToken && newKeySuccessBox && newKeyTokenDisplay) {
        newKeyTokenDisplay.textContent = data.key.rawToken;
        newKeySuccessBox.classList.remove('hidden');
        if (btnCopyNewKey) {
          btnCopyNewKey.onclick = () => copyToClipboard(data.key.rawToken, 'API-Schlüssel kopiert');
        }
      }

      loadApiKeys();
      loadSystemInfo();
    } else {
      showToast(data.error || 'Fehler beim Generieren', 'error');
    }
  } catch (_) {
    showToast('Fehler beim Generieren', 'error');
  }
});

document.getElementById('api-keys-list')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-delete-key]');
  if (btn) deleteApiKey(btn.dataset.deleteKey, btn.dataset.keyName);
});

window.deleteApiKey = async function(id, name = 'diesen') {
  if (!confirm(`Möchten Sie den API-Schlüssel '${name}' wirklich unwiderruflich widerrufen / sperren? Alle Skripte und Agenten, die diesen Schlüssel nutzen, verlieren sofort den Zugriff.`)) return;
  try {
    const res = await fetch(`/api/keys/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.success) {
      showToast('API-Schlüssel widerrufen', 'info');
      loadApiKeys();
      loadSystemInfo();
    } else {
      showToast(data.error || 'Fehler beim Widerrufen', 'error');
    }
  } catch (_) {
    showToast('Fehler beim Widerrufen', 'error');
  }
};

// -------------------------------------------------------------
// Comprehensive Site Inspector & Settings Modal
// -------------------------------------------------------------
let activeInspectorApp = null;
let logRefreshInterval = null;

window.openAppDetails = async function(appId, initialTab = 'overview') {
  try {
    const res = await fetch(`/api/apps/${appId}`);
    const data = await res.json();
    if (!data.success || !data.app) {
      showToast(data.error || 'Deployment nicht gefunden', 'error');
      return;
    }

    const app = data.app;
    activeInspectorApp = app;

    // Populate Inspector Header
    document.getElementById('details-app-title').textContent = app.title || app.subdomain;
    
    const pill = document.getElementById('details-status-pill');
    const { text: statusText, cls: statusClass } = statusInfo(app);
    pill.className = `status-badge ${statusClass}`;
    pill.textContent = statusText;

    const typeTag = document.getElementById('details-type-tag');
    typeTag.className = `badge-tag ${app.type}`;
    typeTag.textContent = app.type === 'static' ? 'Statische Seite' : 'Container (Node/WS)';

    document.getElementById('details-version-badge').textContent = `v${app.version || 1}`;

    const lockBadge = document.getElementById('details-lock-badge');
    if (app.has_password) {
      lockBadge.classList.remove('hidden');
    } else {
      lockBadge.classList.add('hidden');
    }

    const link = document.getElementById('details-app-link');
    link.href = app.url;
    link.textContent = app.url;

    document.getElementById('btn-details-copy-url').onclick = () => copyToClipboard(app.url, 'URL kopiert');

    // Populate Overview Tab
    const errorBox = document.getElementById('details-error-box');
    const errorText = document.getElementById('details-error-text');
    if (hasProblem(app)) {
      errorBox.classList.remove('hidden');
      errorBox.classList.toggle('is-warning', app.status === 'running');
      document.getElementById('details-error-title').textContent = app.status === 'running'
        ? 'Letzter Build fehlgeschlagen, die vorherige Version läuft weiter'
        : 'Fehler beim Bauen oder Ausführen';
      errorText.textContent = app.status_message || 'Beim Build- oder Startprozess ist ein Fehler aufgetreten.';
    } else {
      errorBox.classList.add('hidden');
    }

    document.getElementById('kv-status').innerHTML = `<span class="status-dot ${statusClass}"></span> ${statusText}`;
    const timeInfo = formatRemainingTime(app.expires_at);
    document.getElementById('kv-ttl').textContent = timeInfo.text;
    document.getElementById('kv-version').textContent = `v${app.version || 1}`;
    document.getElementById('kv-password').textContent = app.has_password ? 'Aktiv (Geschützt)' : 'Öffentlich';
    document.getElementById('kv-last-hit').textContent = app.last_hit_at ? new Date(app.last_hit_at).toLocaleString('de-DE') : 'Noch nie';
    document.getElementById('kv-created-at').textContent = app.created_at ? new Date(app.created_at).toLocaleString('de-DE') : '--';
    document.getElementById('kv-container-id').textContent = app.container_id ? app.container_id.slice(0, 12) : (app.type === 'static' ? 'Keiner (Statisch)' : '--');
    document.getElementById('kv-port').textContent = app.type === 'static' ? 'N/A' : (app.container_port || 3000);

    const powerLabel = document.getElementById('btn-action-power-label');
    powerLabel.textContent = app.status === 'stopped' ? 'Wieder online stellen' : 'Offline nehmen';
    document.getElementById('btn-action-open').href = app.url;

    const downloadBtn = document.getElementById('btn-action-download');
    if (downloadBtn) {
      downloadBtn.href = `/api/apps/${app.id}/download`;
      downloadBtn.download = `${app.subdomain}-v${app.version || 1}.zip`;
    }

    const dataDownloadBtn = document.getElementById('btn-data-download');
    if (dataDownloadBtn) {
      dataDownloadBtn.href = `/api/apps/${app.id}/data/download`;
      dataDownloadBtn.download = `${app.subdomain}-data.zip`;
    }

    // Populate Settings Tab Fields
    document.getElementById('settings-title').value = app.title || '';
    document.getElementById('settings-subdomain').value = app.subdomain || '';
    document.getElementById('settings-ttl').value = '';
    const pwInput = document.getElementById('settings-password');
    pwInput.value = '';
    pwInput.placeholder = app.has_password ? 'Gesetzt. Leer lassen, um es zu behalten' : 'leer = öffentlich zugänglich';
    document.getElementById('settings-password-remove').checked = false;
    document.getElementById('settings-password-remove-row').classList.toggle('hidden', !app.has_password);
    document.getElementById('settings-spa').checked = !!app.spa;

    const dockerGroup = document.getElementById('details-docker-settings-group');
    if (app.type === 'docker') {
      dockerGroup.classList.remove('hidden');
      document.getElementById('settings-port').value = app.container_port || '';
      document.getElementById('settings-start').value = app.start_cmd || '';
      document.getElementById('settings-build').value = app.build_cmd || '';
      document.getElementById('settings-env').value = envToLines(app.env_vars);
    } else {
      dockerGroup.classList.add('hidden');
    }

    // Switch tab and display modal or fullpage
    switchInspectorTab(initialTab);
    if (!isFullpageActive) {
      document.getElementById('modal-app-details').classList.remove('hidden');
    } else {
      if (fullpageTitle) fullpageTitle.textContent = app.title || app.subdomain;
      if (fullpageExternalLink) fullpageExternalLink.href = app.url;
      if (fullpageStatusPill) {
        fullpageStatusPill.className = `status-badge ${statusClass}`;
        fullpageStatusPill.textContent = statusText;
      }
    }
  } catch (err) {
    showToast('Fehler beim Laden der App-Details', 'error');
  }
};

// env_vars is stored as JSON; the dashboard edits it as KEY=VALUE lines
function envToLines(envJson) {
  if (!envJson) return '';
  try {
    const obj = typeof envJson === 'string' ? JSON.parse(envJson) : envJson;
    return Object.entries(obj || {}).map(([k, v]) => `${k}=${v}`).join('\n');
  } catch (_) {
    return String(envJson);
  }
}

function switchInspectorTab(targetKey) {
  const targetId = targetKey.startsWith('tab-details-') ? targetKey : `tab-details-${targetKey}`;

  document.querySelectorAll('.inspector-tab-btn').forEach(btn => {
    if (btn.getAttribute('data-tab-target') === targetId) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  document.querySelectorAll('.inspector-tab-pane').forEach(pane => {
    if (pane.id === targetId) {
      pane.classList.remove('hidden');
    } else {
      pane.classList.add('hidden');
    }
  });

  if (targetId === 'tab-details-versions' && activeInspectorApp) {
    loadInspectorVersions(activeInspectorApp.id);
  } else if (targetId === 'tab-details-logs' && activeInspectorApp) {
    loadInspectorLogs(activeInspectorApp.id);
    startLogPolling();
  } else if (targetId === 'tab-details-data') {
    stopLogPolling();
    const idToLoad = activeInspectorApp?.id || activeInspectorApp?.subdomain;
    if (idToLoad) {
      loadAppData(idToLoad);
    }
  } else {
    stopLogPolling();
  }
}

document.querySelectorAll('.inspector-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-tab-target');
    switchInspectorTab(target);
  });
});

document.getElementById('btn-details-open-logs').addEventListener('click', () => {
  switchInspectorTab('tab-details-logs');
});

// Inspector Overview Actions (Power, Restart, Rebuild, Preview, QR)
document.getElementById('btn-action-power').addEventListener('click', async () => {
  if (!activeInspectorApp) return;
  const isStopped = activeInspectorApp.status === 'stopped';
  const endpoint = isStopped ? `/api/apps/${activeInspectorApp.id}/restart` : `/api/apps/${activeInspectorApp.id}/stop`;
  try {
    const res = await fetch(endpoint, { method: 'POST' });
    const data = await res.json();
    if (data.success) {
      showToast(isStopped ? 'Anwendung wieder online gestellt' : 'Anwendung offline genommen', 'success');
      await openAppDetails(activeInspectorApp.id, 'overview');
      loadApps();
    } else {
      showToast(data.error || 'Aktion fehlgeschlagen', 'error');
    }
  } catch (_) {
    showToast('Netzwerkfehler', 'error');
  }
});

document.getElementById('btn-action-restart').addEventListener('click', async () => {
  if (!activeInspectorApp) return;
  try {
    const res = await fetch(`/api/apps/${activeInspectorApp.id}/restart`, { method: 'POST' });
    const data = await res.json();
    if (data.success) {
      showToast('Neustart erfolgreich initiiert', 'success');
      await openAppDetails(activeInspectorApp.id, 'overview');
      loadApps();
    } else {
      showToast(data.error || 'Neustart fehlgeschlagen', 'error');
    }
  } catch (_) {
    showToast('Netzwerkfehler', 'error');
  }
});

document.getElementById('btn-action-rebuild').addEventListener('click', async () => {
  if (!activeInspectorApp) return;
  try {
    showToast('Rebuild wird im Hintergrund ausgeführt...', 'info');
    const res = await fetch(`/api/apps/${activeInspectorApp.id}/rebuild`, { method: 'POST' });
    const data = await res.json();
    if (data.success) {
      showToast('Rebuild abgeschlossen', 'success');
      await openAppDetails(activeInspectorApp.id, 'tab-details-logs');
      loadApps();
    } else {
      showToast(data.error || 'Rebuild fehlgeschlagen', 'error');
      switchInspectorTab('tab-details-logs');
    }
  } catch (_) {
    showToast('Netzwerkfehler', 'error');
  }
});

document.getElementById('btn-action-preview').addEventListener('click', () => {
  if (!activeInspectorApp) return;
  openLivePreview(activeInspectorApp.url, activeInspectorApp.subdomain);
});

document.getElementById('btn-action-qr').addEventListener('click', () => {
  if (!activeInspectorApp) return;
  openQrModal(activeInspectorApp.url, activeInspectorApp.subdomain);
});

// Inspector Versions Management
async function loadInspectorVersions(appId) {
  const listEl = document.getElementById('details-versions-list');
  const countEl = document.getElementById('details-versions-count');
  listEl.innerHTML = '<div class="text-subdued" style="padding:0.5rem 0;">Lade Versionen...</div>';

  try {
    const res = await fetch(`/api/apps/${appId}/deployments`);
    const data = await res.json();
    if (data.success) {
      const list = data.deployments || [];
      countEl.textContent = list.length || (activeInspectorApp ? 1 : 0);

      if (list.length === 0) {
        listEl.innerHTML = `
          <div class="version-item active">
            <div class="version-meta">
              <span class="version-dot"></span>
              <div>
                <div style="display:flex;align-items:center;gap:0.5rem;">
                  <span class="version-tag">v${activeInspectorApp.version || 1}</span>
                  <span class="badge-tag" style="background:rgba(16,185,129,0.15);color:#34d399;border-color:rgba(16,185,129,0.3);">Live</span>
                </div>
                <div class="version-details">Erstes Deployment &bull; ${new Date(activeInspectorApp.created_at || Date.now()).toLocaleString('de-DE')}</div>
              </div>
            </div>
            <div>
              <span class="text-subdued" style="font-size:0.75rem;">Aktiv</span>
            </div>
          </div>
        `;
        return;
      }

      listEl.innerHTML = list.map(v => {
        const isCurrent = activeInspectorApp && (v.version === activeInspectorApp.version);
        const sizeStr = v.size_bytes ? (v.size_bytes < 1024 * 1024 ? `${(v.size_bytes / 1024).toFixed(1)} KB` : `${(v.size_bytes / (1024 * 1024)).toFixed(2)} MB`) : '';
        const dateStr = v.created_at ? new Date(v.created_at).toLocaleString('de-DE') : '';

        return `
          <div class="version-item ${isCurrent ? 'active' : ''}">
            <div class="version-meta">
              <span class="version-dot"></span>
              <div>
                <div style="display:flex;align-items:center;gap:0.5rem;">
                  <span class="version-tag">v${v.version}</span>
                  ${isCurrent ? `
                    <span class="badge-tag" style="background:rgba(16,185,129,0.15);color:#34d399;border-color:rgba(16,185,129,0.3);">Live</span>
                  ` : ''}
                </div>
                <div class="version-details">${dateStr}${sizeStr ? ' &bull; ' + sizeStr : ''}</div>
              </div>
            </div>
            <div>
              ${!isCurrent ? `
                <button type="button" class="btn btn-secondary btn-xs" onclick="rollbackToVersion('${appId}', ${v.version})">
                  Rollback aktivieren
                </button>
              ` : `
                <span class="text-subdued" style="font-size:0.75rem;">Aktiv</span>
              `}
            </div>
          </div>
        `;
      }).join('');
    }
  } catch (err) {
    listEl.innerHTML = '<div class="text-subdued">Fehler beim Laden der Versionen.</div>';
  }
}

window.rollbackToVersion = async function(appId, version) {
  if (!confirm(`Möchten Sie wirklich auf Version v${version} zurücksetzen? Die Dateien werden sofort live geschaltet.`)) return;
  try {
    const res = await fetch(`/api/apps/${appId}/rollback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version })
    });
    const data = await res.json();
    if (data.success) {
      showToast(`Erfolgreich auf Version v${version} zurückgesetzt!`, 'success');
      await openAppDetails(appId, 'versions');
      loadApps();
    } else {
      showToast(data.error || 'Rollback fehlgeschlagen', 'error');
    }
  } catch (_) {
    showToast('Netzwerkfehler beim Rollback', 'error');
  }
};

document.getElementById('details-version-upload-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeInspectorApp) return;
  const fileInput = document.getElementById('details-version-file');
  if (!fileInput.files || fileInput.files.length === 0) return;
  const file = fileInput.files[0];

  const submitBtn = document.getElementById('btn-upload-version-submit');
  submitBtn.disabled = true;
  submitBtn.innerHTML = `<span>Lade hoch &amp; deploye...</span>`;

  const formData = new FormData();
  formData.append('file', file);

  try {
    const res = await fetch(`/api/apps/${activeInspectorApp.id}/deploy`, {
      method: 'POST',
      body: formData
    });
    const data = await res.json();
    if (data.success) {
      showToast(`Neue Version ${data.version ? 'v' + data.version : ''} erfolgreich aktiviert!`, 'success');
      fileInput.value = '';
      await openAppDetails(activeInspectorApp.id, 'versions');
      loadApps();
    } else {
      showToast(data.error || 'Upload fehlgeschlagen', 'error');
    }
  } catch (_) {
    showToast('Netzwerkfehler beim Hochladen', 'error');
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg> <span>Version hochladen &amp; aktivieren</span>`;
  }
});

// Inspector Logs Management
async function loadInspectorLogs(appId) {
  if (!appId) return;
  const logsContent = document.getElementById('details-logs-content');
  const tail = document.getElementById('details-log-tail').value || 150;
  try {
    const res = await fetch(`/api/apps/${appId}/logs?tail=${tail}`);
    const data = await res.json();
    if (data.success) {
      logsContent.textContent = data.logs || 'Keine Log-Einträge vorhanden.';
      logsContent.scrollTop = logsContent.scrollHeight;
    }
  } catch (err) {
    logsContent.textContent = 'Fehler beim Abrufen der Logs.';
  }
}

function startLogPolling() {
  stopLogPolling();
  const autoCheckbox = document.getElementById('details-log-autorefresh');
  if (!autoCheckbox || !autoCheckbox.checked) return;
  logRefreshInterval = setInterval(() => {
    const modal = document.getElementById('modal-app-details');
    const logsPane = document.getElementById('tab-details-logs');
    if (!modal.classList.contains('hidden') && !logsPane.classList.contains('hidden') && activeInspectorApp) {
      loadInspectorLogs(activeInspectorApp.id);
    } else {
      stopLogPolling();
    }
  }, 3000);
}

function stopLogPolling() {
  if (logRefreshInterval) {
    clearInterval(logRefreshInterval);
    logRefreshInterval = null;
  }
}

document.getElementById('details-log-tail').addEventListener('change', () => {
  if (activeInspectorApp) loadInspectorLogs(activeInspectorApp.id);
});

document.getElementById('details-log-autorefresh').addEventListener('change', (e) => {
  if (e.target.checked) startLogPolling();
  else stopLogPolling();
});

document.getElementById('btn-details-logs-refresh').addEventListener('click', () => {
  if (activeInspectorApp) loadInspectorLogs(activeInspectorApp.id);
});

document.getElementById('btn-details-logs-copy').addEventListener('click', () => {
  const content = document.getElementById('details-logs-content').textContent;
  copyToClipboard(content, 'Logs kopiert');
});

// -------------------------------------------------------------
// Inspector Data & Database Management
// -------------------------------------------------------------
window.loadAppData = async function(appId) {
  const targetAppId = appId || activeInspectorApp?.id || activeInspectorApp?.subdomain;
  if (!targetAppId) return;

  const sizeEl = document.getElementById('data-total-size');
  const countEl = document.getElementById('data-file-count');
  const statusEl = document.getElementById('data-sqlite-status');
  const filesListEl = document.getElementById('data-files-list');
  const sqliteCard = document.getElementById('data-sqlite-card');

  if (statusEl) statusEl.innerHTML = '<span class="status-dot building"></span> Lade Status...';
  if (filesListEl && !filesListEl.querySelector('table')) {
    filesListEl.innerHTML = '<div class="text-subdued" style="font-size:0.85rem;padding:0.5rem 0;">Lade Dateien...</div>';
  }

  try {
    const res = await fetch(`/api/apps/${targetAppId}/data`);
    const data = await res.json();
    if (!data.ok && !data.success) {
      const errMsg = data.error || 'Fehler beim Laden';
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--status-danger, #f87171);">${escapeHtml(errMsg)}</span>`;
      if (filesListEl) filesListEl.innerHTML = `<div class="text-subdued" style="color:var(--status-danger, #f87171);font-size:0.85rem;padding:0.5rem 0;">${escapeHtml(errMsg)}</div>`;
      return;
    }

    const st = data.storage;
    const kb = (st.totalSizeBytes / 1024).toFixed(1);
    if (sizeEl) sizeEl.textContent = st.totalSizeBytes < 1024 * 1024 ? `${kb} KB` : `${(st.totalSizeBytes / (1024 * 1024)).toFixed(2)} MB`;
    if (countEl) countEl.textContent = `${st.fileCount} Datei${st.fileCount === 1 ? '' : 'en'}`;

    // Render Files List
    if (filesListEl) {
      if (!st.files || st.files.length === 0) {
        filesListEl.innerHTML = '<div class="text-subdued" style="font-size:0.85rem;padding:0.5rem 0;">Noch keine Dateien im <code>/data</code>-Verzeichnis abgelegt.</div>';
      } else {
        filesListEl.innerHTML = `
          <table class="apps-table" style="font-size:0.8rem;margin:0;">
            <thead>
              <tr>
                <th>Datei</th>
                <th>Pfad</th>
                <th>Größe</th>
                <th>Zuletzt geändert</th>
              </tr>
            </thead>
            <tbody>
              ${st.files.map(f => {
                const sz = f.sizeBytes < 1024 ? `${f.sizeBytes} B` : (f.sizeBytes < 1024 * 1024 ? `${(f.sizeBytes / 1024).toFixed(1)} KB` : `${(f.sizeBytes / (1024 * 1024)).toFixed(2)} MB`);
                const dt = new Date(f.mtime).toLocaleString('de-DE');
                const badge = f.isSqlite ? '<span class="badge-tag node" style="margin-left:6px;font-size:0.65rem;">SQLite</span>' : (f.isJson ? '<span class="badge-tag static" style="margin-left:6px;font-size:0.65rem;">JSON</span>' : '');
                return `
                  <tr>
                    <td class="font-mono"><strong>${escapeHtml(f.name)}</strong>${badge}</td>
                    <td class="text-subdued font-mono">${escapeHtml(f.path)}</td>
                    <td class="font-mono">${sz}</td>
                    <td class="text-subdued">${dt}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        `;
      }
    }

    // Render SQLite Database Explorer
    if (st.sqlite && st.sqlite.hasDb) {
      if (statusEl) {
        const tCount = st.sqlite.tables?.length || 0;
        statusEl.innerHTML = `<span class="status-dot running"></span> ${tCount} Tabelle${tCount === 1 ? '' : 'n'} (${escapeHtml(st.sqlite.file)})`;
      }

      if (sqliteCard) {
        sqliteCard.classList.remove('hidden');
        const dbFileName = document.getElementById('data-sqlite-filename');
        if (dbFileName) {
          dbFileName.textContent = `${st.sqlite.file} • ${st.sqlite.tables?.length || 0} Tabelle(n)`;
        }
        const pillsEl = document.getElementById('data-sqlite-table-pills');
        if (pillsEl) {
          if (!st.sqlite.tables || st.sqlite.tables.length === 0) {
            pillsEl.innerHTML = '<span class="text-subdued" style="font-size:0.8rem;">Keine Tabellen angelegt</span>';
            const thead = document.getElementById('data-sqlite-thead');
            const tbody = document.getElementById('data-sqlite-tbody');
            const pag = document.getElementById('data-sqlite-pagination-info');
            if (thead) thead.innerHTML = '';
            if (tbody) tbody.innerHTML = '<tr><td class="text-subdued" style="padding:1rem;">Die Datenbankdatei existiert, enthält aber noch keine Tabellen.</td></tr>';
            if (pag) pag.textContent = '0 Tabellen';
          } else {
            pillsEl.innerHTML = st.sqlite.tables.map((t, idx) => `
              <button type="button" class="btn btn-secondary btn-xs ${idx === 0 ? 'active' : ''}" data-table="${escapeHtml(t.name)}">
                ${escapeHtml(t.name)} (${t.rowCount})
              </button>
            `).join('');
            pillsEl.onclick = (e) => {
              const btn = e.target.closest('[data-table]');
              if (btn) loadSqliteTable(targetAppId, st.sqlite.file, btn.dataset.table);
            };

            // Load first table by default
            loadSqliteTable(targetAppId, st.sqlite.file, st.sqlite.tables[0].name);
          }
        }
      }
    } else {
      if (statusEl) statusEl.textContent = 'Keine SQLite-DB';
      if (sqliteCard) sqliteCard.classList.add('hidden');
    }
  } catch (err) {
    const errMsg = `Fehler: ${err.message || 'Verbindungsabbruch'}`;
    if (statusEl) statusEl.innerHTML = `<span style="color:var(--status-danger, #f87171);">${escapeHtml(errMsg)}</span>`;
    if (filesListEl) filesListEl.innerHTML = `<div class="text-subdued" style="color:var(--status-danger, #f87171);font-size:0.85rem;padding:0.5rem 0;">${escapeHtml(errMsg)}</div>`;
  }
};

window.loadSqliteTable = async function(appId, file, tableName) {
  const targetAppId = appId || activeInspectorApp?.id || activeInspectorApp?.subdomain;
  if (!targetAppId || !tableName) return;
  file = file || 'app.db';

  document.querySelectorAll('#data-sqlite-table-pills button').forEach(b => {
    b.classList.toggle('active', b.dataset.table === tableName);
  });

  const thead = document.getElementById('data-sqlite-thead');
  const tbody = document.getElementById('data-sqlite-tbody');
  const pagInfo = document.getElementById('data-sqlite-pagination-info');

  if (tbody) {
    tbody.innerHTML = '<tr><td colspan="10" class="text-subdued" style="padding:1rem;text-align:center;">Lade Datensätze...</td></tr>';
  }

  try {
    const res = await fetch(`/api/apps/${targetAppId}/data/table?file=${encodeURIComponent(file)}&table=${encodeURIComponent(tableName)}&limit=50`);
    const data = await res.json();
    if (!data.ok && !data.success) {
      if (tbody) tbody.innerHTML = `<tr><td class="text-subdued" style="padding:1rem;color:var(--status-danger, #f87171);">${escapeHtml(data.error || 'Fehler beim Laden')}</td></tr>`;
      return;
    }

    const columns = data.columns || [];
    const rows = data.rows || [];

    if (columns.length === 0) {
      if (thead) thead.innerHTML = '';
      if (tbody) tbody.innerHTML = '<tr><td class="text-subdued" style="padding:1rem;">Tabelle enthält keine Spalten.</td></tr>';
      if (pagInfo) pagInfo.textContent = '0 Spalten';
      return;
    }

    if (thead) {
      thead.innerHTML = `<tr>${columns.map(c => `<th>${escapeHtml(c.name)} ${c.pk ? '<span style="color:var(--text-secondary);font-size:0.7rem;">(PK)</span>' : ''}</th>`).join('')}</tr>`;
    }

    if (tbody) {
      if (rows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${columns.length}" class="text-subdued" style="padding:1rem;text-align:center;">Tabelle ist leer (0 Einträge).</td></tr>`;
      } else {
        tbody.innerHTML = rows.map(r => `
          <tr>
            ${columns.map(c => {
              const val = r[c.name];
              const str = (val === null || val === undefined) ? '<span class="text-subdued">NULL</span>' : escapeHtml(typeof val === 'object' ? JSON.stringify(val) : String(val));
              return `<td class="font-mono">${str}</td>`;
            }).join('')}
          </tr>
        `).join('');
      }
    }

    if (pagInfo) {
      pagInfo.textContent = `Tabelle '${tableName}': ${rows.length} von ${data.total} Einträgen (Limit: 50)`;
    }
  } catch (err) {
    if (tbody) tbody.innerHTML = `<tr><td class="text-subdued" style="padding:1rem;color:var(--status-danger, #f87171);">Netzwerkfehler: ${escapeHtml(err.message)}</td></tr>`;
  }
};

document.getElementById('btn-data-refresh')?.addEventListener('click', () => {
  const idToLoad = activeInspectorApp?.id || activeInspectorApp?.subdomain;
  if (idToLoad) loadAppData(idToLoad);
});

document.getElementById('btn-data-reset')?.addEventListener('click', async () => {
  if (!activeInspectorApp) return;
  if (!confirm(`Möchten Sie wirklich den gesamten persistenten Speicher (/data) von '${activeInspectorApp.subdomain}' unwiderruflich leeren? Alle SQLite-Tabellen und Dateien werden gelöscht.`)) {
    return;
  }
  try {
    const res = await fetch(`/api/apps/${activeInspectorApp.id}/data`, { method: 'DELETE' });
    const data = await res.json();
    if (data.ok || data.success) {
      showToast('Speicher erfolgreich zurückgesetzt', 'success');
      loadAppData(activeInspectorApp.id);
    } else {
      showToast(data.error || 'Fehler beim Zurücksetzen', 'error');
    }
  } catch (_) {
    showToast('Netzwerkfehler', 'error');
  }
});

// Inspector Settings Form Submission
document.getElementById('details-settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeInspectorApp) return;

  const updates = {
    title: document.getElementById('settings-title').value.trim(),
    subdomain: document.getElementById('settings-subdomain').value.trim(),
    spa: document.getElementById('settings-spa').checked
  };

  // The current password is never sent to the browser: only send a new one or an explicit removal
  const newPassword = document.getElementById('settings-password').value;
  if (document.getElementById('settings-password-remove').checked) updates.password = '';
  else if (newPassword) updates.password = newPassword;

  const ttlVal = document.getElementById('settings-ttl').value;
  if (ttlVal) updates.ttl = ttlVal;

  if (activeInspectorApp.type === 'docker') {
    const portVal = document.getElementById('settings-port').value.trim();
    if (portVal) updates.port = portVal;
    updates.start = document.getElementById('settings-start').value.trim();
    updates.build = document.getElementById('settings-build').value.trim();
    updates.env = document.getElementById('settings-env').value.trim();
  }

  try {
    const res = await fetch(`/api/apps/${activeInspectorApp.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    const data = await res.json();
    if (data.success) {
      const containerChanged = activeInspectorApp.type === 'docker' && (
        String(updates.port || activeInspectorApp.container_port || '') !== String(activeInspectorApp.container_port || '') ||
        updates.start !== (activeInspectorApp.start_cmd || '') ||
        updates.build !== (activeInspectorApp.build_cmd || '') ||
        updates.env !== envToLines(activeInspectorApp.env_vars)
      );
      showToast(containerChanged ? 'Gespeichert. Mit "Neu bauen" werden die Container-Einstellungen aktiv.' : 'Einstellungen gespeichert', 'success');
      await openAppDetails(activeInspectorApp.id, 'settings');
      loadApps();
    } else {
      showToast(data.error || 'Speichern fehlgeschlagen', 'error');
    }
  } catch (_) {
    showToast('Netzwerkfehler beim Speichern', 'error');
  }
});

document.getElementById('btn-details-delete-app').addEventListener('click', () => {
  if (!activeInspectorApp) return;
  const id = activeInspectorApp.id;
  const sub = activeInspectorApp.subdomain;
  deleteApp(id, sub);
  if (isFullpageActive) {
    closeFullpageApp();
  } else {
    document.getElementById('modal-app-details').classList.add('hidden');
  }
  stopLogPolling();
});

// -------------------------------------------------------------
// Fullpage Dedicated Detail View & Hash Routing
// -------------------------------------------------------------
let isFullpageActive = false;

window.openFullpageApp = async function(appId, tab = 'overview') {
  await openAppDetails(appId, tab);
  if (!activeInspectorApp) return;

  // Dock inspector modal window into fullpage host
  if (inspectorModalWindow && fullpageContentHost) {
    fullpageContentHost.appendChild(inspectorModalWindow);
    inspectorModalWindow.classList.add('is-fullpage');
  }

  // Update topbar elements
  if (fullpageTitle) fullpageTitle.textContent = activeInspectorApp.title || activeInspectorApp.subdomain;
  if (fullpageExternalLink) fullpageExternalLink.href = activeInspectorApp.url;

  const pill = document.getElementById('details-status-pill');
  if (fullpageStatusPill && pill) {
    fullpageStatusPill.className = pill.className;
    fullpageStatusPill.textContent = pill.textContent;
  }

  // Hide modal container & regular page, show fullpage container
  const modalOverlay = document.getElementById('modal-app-details');
  if (modalOverlay) modalOverlay.classList.add('hidden');
  if (pageContainer) pageContainer.classList.add('hidden');
  if (fullpageAppDetail) fullpageAppDetail.classList.remove('hidden');

  isFullpageActive = true;
  window.location.hash = `#/app/${activeInspectorApp.subdomain || activeInspectorApp.id}`;
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

window.closeFullpageApp = function() {
  if (!isFullpageActive) return;

  // Undock inspector modal window back to modal overlay
  const modalOverlay = document.getElementById('modal-app-details');
  if (inspectorModalWindow && modalOverlay) {
    modalOverlay.appendChild(inspectorModalWindow);
    inspectorModalWindow.classList.remove('is-fullpage');
  }

  if (fullpageAppDetail) fullpageAppDetail.classList.add('hidden');
  if (pageContainer) pageContainer.classList.remove('hidden');

  isFullpageActive = false;
  if (window.location.hash.startsWith('#/app/')) {
    history.pushState(null, '', window.location.pathname);
  }
};

if (btnDetailsExpandFullpage) {
  btnDetailsExpandFullpage.addEventListener('click', () => {
    if (activeInspectorApp) {
      openFullpageApp(activeInspectorApp.id);
    }
  });
}

if (btnFullpageBack) {
  btnFullpageBack.addEventListener('click', (e) => {
    e.preventDefault();
    closeFullpageApp();
  });
}

if (btnFullpageClose) {
  btnFullpageClose.addEventListener('click', (e) => {
    e.preventDefault();
    closeFullpageApp();
  });
}

// Hash Routing Handler
async function handleHashRoute() {
  const hash = window.location.hash;
  if (hash.startsWith('#/app/')) {
    const slugOrId = hash.replace('#/app/', '').trim();
    if (slugOrId) {
      await openFullpageApp(slugOrId);
    }
  } else if (isFullpageActive) {
    closeFullpageApp();
  }
}

window.addEventListener('hashchange', handleHashRoute);

// Mobile: sidebar as drawer
const sidebarEl = document.querySelector('.sidebar');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');
const btnMobileMenu = document.getElementById('btn-mobile-menu');

function setDrawer(open) {
  sidebarEl?.classList.toggle('is-open', open);
  sidebarBackdrop?.classList.toggle('hidden', !open);
  btnMobileMenu?.setAttribute('aria-expanded', open ? 'true' : 'false');
}

btnMobileMenu?.addEventListener('click', () => setDrawer(!sidebarEl.classList.contains('is-open')));
sidebarBackdrop?.addEventListener('click', () => setDrawer(false));
sidebarEl?.addEventListener('click', (e) => {
  if (e.target.closest('.sidebar-nav-item, .nav-icon-btn')) setDrawer(false);
});

// Sidebar Navigation Items
document.getElementById('nav-item-keys')?.addEventListener('click', () => {
  loadApiKeys();
  document.getElementById('modal-api-keys').classList.remove('hidden');
});

document.getElementById('nav-item-ai')?.addEventListener('click', () => {
  updateAiPromptGuide();
  document.getElementById('modal-ai-guide').classList.remove('hidden');
});

document.getElementById('nav-item-settings')?.addEventListener('click', () => {
  document.getElementById('modal-dashboard-settings')?.classList.remove('hidden');
});

// -------------------------------------------------------------
// MCP-Server Einrichtung (Befehl / Config zum Kopieren)
// -------------------------------------------------------------
const mcpState = {
  client: 'claude',                                            // claude | json
  mode: 'local',                                               // local | remote
  os: /Windows/i.test(navigator.userAgent) ? 'win' : 'unix',   // win | unix
  token: null                                                  // frisch erzeugter Schlüssel (nur im Speicher)
};
const MCP_TOKEN_PLACEHOLDER = 'sh_live_DEIN_TOKEN';

// JSON mit 2er-Einrückung, aber kurze Arrays (args) in einer Zeile
const mcpJson = (obj) => JSON.stringify(obj, null, 2)
  .replace(/\[\n\s+([^[\]{}]*?)\n\s*\]/g, (_, inner) => `[${inner.split(/,\n\s+/).join(', ')}]`);

function buildMcpSnippet() {
  const server = window.location.origin;
  const token = mcpState.token || MCP_TOKEN_PLACEHOLDER;
  const pkg = `github:${systemInfo?.repo || 'lspx-1/snaphost'}`;

  if (mcpState.mode === 'local') {
    // npx lädt das CLI direkt aus GitHub – kein lokaler Checkout nötig, immer aktueller main-Stand
    const cmd = mcpState.os === 'win' ? ['cmd', '/c', 'npx', '-y', pkg, 'mcp'] : ['npx', '-y', pkg, 'mcp'];
    if (mcpState.client === 'claude') {
      return `claude mcp add snaphost -s user -e SNAPHOST_SERVER=${server} -e SNAPHOST_TOKEN=${token} -- ${cmd.join(' ')}`;
    }
    return mcpJson({
      mcpServers: { snaphost: { command: cmd[0], args: cmd.slice(1), env: { SNAPHOST_SERVER: server, SNAPHOST_TOKEN: token } } }
    });
  }

  if (mcpState.client === 'claude') {
    return `claude mcp add snaphost -s user --transport http ${server}/mcp --header "Authorization: Bearer ${token}"`;
  }
  return mcpJson({
    mcpServers: { snaphost: { url: `${server}/mcp`, headers: { Authorization: `Bearer ${token}` } } }
  });
}

function renderMcpPanel() {
  const { client, mode, os } = mcpState;
  for (const [id, value] of [['mcp-client-switcher', client], ['mcp-mode-switcher', mode], ['mcp-os-switcher', os]]) {
    document.querySelectorAll(`#${id} .segment-btn`).forEach(b => b.classList.toggle('active', b.dataset.value === value));
  }
  document.getElementById('mcp-os-option').classList.toggle('hidden', mode !== 'local');
  document.getElementById('mcp-remove-hint').classList.toggle('hidden', client !== 'claude');
  document.getElementById('mcp-config-hint').classList.toggle('hidden', client !== 'json');

  const repo = systemInfo?.repo || 'lspx-1/snaphost';
  document.getElementById('mcp-mode-hint').innerHTML = mode === 'local'
    ? `Startet SnapHost per <code>npx</code> direkt aus <code>github.com/${escapeHtml(repo)}</code> – kein Repo-Ordner nötig, immer auf dem aktuellen Stand. Kann lokale Ordner direkt deployen. Voraussetzung: Node.js 22+. Der erste Start dauert ca. 20 Sekunden.`
    : `Verbindet sich direkt mit <code>${escapeHtml(window.location.origin)}/mcp</code>, ohne lokale Installation. Dateien werden als Inhalt mitgeschickt – für größere Projekte besser „Lokal“.${client === 'json' ? ' <strong>Claude Desktop</strong> unterstützt dieses Format nicht, dort „Lokal“ nutzen.' : ''}`;

  document.getElementById('mcp-step-install-title').textContent = client === 'claude'
    ? 'Im Terminal ausführen'
    : 'In die Config einfügen';

  document.getElementById('mcp-verify-hint').innerHTML = client === 'claude'
    ? 'Claude Code neu starten oder <code>/mcp</code> eingeben – <strong>snaphost</strong> sollte als „connected“ erscheinen. Dann einfach fragen, zum Beispiel:'
    : 'Programm neu starten – <strong>snaphost</strong> erscheint in der Tool-Liste. Dann einfach fragen, zum Beispiel:';

  document.getElementById('mcp-snippet').textContent = buildMcpSnippet();
}

function bindMcpSwitcher(id, key) {
  document.querySelectorAll(`#${id} .segment-btn`).forEach(btn => {
    btn.addEventListener('click', () => {
      mcpState[key] = btn.dataset.value;
      renderMcpPanel();
    });
  });
}
bindMcpSwitcher('mcp-client-switcher', 'client');
bindMcpSwitcher('mcp-mode-switcher', 'mode');
bindMcpSwitcher('mcp-os-switcher', 'os');

document.getElementById('nav-item-mcp')?.addEventListener('click', () => {
  renderMcpPanel();
  document.getElementById('modal-mcp').classList.remove('hidden');
});

document.getElementById('btn-mcp-copy')?.addEventListener('click', () => {
  if (!mcpState.token && !confirm('Der Befehl enthält noch den Platzhalter statt eines echten API-Schlüssels. Trotzdem kopieren?')) return;
  copyToClipboard(buildMcpSnippet(), mcpState.client === 'claude' ? 'Befehl kopiert' : 'Konfiguration kopiert');
});

document.getElementById('btn-mcp-copy-remove')?.addEventListener('click', () => {
  copyToClipboard(document.getElementById('mcp-remove-snippet').textContent, 'Befehl kopiert');
});

document.getElementById('btn-mcp-create-key')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const label = mcpState.client === 'claude' ? 'Claude Code' : 'Cursor / Claude Desktop';
  const name = `MCP – ${label} (${new Date().toLocaleDateString('de-DE')})`;
  btn.disabled = true;
  try {
    const res = await fetch('/api/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    const data = await res.json();
    if (!data.success || !data.key?.rawToken) throw new Error(data.error || 'Fehler beim Erzeugen');
    mcpState.token = data.key.rawToken;
    document.getElementById('mcp-key-status').innerHTML =
      `<span style="color:var(--status-active);font-weight:500;">✓ Schlüssel „${escapeHtml(name)}“ erzeugt und unten eingesetzt.</span> Er wird nur jetzt angezeigt – widerrufen kannst du ihn unter API-Zugänge.`;
    btn.textContent = 'Weiteren erzeugen';
    renderMcpPanel();
    showToast('API-Schlüssel erzeugt und eingesetzt', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

// -------------------------------------------------------------
// Administrator Password Change Modal
// -------------------------------------------------------------
window.openChangePasswordModal = function() {
  const modal = document.getElementById('modal-change-password');
  if (!modal) return;
  const currentInput = document.getElementById('input-current-password');
  const newInput = document.getElementById('input-new-password');
  const confirmInput = document.getElementById('input-confirm-password');
  const errBox = document.getElementById('password-change-error');
  if (currentInput) currentInput.value = '';
  if (newInput) newInput.value = '';
  if (confirmInput) confirmInput.value = '';
  if (errBox) { errBox.textContent = ''; errBox.classList.add('hidden'); }
  modal.classList.remove('hidden');
  setTimeout(() => currentInput?.focus(), 80);
};

window.submitPasswordChange = async function() {
  const currentInput = document.getElementById('input-current-password');
  const newInput = document.getElementById('input-new-password');
  const confirmInput = document.getElementById('input-confirm-password');
  const errBox = document.getElementById('password-change-error');
  const btn = document.getElementById('btn-submit-change-password');

  const showError = (msg) => {
    if (errBox) {
      errBox.textContent = msg;
      errBox.classList.remove('hidden');
    } else {
      showToast(msg, 'error');
    }
  };

  const currentPassword = currentInput?.value;
  const newPassword = newInput?.value;
  const confirmPassword = confirmInput?.value;

  if (!currentPassword) {
    showError('Bitte aktuelles Passwort eingeben');
    currentInput?.focus();
    return;
  }
  if (!newPassword || newPassword.trim().length < 8) {
    showError('Das neue Passwort muss mindestens 8 Zeichen lang sein');
    newInput?.focus();
    return;
  }
  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    showError('Die Passwörter stimmen nicht überein');
    confirmInput?.focus();
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Speichere...';
  }

  try {
    const res = await fetch('/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword: newPassword.trim() })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast(data.message || 'Passwort erfolgreich geändert!', 'success');
      document.getElementById('modal-change-password')?.classList.add('hidden');
      if (currentInput) currentInput.value = '';
      if (newInput) newInput.value = '';
      if (confirmInput) confirmInput.value = '';
      if (errBox) { errBox.textContent = ''; errBox.classList.add('hidden'); }
    } else {
      showError(data.error || 'Fehler beim Ändern des Passworts');
    }
  } catch (err) {
    showError('Verbindungsfehler zum Server');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Passwort speichern';
    }
  }
};

document.getElementById('btn-settings-password')?.addEventListener('click', () => {
  document.getElementById('modal-dashboard-settings')?.classList.add('hidden');
  openChangePasswordModal();
});

document.getElementById('btn-sidebar-password')?.addEventListener('click', () => {
  openChangePasswordModal();
});

document.getElementById('form-change-password')?.addEventListener('submit', (e) => {
  e.preventDefault();
  submitPasswordChange();
});

document.getElementById('btn-sidebar-logout')?.addEventListener('click', async () => {
  await fetch('/auth/logout', { method: 'POST' });
  showToast('Abgemeldet');
  showLoginView();
});

// -------------------------------------------------------------
// Keyboard Shortcuts & Modal Dismissal
// -------------------------------------------------------------
document.addEventListener('keydown', (e) => {
  // Esc to close active modals
  if (e.key === 'Escape') {
    if (sidebarEl?.classList.contains('is-open')) {
      setDrawer(false);
      return;
    }
    const open = [...document.querySelectorAll('.modal-overlay:not(.hidden)')];
    const top = open[open.length - 1];
    const detailPane = document.getElementById('detail-pane');
    if (!top && detailPane?.classList.contains('is-open')) {
      detailPane.classList.remove('is-open');
      return;
    }
    if (top) {
      top.classList.add('hidden');
      if (top.id === 'modal-preview') previewIframe.src = 'about:blank';
      if (top.id === 'modal-app-details') stopLogPolling();
    }
  }

  // Ctrl+K or / to search
  if ((e.ctrlKey && e.key === 'k') || (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA')) {
    e.preventDefault();
    appsSearch.focus();
  }
});

document.querySelectorAll('[data-close]').forEach(btn => {
  btn.addEventListener('click', () => {
    const targetId = btn.getAttribute('data-close');
    document.getElementById(targetId)?.classList.add('hidden');
    if (targetId === 'modal-preview') previewIframe.src = 'about:blank';
    if (targetId === 'modal-app-details') stopLogPolling();
  });
});

document.querySelectorAll('.modal-overlay').forEach(modal => {
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.add('hidden');
      if (modal.id === 'modal-preview') previewIframe.src = 'about:blank';
      if (modal.id === 'modal-app-details') stopLogPolling();
    }
  });
});

// Initialize
checkAuth();
