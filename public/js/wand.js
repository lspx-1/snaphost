// Hintergrund und Hell/Dunkel. Beide Seiten haben je einen eigenen Hintergrund, die Wahl liegt auf dem Server.
//
// Am <html> stehen: data-theme (Fenster hell oder dunkel), data-wand ('snow' | 'oled' | 'own') und data-ton: ob auf dem
// Bild dunkle oder helle Schrift liegt. Bei eigenen Bildern entscheidet das die gemessene Helligkeit.
// data-knapp: das Bild ist zu fleckig oder zu wenig abgedunkelt, die Namen bekommen einen kräftigeren Schatten.
// localStorage.snapWand hält beide Seiten fertig ausgerechnet bereit. Das Skript im Kopf von index.html setzt sie,
// bevor etwas gezeichnet wird, deshalb blitzt beim Laden nichts auf.
//
// waehle(seite, w, dim)  Hintergrund für 'hell' oder 'dunkel' setzen, zeigen und speichern
// uebernimm(vomServer)   Stand vom Server anzeigen; zeigDim(n) nur zeigen, solange am Regler gezogen wird
// probiere(w, seite)     beim Durchblättern: Farben eines anderen Hintergrunds zeigen, ohne ihn zu wählen. probeEnde() zeigt wieder die Wahl
import { $, icon, ruhig } from './teile.js';
import { daten, optimistisch, benachrichtige } from './zustand.js';
import { aendere } from './api.js';

const schnee = m => ({ id: 'schnee-' + m, kind: 'snow', wide: `/bilder/wand-${m}.webp?v=1`, tall: `/bilder/wand-${m}.webp?v=1`, dim: 0 });
const wurzel = document.documentElement;
let seite = wurzel.dataset.theme === 'dunkel' ? 'dunkel' : 'hell', gast = false;
let stand = { rev: -1, hell: schnee('hell'), dunkel: schnee('dunkel') };
try { const s = JSON.parse(localStorage.snapWand || 'null'); if (s?.hell && s?.dunkel) stand = { rev: s.rev, hell: s.hell, dunkel: s.dunkel }; } catch {}

export const dunkel = () => seite === 'dunkel';
export const jetzt = m => stand[m || seite];

/* Lesbarkeit. low und high: Helligkeit (0 bis 1), unter der 10 % und 90 % des Bildes liegen */
const lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
const hell = w => w.high ?? .9, tief = w => w.low ?? .2;
const kDunkleSchrift = (w, d) => (lin(tief(w) * (1 - d / 100)) + .05) / .062, kHelleSchrift = (w, d) => 1.05 / (lin(hell(w) * (1 - d / 100)) + .05);
function ton(w, m, d) {
  const a = kDunkleSchrift(w, d), b = kHelleSchrift(w, d);
  return m === 'dunkel' ? (b >= 2.9 || b >= a ? 'dunkel' : 'hell') : a >= 3 || a >= b ? 'hell' : 'dunkel';
}
/** So viel abdunkeln, dass weiße Schrift auch auf den hellen Stellen steht. Helle Bilder im hellen Modus bleiben, wie sie sind. */
export function passendesDim(w, m) {
  if (w.kind !== 'own') return 0;
  if (w.dims?.[m] != null) return w.dims[m];
  return m === 'hell' && kDunkleSchrift(w, 0) >= 3 ? 0 : Math.min(70, Math.max(0, Math.ceil((1 - .58 / Math.max(.01, hell(w))) * 100)));
}

const GRUND = { hell: '#dde6e6', dunkel: '#141b1d' };
export function rechne(w, m) {
  if (w.kind === 'oled') return { art: 'oled', ton: 'dunkel', quer: w.wide, hoch: w.tall, dim: 0, grund: '#000000' };
  if (w.kind === 'own') return { art: 'own', ton: ton(w, m, w.dim || 0), quer: w.wide, hoch: w.tall, dim: (w.dim || 0) / 100, grund: w.color || GRUND[m], knapp: Math.max(kDunkleSchrift(w, w.dim || 0), kHelleSchrift(w, w.dim || 0)) < 2.9 };
  return { art: 'snow', ton: m, quer: w.wide, hoch: w.tall, dim: 0, grund: GRUND[m] };
}
const sichere = () => { try { localStorage.snapWand = JSON.stringify({ ...stand, css: { hell: rechne(stand.hell, 'hell'), dunkel: rechne(stand.dunkel, 'dunkel') } }); } catch {} };
const merkeSeite = () => { try { localStorage.snapThema = dunkel() ? 'd' : 'h'; } catch {} };

