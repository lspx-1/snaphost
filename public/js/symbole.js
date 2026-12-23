// App-Symbole: symbol(app) zeichnet das Zeichen, huelle(app) dazu Schatten und Rundung.
// Größe über die CSS-Variable --ic am Elternelement.
import { GLYPHS } from './glyphs.js';
import { esc, icon, kurz, zeit, jetzt, TAG, abgelaufen, lage, kaputt } from './teile.js';

const PAL = [['#0f7b5c'], ['#e8481f'], ['#1f62e0'], ['#f5b91f', '#1d1600'], ['#c4245c'], ['#15264d'], ['#2a8f8a'], ['#1c2322']];
const FARBE = /^#[0-9a-f]{6}$/i;
// Nur echte Farbwerte durchlassen, #abc zu #aabbcc
const farbe = c => /^#[0-9a-f]{3}$/i.test(c || '') ? '#' + [...c.slice(1)].map(x => x + x).join('') : FARBE.test(c || '') ? c : null;
const streu = s => [...String(s)].reduce((h, c) => h * 31 + c.charCodeAt(0) >>> 0, 7);

export const hell = c => { const n = parseInt(c.slice(1), 16), f = v => (v /= 255) <= .04 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(n >> 16) + .7152 * f(n >> 8 & 255) + .0722 * f(n & 255); };
export const schriftAuf = bg => hell(bg) > .4 ? '#15130a' : '#ffffff';
export const kuerzel = n => { const w = n.replace(/\(.*\)/, '').split(/[^\p{L}\p{N}]+/u).filter(x => x && !/^\d+$/.test(x)); return !w.length ? (n.trim().slice(0, 2) || '?') : w.length > 1 ? (w[0][0] + w[1][0]).toUpperCase() : w[0][0].toUpperCase() + (w[0][1] || '').toLowerCase(); };

// Ohne eigenes Symbol: passendes Zeichen aus dem Namen raten. [Muster, Zeichen, Grund, Vorder, zweite Farbe]
const RATEN = [
  [/ghost|geist|boo/, 'geist', '#17483a', '#e9fff6'], [/shark|\bhai\b|flosse/, 'flosse', '#d6effa', '#22597a', '#4fb3dd'],
  [/snowm|schneem/, 'schneemann', '#1d4f91', '#ffffff', '#ff8a1f'], [/surprise|gift|geschenk|deploy|release/, 'geschenk', '#cf2438', '#ffffff', '#ffcf3d'],
  [/koi|fisch|fish/, 'fisch', '#0f3f5c', '#ffffff', '#ff7a3c'], [/teich|pond|see\b/, 'seerose', '#143c34', '#9fd6b4', '#f2c94c'],
  [/wasser|water|tropf|\bdrop\b/, 'tropfen', '#2a8f8a', '#ffffff'], [/welle|wave|tide|ocean/, 'welle', '#0c6d8f', '#d9f6ff'],
  [/look|auge|watch|doxx|vision/, 'auge', '#15171a', '#ffffff', '#ffd034'], [/stats?\b|lage|chart|kurs|trend|status/, 'kurve', '#0e1a1c', '#3fd9b4', '#ffffff'],
  [/lock|schloss|krypta|vault|tresor|passw/, 'schloss', '#15264d', '#6ea2ff', '#dce7ff'], [/fair|schutz|wache|guard|secur|shield/, 'schild', '#129c71', '#ffffff'],
  [/pin\b|code|tast/, 'tasten', '#e9e2d8', '#22304a', '#e2561b'], [/track|paket|versand|\bbox\b/, 'paket', '#e8481f', '#ffffff', '#ffc9b8'],
  [/video|film|rundgang|trailer/, 'film', '#16181b', '#ffffff'], [/auto|car\b|garage/, 'auto', '#0e1a30', '#30abe2', '#ffffff'],
  [/cs2|aim|ziel|bullet|shoot/, 'ziel', '#26282c', '#f0a23c', '#ffffff'], [/idee|idea|birne|\blamp/, 'birne', '#ffffff', '#f0b400', '#3a4a5c'],
  [/quota|usage|budget/, 'balken', '#ffffff', '#15171a', '#e8481f'], [/bench|speed|optimi|tempo|tacho/, 'tacho', '#06222b', '#19c3e6', '#ffffff'],
  [/weck|uhr|timer|clock|zeit/, 'uhr', '#1c1e26', '#f3a24a', '#ffffff'], [/sort/, 'wirr', '#16180f', '#c8f03c', '#ffffff'],
  [/download|runter/, 'runter', '#3f8ef5', '#ffffff', '#cfe3ff'], [/upload|\bup\b/, 'hoch', '#1257e6', '#ffffff', '#a9c6ff'],
  [/raus|exit|escape/, 'raus', '#c0f04c', '#131a2c', '#131a2c'], [/quiz|frage|faq/, 'frage', '#ecebe6', '#e83e8f', '#3b3b3b'],
  [/swap|tausch|teil|share|switch/, 'tausch', '#0f7bdc', '#ffffff', '#bfe0ff'], [/rechnung|invoice|docs?\b|notiz|paste|text/, 'blatt', '#f5b91f', '#ffffff', '#a86f00'],
  [/bio|garten|blume|pflanz/, 'blume', '#2f8f4e', '#ffffff'], [/metronom/, 'metronom', '#e4efe0', '#2d6a3c', '#ff8a1f'], [/spule|coil/, 'spule', '#1f3550', '#ffb25c', '#e8f1ff'],
  [/kinetic|dash|rocket|space|flug/, 'schiff', '#07202e', '#0be0ec', '#7df6fb'], [/play|game|spiel/, 'spiel', '#19c08f', '#ffffff'],
  [/learn|lern|buch|book|vokab/, 'buch', '#1c2a4a', '#8fb8ff', '#dce8ff'], [/chat|sprech|talk/, 'sprech', '#f1e7d3', '#8c3414'],
  [/handy|phone|mobile|\bapp\b/, 'handy', '#1424b6', '#ffffff'], [/nadel|stoff|naeh/, 'nadel', '#f0b323', '#15130a', '#ffffff'], [/konzept|entwurf|design/, 'wuerfel', '#1c2322', '#ffffff', '#ffd034']
];

