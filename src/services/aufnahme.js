/**
 * Eine einzelne Aufnahme: Seite laden, Bilder machen, Titel, Farbe und Symbol auslesen.
 *
 * Alle Anfragen an SnapHost-Apps holt Node selbst über 127.0.0.1 und reicht sie dem Browser hinein. Dadurch sieht die Seite
 * ihre echte Adresse (https, sicherer Kontext), der interne Schlüssel verlässt nie den Server, und der Browser braucht
 * keinen Weg zum Server. Fremde Adressen (Schriften, CDNs) lädt der Browser selbst, private Netze sind gesperrt.
 */
import dns from 'dns';
import http from 'http';
import net from 'net';
import { config } from '../config.js';
import { appDb } from '../db.js';

const MB = 1024 * 1024;
const MAX_DATEI = 48 * MB;
const MAX_GESAMT = 200 * MB;
const ZIEL_KLEIN = 25000;
const HANDY_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

const schlaf = (ms) => new Promise((ok) => setTimeout(ok, ms));
const agent = new http.Agent({ keepAlive: true, maxSockets: 12, keepAliveMsecs: 2000 });
const eigenerHost = ['0.0.0.0', '::', ''].includes(config.host) ? '127.0.0.1' : config.host;
const lokal = config.rootDomain === 'localhost';

export const appOrigin = (app) => (lokal ? `http://${app.subdomain}.localhost:${config.port}` : `https://${app.subdomain}.${config.rootDomain}`);

/** Läuft in jeder Seite vor deren eigenem Code: nichts darf Maus, Bildschirm oder Ablauf festhalten. */
const SPERREN = `(() => {
  const nein = () => Promise.reject(new DOMException('In der Vorschau gesperrt', 'NotAllowedError'));
  const setze = (o, n, f) => { try { Object.defineProperty(o, n, { value: f, configurable: true, writable: true }); } catch {} };
  for (const n of ['requestPointerLock', 'webkitRequestPointerLock', 'requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen']) setze(Element.prototype, n, nein);
  for (const n of ['alert', 'print']) setze(window, n, () => undefined);
  setze(window, 'confirm', () => false); setze(window, 'prompt', () => null); setze(window, 'open', () => null);
  if (window.Notification) setze(Notification, 'requestPermission', () => Promise.resolve('denied'));
  if (navigator.keyboard) setze(Object.getPrototypeOf(navigator.keyboard), 'lock', nein);
  if (navigator.wakeLock) setze(Object.getPrototypeOf(navigator.wakeLock), 'request', nein);
})();`;

// ---------------------------------------------------------------- Anfragen an die eigenen Apps

/** Eine Anfrage an den eigenen Server. Antwort: {status, headers:[[name,wert]], typ, body, abgeschnitten} */
export function holeIntern({ url, method = 'GET', headers = {}, body, schluessel, nurKopf = false, ms = 10000, max = MAX_DATEI }) {
  const u = new URL(url);
  return new Promise((ok, nein) => {
    const kopf = {};
    for (const [k, w] of Object.entries(headers)) if (!/^(host|connection|accept-encoding|content-length|proxy-|x-snaphost-)/i.test(k) && !k.startsWith(':')) kopf[k] = w;
    Object.assign(kopf, { host: u.host, 'accept-encoding': 'identity', 'x-forwarded-proto': u.protocol.slice(0, -1), ...schluessel });
    if (body) kopf['content-length'] = body.length;
    const r = http.request({ host: eigenerHost, port: config.port, method, path: u.pathname + u.search, headers: kopf, agent: nurKopf ? undefined : agent }, (res) => {
      const typ = String(res.headers['content-type'] || '').toLowerCase();
      const paare = [];
      for (let i = 0; i < res.rawHeaders.length; i += 2) if (!/^(connection|keep-alive|transfer-encoding|content-length|content-encoding|strict-transport-security|alt-svc)$/i.test(res.rawHeaders[i])) paare.push([res.rawHeaders[i], res.rawHeaders[i + 1]]);
      const teile = [];
      let n = 0;
      const fertig = (extra = {}) => { clearTimeout(uhr); clearTimeout(strom); ok({ status: res.statusCode, headers: paare, typ, body: Buffer.concat(teile), ...extra }); };
      // Dauerströme enden nie: nach kurzer Zeit mit dem weitermachen, was da ist
      const strom = typ.startsWith('text/event-stream') ? setTimeout(() => { teile.unshift(Buffer.from('retry: 600000\n\n')); fertig(); r.destroy(); }, 700) : null;
      if (nurKopf) { fertig(); r.destroy(); return; }
      res.on('data', (b) => { n += b.length; if (n > max) { clearTimeout(strom); clearTimeout(uhr); nein(new Error('zu groß')); r.destroy(); } else teile.push(b); });
      res.on('end', () => fertig());
      res.on('error', nein);
    });
    const uhr = setTimeout(() => { nein(new Error('Zeit abgelaufen')); r.destroy(); }, ms);
    r.on('error', (err) => { clearTimeout(uhr); nein(err); });
    r.end(body);
  });
}