/* Anzeigen */
const url = u => u ? `url("${u}")` : 'none';
const passend = c => innerHeight > innerWidth ? c.hoch : c.quer;
const geholt = new Map(); // Adresse → Promise, damit Vorholen und Anzeigen dasselbe Bild benutzen
export function vorholen(w) {
  const u = w && passend({ quer: w.wide, hoch: w.tall }); if (!u) return Promise.resolve();
  if (!geholt.has(u)) { const i = new Image(); i.src = u; geholt.set(u, i.decode().catch(() => { geholt.delete(u); })); if (geholt.size > 6) geholt.delete(geholt.keys().next().value); }
  return geholt.get(u);
}
function setze(m, c) {
  Object.assign(wurzel.dataset, { theme: m, wand: c.art, ton: c.ton }); wurzel.toggleAttribute('data-knapp', !!c.knapp);
  for (const [k, v] of [['--wand-quer', url(c.quer)], ['--wand-hoch', url(c.hoch)], ['--dim', c.dim], ['--grund', c.grund]]) wurzel.style.setProperty(k, v);
  $('meta[name=theme-color]').content = '#' + c.grund.slice(1).match(/../g).map(x => Math.round(parseInt(x, 16) * (1 - c.dim)).toString(16).padStart(2, '0')).join('');
  const k = $('#thema'), d = m === 'dunkel'; k.innerHTML = icon(d ? 'sonne' : 'mond'); k.setAttribute('aria-label', d ? 'Hell anzeigen' : 'Dunkel anzeigen'); k.dataset.tip = d ? 'Hell' : 'Dunkel';
}
let lauf = 0, gezeigt = '', probe = false;
async function zeige(weich = true) {
  if (probe) return;
  const n = ++lauf, m = seite, w = gast && stand[m].kind === 'own' ? schnee(m) : stand[m], c = rechne(w, m), neu = JSON.stringify([m, c]);
  if (neu === gezeigt) return;
  const anderesBild = !gezeigt.includes(JSON.stringify(c.quer));
  // Erst wenn das Bild da ist, wechseln Bild und Farben zusammen. Bei langsamer Leitung nicht ewig warten.
  if (gezeigt && anderesBild) { await Promise.race([vorholen(w), new Promise(r => setTimeout(r, 2500))]); if (n !== lauf) return; }
  if (gezeigt && anderesBild && weich && !ruhig()) {
    const alt = document.createElement('i'); alt.className = 'wand-alt'; alt.style.cssText = wurzel.style.cssText; $('.wand').prepend(alt);
    alt.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 620, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'forwards' }).finished.catch(() => {}).then(() => alt.remove());
  }
  gezeigt = neu; setze(m, c);
}
export function zeigDim(n) { const w = { ...stand[seite], dim: n }, c = rechne(w, seite); gezeigt = ''; lauf++; setze(seite, c); }
export function probiere(w, m) { probe = true; gezeigt = ''; lauf++; setze(m, rechne({ ...w, dim: passendesDim(w, m) }, m)); }
export function probeEnde() { probe = false; gezeigt = ''; zeige(false); }

/* Ändern */
export function zeigSeite(m) { seite = m; merkeSeite(); return zeige(); }
export const wechsle = () => zeigSeite(dunkel() ? 'hell' : 'dunkel');

let wahlen = 0;
export function waehle(m, w, dim = passendesDim(w, m)) {
  const nr = ++wahlen, alt = stand[m], altSeite = seite;
  stand[m] = { ...w, dim }; seite = m; merkeSeite(); sichere(); zeige();
  optimistisch(() => { daten.wallpaper = { ...daten.wallpaper, [m]: stand[m] }; }, async () => {
    const r = await aendere('/api/wallpapers', { [m]: { id: w.id, dim }, mode: m }); stand.rev = r.current.rev; sichere();
  }).catch(e => { // nicht gespeichert: Bild und Hell/Dunkel wie vorher, außer es wurde inzwischen neu gewählt
    if (nr !== wahlen) return;
    stand[m] = alt; if (seite === m) seite = altSeite; merkeSeite(); sichere(); zeige();
    if (e.status !== 401) { daten.wallpaper = { ...daten.wallpaper, [m]: alt }; benachrichtige('lokal'); }
  });
}
export function uebernimm(w = daten.wallpaper) {
  if (!w?.hell || !w.dunkel) return;
  gast = false;
  // Auf einem anderen Gerät wurde gewählt: einmal auf dieselbe Seite wechseln, danach gilt wieder der eigene Schalter
  if (w.rev !== stand.rev && w.mode) { seite = w.mode; merkeSeite(); }
  stand = { rev: w.rev, hell: w.hell, dunkel: w.dunkel }; sichere(); zeige();
}
/** Nach dem Abmelden ist kein eigenes Bild mehr zu sehen. */
export const versteckeEigene = () => { gast = true; zeige(false); };

zeige(false);