// Zweite Farbe eines Zeichens, wenn keine angegeben ist und sie sich vom Grund abhebt
function zweite(glyph, bg) {
  const z = RATEN.find(r => r[1] === glyph)?.[4]; if (!z || !FARBE.test(bg)) return null;
  const a = hell(z), b = hell(bg); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05) > 1.7 ? z : null;
}

function wahl(a) {
  const s = a.icon && { ...a.icon, bg: farbe(a.icon.bg), fg: farbe(a.icon.fg), z: farbe(a.icon.z || a.icon.accent) };
  if (s?.kind === 'image' && s.url) return { bild: s.url, bg: s.bg, zoom: +s.zoom || 0 };
  if (s?.kind === 'glyph' && Object.hasOwn(GLYPHS, s.glyph)) return { f: s.glyph, bg: s.bg || '#1c2322', fg: s.fg, z: s.z || zweite(s.glyph, s.bg || '#1c2322') };
  if (s?.kind === 'text' && s.text) { const bg = s.bg || '#1c2322'; return { t: [...s.text].slice(0, 3).join(''), bg, fg: s.fg }; }
  const name = `${a.subdomain || ''} ${a.title || ''}`.toLowerCase(), r = RATEN.find(([m]) => m.test(name));
  if (r) return { f: r[1], bg: r[2], fg: r[3], z: r[4] };
  const p = PAL[streu(a.subdomain || a.id || a.title) % PAL.length], bg = FARBE.test(a.preview?.color) && hell(a.preview.color) < .75 && hell(a.preview.color) > .012 ? a.preview.color : p[0];
  return { t: kuerzel(kurz(a)), bg, fg: bg === p[0] ? p[1] : null };
}

/** Grundfarbe des Symbols, z. B. für getönte Flächen. */
export const symbolFarbe = a => wahl(a).bg || a.preview?.color || '#88aaaa';

export function symbol(a) {
  const s = wahl(a);
  let k, bg = FARBE.test(s.bg || '') ? s.bg : '#ffffff', stil = '';
  if (s.bild) {
    const p = passung(s.bild);
    if (s.zoom) stil = `--z:${s.zoom}`; else if (p) { bg = p.z === .74 && FARBE.test(s.bg || '') ? s.bg : p.bg; stil = `--z:${p.z}`; } else stil = `--z:${s.bg ? .8 : .74}`;
    k = `<img src="${esc(s.bild)}" alt="" style="${stil}" draggable="false" loading="lazy" decoding="async" ${s.zoom ? '' : `data-symbolbild="${s.bg || ''}"`}>`;
  } else if (s.f) k = `<svg viewBox="0 0 48 48" aria-hidden="true">${GLYPHS[s.f]}</svg>`;
  else { const l = Math.min(3, [...s.t].length); k = `<b class="l${l}"><span>${/²$/.test(s.t) ? esc(s.t.slice(0, -1)) + '<sup>2</sup>' : esc(s.t)}</span></b>`; }
  const fg = FARBE.test(s.fg || '') ? s.fg : schriftAuf(bg), z = FARBE.test(s.z || '') ? s.z : fg;
  return `<span class="ic" style="--bg:${bg};--fg:${fg};--z2:${z}">${k}</span>`;
}

export const huelle = (a, extra = '') => `<span class="huelle${abgelaufen(a) ? ' alt' : ''}">${symbol(a)}${extra}</span>`;

export function marke(a) {
  if (kaputt(a)) return `<span class="marke fehler">${icon('achtung')}</span>`;
  if (lage(a) === 'stopped') return `<span class="marke halt">${icon('halt')}</span>`;
  if (a.status === 'error') return `<span class="marke fehler">${icon('achtung')}</span>`;
  if (a.status === 'building') return `<span class="marke halt dreht">${icon('neu')}</span>`;
  const t = (zeit(a.expires_at) - jetzt()) / TAG;
  return a.expires_at && t > 0 && t < 4 && !abgelaufen(a) ? `<span class="marke">${t < 1 ? Math.max(1, Math.floor(t * 24)) + ' h' : Math.floor(t) + ' T'}</span>` : '';
}
export const zustandText = a => kaputt(a) ? (a.problem.kind === 'crashed' ? ', abgestürzt' : ', antwortet nicht') : lage(a) === 'stopped' ? ', angehalten' : a.status === 'error' ? ', Fehler' : abgelaufen(a) ? ', abgelaufen' : '';