/** Private und besondere Adressen. Bei IPv6 ist nur der öffentliche Bereich 2000::/3 frei, ohne 6to4 (2002:), das IPv4 verpackt. */
const privat = (ip) => (net.isIPv4(ip)
  ? /^(0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^(22[4-9]|2[3-5]\d)\./.test(ip)
  : !/^[23]/.test(ip) || /^2002:/.test(ip));

/** Zeigt der Name ins eigene Netz? Ohne Antwort lieber ja. Jeder Name wird je Aufnahme nur einmal gefragt. */
function imEigenenNetz(host, lauf) {
  if (net.isIP(host)) return privat(host);
  lauf.namen ??= new Map();
  if (!lauf.namen.has(host)) lauf.namen.set(host, dns.promises.lookup(host, { all: true }).then((l) => l.some((a) => privat(a.address)), () => true));
  return lauf.namen.get(host);
}

/** Wohin darf eine Anfrage? 'intern' (Node holt sie), 'raus' (Browser lädt selbst) oder 'zu' */
export function weg(url, app) {
  let u;
  try { u = new URL(url); } catch { return 'zu'; }
  if (!/^https?:$/.test(u.protocol)) return /^(data|blob|about):$/.test(u.protocol) ? 'raus' : 'zu';
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  const ende = '.' + config.rootDomain;
  if (host.endsWith(ende) && (!lokal || (u.port || '80') === String(config.port))) {
    const sub = host.slice(0, -ende.length);
    if (sub === app.subdomain) return 'intern';
    const andere = appDb.getAppBySubdomain(sub);
    // Fremde Apps zählen auch nicht als Besuch, ihr Passwort bleibt aber wirksam
    if (andere) return andere.password ? 'zu' : 'intern';
    if (sub === config.adminSubdomain) return 'zu';
  }
  if (host === config.rootDomain || host === 'localhost' || /\.(localhost|local|internal|lan|home|intern)$/.test(host) || !/[.:]/.test(host)) return 'zu';
  const ip = host.replace(/^\[|\]$/g, '');
  if (net.isIPv4(ip)) return privat(ip) ? 'zu' : 'raus';
  if (net.isIPv6(ip)) return 'zu';
  return 'raus';
}

// ---------------------------------------------------------------- Bildbearbeitung (läuft in einer leeren Hilfsseite im Browser)

async function bearbeite({ png, klein, w, h, ziel }) {
  const roh = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
  const bild = await createImageBitmap(new Blob([roh], { type: 'image/png' }));
  const webp = async (b, breite, hoehe, q) => {
    const c = new OffscreenCanvas(breite, hoehe), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, breite, hoehe);
    x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, breite, hoehe);
    const d = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: q })).arrayBuffer());
    let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768));
    return btoa(s);
  };
  const c = new OffscreenCanvas(bild.width, bild.height), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, bild.width, bild.height); x.drawImage(bild, 0, 0);
  const d = x.getImageData(0, 0, bild.width, bild.height).data, topf = new Uint32Array(4096);
  for (let i = 0; i < d.length; i += 4) topf[(d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4]++;
  let k = 0; for (let i = 1; i < 4096; i++) if (topf[i] > topf[k]) k = i;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) if (((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4) === k) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
  r = Math.round(r / topf[k]); g = Math.round(g / topf[k]); b = Math.round(b / topf[k]);
  let anders = 0;
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - r) > 24 || Math.abs(d[i + 1] - g) > 24 || Math.abs(d[i + 2] - b) > 24) anders++;
  const erg = { farbe: '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''), inhalt: anders / (d.length / 4), masse: [bild.width, bild.height] };
  if (erg.inhalt < 0.0012) return erg; // so gut wie einfarbig: niemand braucht dieses Bild
  erg.gross = await webp(bild, w, h, 0.8);
  if (klein) for (let q = 0.8; q >= 0.3; q -= 0.1) { erg.klein = await webp(bild, 480, 300, q); if (erg.klein.length * 0.75 < ziel) break; }
  return erg;
}

async function macheSymbol({ daten }) {
  const img = new Image(); img.width = img.height = 192; img.src = daten;
  try { await img.decode(); } catch { return null; }
  const svg = daten.startsWith('data:image/svg');
  const nw = img.naturalWidth || 192, nh = img.naturalHeight || 192;
  if (!svg && Math.max(nw, nh) < 32) return null; // zu klein, würde nur verwaschen aussehen
  const c = document.createElement('canvas'); c.width = c.height = 192;
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  const f = 192 / Math.max(nw, nh), w = nw * f, h = nh * f;
  x.drawImage(img, (192 - w) / 2, (192 - h) / 2, w, h);
  const d = x.getImageData(0, 0, 192, 192).data, p = (a, b) => [...d.subarray((b * 192 + a) * 4, (b * 192 + a) * 4 + 4)];
  let deckend = 0, hell = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { deckend++; hell += (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255; }
  if (!deckend) return null;
  // Hintergrund: Randfarbe des Symbols, bei freigestellten Zeichen je nach Helligkeit weiß oder dunkel
  const rand = [p(96, 8), p(96, 183), p(8, 96), p(183, 96)];
  const hex = (v) => '#' + v.slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join('');
  const bg = rand.every((v) => v[3] > 240) ? hex(rand[0]) : hell / deckend > 0.8 ? '#171923' : '#ffffff';
  return { bild: c.toDataURL('image/webp', 0.92).split(',')[1], bg };
}

// ---------------------------------------------------------------- Aufnahme

/** Einmal je Browser: Anfragen abfangen und die Hilfsseite öffnen. */
export async function bereiteVor(browser) {
  const { v } = browser;
  const seiten = await v.ruf('Target.getTargets');
  browser.helfer = await neueSeite(v);
  // Startseite des Browsers schließen, wir arbeiten nur mit eigenen
  await Promise.all(seiten.targetInfos.filter((t) => t.type === 'page').map((t) => v.ruf('Target.closeTarget', { targetId: t.targetId }).catch(() => {})));
  await v.ruf('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
  v.hoere((m) => {
    if (m.method === 'Fetch.requestPaused') beantworte(browser, m.params).catch(() => v.ruf('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'Failed' }, m.sessionId).catch(() => {}));
  });
  await v.ruf('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
}

async function neueSeite(v, w = 1440, h = 900) {
  const { browserContextId } = await v.ruf('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await v.ruf('Target.createTarget', { url: 'about:blank', browserContextId, width: w, height: h });
  const { sessionId } = await v.ruf('Target.attachToTarget', { targetId, flatten: true });
  return { browserContextId, targetId, sessionId, ruf: (m, p, ms) => v.ruf(m, p, sessionId, ms) };
}

async function beantworte(browser, p) {
  const { v, lauf } = browser;
  const zu = () => v.ruf('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' });
  const { url, method, headers } = p.request;
  let wohin = lauf ? weg(url, lauf.app) : 'zu';
  if (wohin === 'raus' && /^https?:/i.test(url) && await imEigenenNetz(new URL(url).hostname, lauf)) wohin = 'zu';
  const haupt = lauf && p.resourceType === 'Document' && p.frameId === lauf.seite.targetId;
  if (wohin === 'zu') { if (haupt) lauf.dokument = { status: 0, typ: '', fehler: 'Adresse gesperrt' }; return zu(); }
  if (wohin === 'raus') { if (haupt) lauf.dokument = { status: 200, typ: 'text/html', fremd: true }; return v.ruf('Fetch.continueRequest', { requestId: p.requestId }); }

  if (lauf.bytes > MAX_GESAMT) return zu();
  // Cookies der Seite stehen nicht in den abgefangenen Kopfzeilen
  const { cookies } = await lauf.seite.ruf('Network.getCookies', { urls: [url] }).catch(() => ({ cookies: [] }));
  const kopf = { ...headers };
  if (cookies.length) kopf.cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  const teile = p.request.postDataEntries?.map((e) => Buffer.from(e.bytes || '', 'base64'));
  let a;
  try {
    a = await holeIntern({ url, method, headers: kopf, body: teile?.length ? Buffer.concat(teile) : undefined, schluessel: lauf.schluessel });
  } catch (err) {
    if (haupt) lauf.dokument = { status: 0, typ: '', fehler: err.message };
    throw err;
  }
  lauf.bytes += a.body.length;
  if (haupt) lauf.dokument = { status: a.status, typ: a.typ };
  await v.ruf('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: a.status, responseHeaders: a.headers.map(([name, value]) => ({ name, value })), body: a.body.toString('base64') }, undefined, 20000);
}

const helfe = async (browser, fn, arg) => {
  const r = await browser.helfer.ruf('Runtime.evaluate', { expression: `(${fn})(${JSON.stringify(arg)})`, awaitPromise: true, returnByValue: true }, 15000);
  if (r.exceptionDetails) throw new Error('Bildbearbeitung: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).split('\n')[0]);
  return r.result.value;
};

/** Seite laden und warten, bis sie ruhig ist (mit Obergrenzen, damit nichts hängen bleibt). */
async function lade(v, seite, url) {
  let geladen, ruhig;
  const load = new Promise((ok) => { geladen = ok; }), still = new Promise((ok) => { ruhig = ok; });
  let schonGeladen = false;
  const ab = v.hoere((m) => {
    if (m.sessionId !== seite.sessionId) return;
    if (m.method === 'Page.loadEventFired') { schonGeladen = true; geladen(); }
    if (m.method === 'Page.lifecycleEvent' && m.params.name === 'networkIdle' && schonGeladen && m.params.frameId === seite.targetId) ruhig();
  });
  try {
    const n = await seite.ruf('Page.navigate', { url }, 15000);
    if (n.errorText && !/ERR_ABORTED/.test(n.errorText)) throw new Error(n.errorText);
    await Promise.race([load, schlaf(12000)]);
    await Promise.race([still, schlaf(5000)]);
    await schlaf(1200); // Einblendungen zu Ende laufen lassen
  } finally { ab(); }
}

const fotografiere = async (seite) => (await seite.ruf('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }, 25000)).data;

async function nimm(browser, seite, opt) {
  let b = await helfe(browser, bearbeite, { png: await fotografiere(seite), ziel: ZIEL_KLEIN, ...opt });
  if (!b.gross) { await schlaf(3000); b = await helfe(browser, bearbeite, { png: await fotografiere(seite), ziel: ZIEL_KLEIN, ...opt }); }
  return b;
}

async function holeSymbol(browser, lauf, kandidaten) {
  const rang = (k) => (/svg/.test(k.typ + k.href.slice(0, 40)) || /\.svg(\?|$)/.test(k.href) ? 1000 : Math.min(512, parseInt(k.groesse, 10) || (k.rel.includes('apple') ? 180 : 32)));
  const liste = kandidaten.sort((a, b) => rang(b) - rang(a)).slice(0, 3);
  liste.push({ href: appOrigin(lauf.app) + '/favicon.ico' });
  for (const k of liste) {
    try {
      let daten = k.href;
      if (!daten.startsWith('data:image/')) {
        if (weg(k.href, lauf.app) !== 'intern') continue;
        const a = await holeIntern({ url: k.href, schluessel: lauf.schluessel, ms: 4000, max: 2 * MB });
        if (a.status !== 200 || !a.typ.startsWith('image/')) continue;
        daten = `data:${a.typ.split(';')[0]};base64,${a.body.toString('base64')}`;
      }
      if (daten.length > 3 * MB) continue;
      const s = await helfe(browser, macheSymbol, { daten });
      if (s) return { bild: Buffer.from(s.bild, 'base64'), bg: s.bg };
    } catch { /* nächster Kandidat */ }
  }
  return null;
}

/**
 * Nimmt eine App auf. Antwort: {state:'ok'|'leer', titel, farbe, klein, gross, handy, symbol}; wirft bei Fehlern.
 * Das große Bild meldet `zwischen` schon vor der Handy-Aufnahme, so ist es ein paar Sekunden früher zu sehen.
 * Liegt es am Browser statt an der Seite, trägt der Fehler browserSchuld.
 * Der Aufrufer begrenzt die Gesamtzeit und beendet den Browser, wenn hier etwas hängen bleibt.
 */
export async function nimmAuf(browser, app, schluessel, zwischen) {
  const { v } = browser;
  const url = appOrigin(app) + '/';
  const seite = await neueSeite(v).catch((err) => { throw Object.assign(err, { browserSchuld: true }); });
  const lauf = browser.lauf = { app, schluessel, seite, bytes: 0, dokument: null };
  const ab = v.hoere((m) => {
    if (m.sessionId === seite.sessionId && m.method === 'Page.javascriptDialogOpening') seite.ruf('Page.handleJavaScriptDialog', { accept: m.params.type === 'beforeunload' }).catch(() => {});
  });
  try {
    await Promise.all([
      seite.ruf('Page.enable'), seite.ruf('Network.enable'), seite.ruf('Page.setLifecycleEventsEnabled', { enabled: true }),
      seite.ruf('Page.addScriptToEvaluateOnNewDocument', { source: SPERREN }),
      seite.ruf('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }),
      seite.ruf('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Berlin' }).catch(() => {}),
      seite.ruf('Emulation.setLocaleOverride', { locale: 'de-DE' }).catch(() => {})
    ]);
    await lade(v, seite, url);
    const dok = lauf.dokument;
    if (!dok || dok.fehler) throw new Error(dok?.fehler || 'keine Antwort');
    if (dok.status >= 500) throw new Error(`Antwort ${dok.status}`);
    if (!/html|^image\//.test(dok.typ)) return { state: 'leer' }; // JSON, Text, Download: kein Bild wert

    const { result } = await seite.ruf('Runtime.evaluate', { returnByValue: true, timeout: 3000, expression: `({
      titel: String(document.title).slice(0, 200),
      icons: [...document.querySelectorAll('link[rel~=icon],link[rel=apple-touch-icon]')].slice(0, 12).map(l => ({ href: String(l.href), rel: String(l.rel), typ: String(l.type), groesse: String(l.getAttribute('sizes') || '') }))
    })` }, 6000);
    const info = result.value || { titel: '', icons: [] };
    const titel = info.titel.replace(/\s+/g, ' ').trim();
    const b = await nimm(browser, seite, { w: 1440, h: 900, klein: true });
    const symbol = await holeSymbol(browser, lauf, info.icons);
    if (!b.gross) return { state: 'leer', titel, farbe: b.farbe, symbol };

    const bild = { state: 'ok', titel, farbe: b.farbe, klein: Buffer.from(b.klein, 'base64'), gross: Buffer.from(b.gross, 'base64'), symbol };
    await zwischen?.(bild);

    // Handy: neu laden, viele Seiten entscheiden beim Start über ihr Layout. Misslingt es, bleibt es beim großen Bild.
    let handy = null;
    try {
      await Promise.all([
        seite.ruf('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }),
        seite.ruf('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }),
        seite.ruf('Emulation.setUserAgentOverride', { userAgent: HANDY_UA, acceptLanguage: 'de-DE,de' })
      ]);
      await lade(v, seite, url);
      const h = await nimm(browser, seite, { w: 390, h: 844 });
      if (h.gross && lauf.dokument.status < 500) handy = Buffer.from(h.gross, 'base64');
    } catch (err) {
      if (v.zu) throw err;
      browser.unsauber = true;
    }
    return { ...bild, handy };
  } catch (err) {
    browser.unsauber = true; // nach einem Fehler lieber mit frischem Browser weiter
    throw err;
  } finally {
    ab();
    browser.lauf = null;
    if (!browser.unsauber) {
      try { await v.ruf('Target.disposeBrowserContext', { browserContextId: seite.browserContextId }, undefined, 3000); } catch { browser.unsauber = true; }
    }
  }
}