/** Symbol als Knopf: mit Name darunter (Startseite, Ordner) oder als kleines Symbol. */
export const appKnopf = (a, name = true) => `<button type="button" class="${name ? 'app' : 'mini'}" data-app="${esc(a.id)}" aria-label="${esc(kurz(a) + zustandText(a))}"${name ? '' : ` data-tip="${esc(kurz(a))}"`}>${huelle(a, marke(a))}${name ? `<span class="n">${esc(kurz(a))}</span>` : ''}</button>`;

/* Vorschaubild: Farbfläche sofort, kleines Bild, auf Wunsch wird das große darüber eingeblendet.
   Ohne Bild: Symbol auf getönter Fläche. Klasse .vb, Größe bestimmt der Aufrufer. */
export const hatBild = a => a.preview?.state === 'ok' && !!a.preview.small;
export function vorschau(a, { gross = false } = {}) {
  if (!hatBild(a)) return `<span class="vb leer" style="--ton:${symbolFarbe(a)}">${huelle(a)}</span>`;
  const p = a.preview;
  return `<span class="vb" style="background-color:${FARBE.test(p.color) ? p.color : 'var(--flaeche2)'}"><img src="${esc(p.small)}" alt="" draggable="false" decoding="async">${gross && p.large ? `<img class="gr" src="${esc(p.large)}" alt="" draggable="false" decoding="async">` : ''}</span>`;
}
const geholt = new Set();
/** Großes Vorschaubild im Voraus holen (beim Überfahren oder Antippen). */
export function vorladen(a) {
  const u = hatBild(a) && a.preview.large; if (!u || geholt.has(u)) return;
  geholt.add(u); const i = new Image(); i.decoding = 'async'; i.src = u;
}

/* Fremde Favicons passen selten genau: Rand prüfen, dann füllen oder mit Luft auf ruhigen Grund setzen. */
const MERK = 'snapSymbolPassung2';
let gemerkt; try { gemerkt = JSON.parse(localStorage[MERK] || '{}'); } catch { gemerkt = {}; }
const passung = url => gemerkt[url];
function miss(img) {
  const n = 32, c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, n, n);
  const d = x.getImageData(0, 0, n, n).data, px = (i, j) => { const k = (j * n + i) * 4; return [d[k], d[k + 1], d[k + 2], d[k + 3]]; };
  const m = n >> 1, seiten = [px(m, 1), px(m, n - 2), px(1, m), px(n - 2, m)], hex = p => '#' + p.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
  if (seiten.every(p => p[3] > 200)) { // Fläche reicht bis an alle vier Ränder: ganz füllen
    const ecken = [px(0, 0), px(n - 1, 0), px(0, n - 1), px(n - 1, n - 1)].every(p => p[3] > 200);
    return { z: ecken ? 1 : 1.06, bg: hex(seiten[0]) };
  }
  // Abgerundete Kachel mit Luft drumherum: so weit vergrößern, bis sie das Symbol füllt
  let l = n, r = -1, o = n, u = -1; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (px(i, j)[3] > 128) { l = Math.min(l, i); r = Math.max(r, i); o = Math.min(o, j); u = Math.max(u, j); }
  const b = r - l + 1, h = u - o + 1, e = Math.round(b * .13);
  if (b > n * .55 && Math.abs(b - h) <= 2 && Math.abs(l + r - o - u) <= 4 && Math.abs(l + r + 1 - n) <= 3 && [px(l + e, o + e), px(r - e, o + e), px(l + e, u - e), px(r - e, u - e), px(m, o + 1), px(m, u - 1), px(l + 1, m), px(r - 1, m)].every(p => p[3] > 200)) return { z: +(n / b * 1.07).toFixed(3), bg: hex(px(m, o + 2)) };
  let licht = 0, dicht = 0; for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 60) { dicht++; licht += (d[k] * .3 + d[k + 1] * .59 + d[k + 2] * .11); }
  return { z: .74, bg: dicht && licht / dicht > 205 ? '#1c2322' : '#ffffff' };
}
if (typeof document !== 'undefined') document.addEventListener('load', e => {
  const i = e.target; if (!i.matches?.('[data-symbolbild]')) { if (i.matches?.('.vb>img')) i.classList.add('da'); return; }
  const u = i.getAttribute('src'); let p = gemerkt[u];
  if (!p) try {
    p = gemerkt[u] = miss(i); const k = Object.keys(gemerkt); if (k.length > 600) delete gemerkt[k[0]];
    localStorage[MERK] = JSON.stringify(gemerkt);
  } catch { return; }
  i.style.setProperty('--z', p.z); i.closest('.ic')?.style.setProperty('--bg', p.z === .74 && i.dataset.symbolbild || p.bg);
}, true);
