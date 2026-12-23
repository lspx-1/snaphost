// Sortieren mit Maus oder Finger: auf Ordner, zwischen andere Apps, aufeinander (neuer Ordner), ins Dock, in den Papierkorb.
// Maus: ziehen. Finger: lange drücken, dann ziehen; ohne Bewegung öffnet sich das Menü.
import { $, $$, ruhig, melde, tipWeg, menueWeg, abgelaufen } from './teile.js';
import { huelle } from './symbole.js';
import { app, ordner, inOrdner, lose, imDock, alleOrdner, ordne, setzeAn, plaetze, wegwerfen, aufStartseite, inOrdnerTun, freierOrdnerName, wer, DOCK_MAX, ORDNER_ABGELAUFEN } from './zustand.js';
import { oberste, schliesse } from './ebenen.js';
import { zeigOrdner } from './ordner.js';
import { appMenue } from './appmenue.js';
import { waehltGerade, gewaehlt, beendeAuswahl } from './auswahl.js';
import { dockPlatz } from './home.js';

const HALTEN = 380, FEDER = 700;
let warte = null, z = null, stumm = 0;
export const ziehtGerade = () => !!z;
const danach = new Set();
/** fn einmal rufen, sobald nicht mehr gezogen wird (oder sofort). */
export const nachDemZiehen = fn => { if (z) danach.add(fn); else fn(); };
const bremse = e => { if (z || warte?.gehalten) e.preventDefault(); };

addEventListener('pointerdown', e => {
  if (z || e.button || !e.isPrimary || e.target.closest('.menue,input,a,.fuss,.leiste,[data-kopie],[data-behalten]')) return;
  const el = e.target.closest('.app[data-app],.mini[data-app]') || e.target.closest('.ordner [data-auf]'); if (!el) return;
  const finger = e.pointerType !== 'mouse';
  warte = { el, x: e.clientX, y: e.clientY, finger, id: e.pointerId };
  if (finger) {
    el.addEventListener('touchmove', bremse, { passive: false });
    warte.uhr = setTimeout(() => { if (!warte) return; warte.gehalten = true; navigator.vibrate?.(12); hebe(warte, true); }, HALTEN);
  }
}, true);

addEventListener('pointermove', e => {
  if (z && e.pointerId === z.id) { z.x = e.clientX; z.y = e.clientY; if (Math.hypot(z.x - z.x0, z.y - z.y0) > 9) z.bewegt = true; return; }
  if (!warte || e.pointerId !== warte.id) return;
  const weit = Math.hypot(e.clientX - warte.x, e.clientY - warte.y);
  if (warte.finger) { if (weit > 10) lass(); } else if (weit > 6) { const w = warte; w.nx = e.clientX; w.ny = e.clientY; hebe(w); }
}, true);
addEventListener('pointerup', e => {
  if (z && e.pointerId === z.id) { stumm = performance.now(); e.preventDefault(); legAb(); } else lass();
}, true);
addEventListener('pointercancel', () => { if (z) brichAb(); else lass(); }, true);
addEventListener('blur', () => { if (z) brichAb(); else lass(); });
addEventListener('click', e => { if (performance.now() - stumm < 80) { e.preventDefault(); e.stopPropagation(); } }, true);
addEventListener('contextmenu', e => { if (z || warte?.finger) { e.preventDefault(); e.stopPropagation(); } }, true);
addEventListener('keydown', e => { if (z && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); brichAb(); } }, true);
document.addEventListener('dragstart', e => { if (e.target.closest?.('#home,.o,#dock')) e.preventDefault(); });
function lass() { if (warte) { clearTimeout(warte.uhr); warte.el.removeEventListener('touchmove', bremse); warte = null; } }

/* ---------- Aufnehmen ---------- */
function hebe(w, finger) {
  clearTimeout(w.uhr); warte = null;
  const typ = w.el.dataset.app ? 'app' : 'ordner', x = w.nx ?? w.x, y = w.ny ?? w.y;
  let apps = [], o = null, muster, breite;
  if (typ === 'app') {
    const a = app(w.el.dataset.app); if (!a) return;
    const wahl = gewaehlt(); apps = waehltGerade() && wahl.includes(a) ? [a, ...wahl.filter(b => b !== a)] : [a];
    muster = $('.huelle', w.el);
  } else {
    o = ordner(w.el.dataset.auf); if (!o) return; // der Ordner „Abgelaufen“ bleibt, wo er ist
    muster = $('.platte', w.el.closest('.ordner'));
  }
  tipWeg(); menueWeg();
  const r = muster.getBoundingClientRect(); breite = r.width;
  const g = document.createElement('div'); g.className = 'geist';
  if (typ === 'app') {
    const ic = muster.offsetWidth; g.style.setProperty('--ic', ic + 'px'); g.style.width = g.style.height = ic + 'px'; breite = ic;
    g.innerHTML = apps.slice(0, 3).map(a => huelle(a)).join('') + (apps.length > 1 ? `<span class="zahl">${apps.length}</span>` : '');
  } else {
    const kopie = muster.cloneNode(true); kopie.style.width = r.width + 'px'; kopie.style.height = r.height + 'px'; const h = document.createElement('div'); h.className = 'ordner'; h.append(kopie); g.append(h); g.style.width = r.width + 'px'; g.style.height = r.height + 'px';
  }
  document.body.append(g);
  z = { typ, apps, o, g, el: w.el, id: w.id, finger, x, y, x0: x, y0: y, gx: Math.min(Math.max(x - r.x, 0), r.width) / r.width, gy: Math.min(Math.max(y - r.y, 0), r.height) / r.height, b: g.offsetWidth, h: g.offsetHeight, s: r.width / breite || 1, soll: typ === 'app' ? Math.max(1.12, Math.min(1.5, 56 / breite)) : .62, ausDock: !!w.el.closest('#dock'), ziel: null };
  if (finger) w.el.addEventListener('touchmove', bremse, { passive: false });
  document.body.classList.add('zieht'); if (typ === 'app' && !(finger)) document.body.classList.add('zieht-app');
  verstecke(true);
  z.raf = requestAnimationFrame(takt);
}
function verstecke(an) {
  if (z.typ === 'app') { const ids = z.apps.map(a => a.id); $$('.app[data-app],.mini[data-app]').forEach(e => e.classList.toggle('gezogen', an && ids.includes(e.dataset.app))); }
  else $(`[data-ordner="${CSS.escape(z.o.id)}"]`)?.classList.toggle('gezogen', an);
}

let zuletzt = 0;
function takt(t) {
  if (!z) return;
  const dt = Math.min(40, t - (zuletzt || t)); zuletzt = t;
  z.s += (z.soll - z.s) * (ruhig() ? 1 : 1 - Math.exp(-dt / 55));
  z.g.style.transform = `translate(${z.x - z.gx * z.b * z.s}px,${z.y - z.gy * z.h * z.s}px) scale(${z.s})`;
  if (z.bewegt || !z.finger) { if (z.typ === 'app') document.body.classList.add('zieht-app'); rolle(dt); suche(); }
  z.raf = requestAnimationFrame(takt);
}
function rolle(dt) {
  const l = oberste('ordner'), box = l ? $('.o-feld', l.i) : $('#home'), r = l ? box.getBoundingClientRect() : { top: 0, bottom: innerHeight };
  const o = r.top + 64 - z.y, u = z.y - (r.bottom - (l ? 50 : 40)); // unten liegt das Dock, dort erst ganz am Rand
  const v = o > 0 ? -o : u > 0 ? u : 0; if (v) box.scrollTop += Math.max(-1, Math.min(1, v / 60)) * dt * .9;
}

/* ---------- Ziel finden ---------- */
const mitte = r => [r.x + r.width / 2, r.y + r.height / 2];
function setzZiel(n) {
  const a = z.ziel; if (a?.k === n?.k) return; z.ziel = n; clearTimeout(z.feder);
  $$('.ziel,.paar,.weiche-l,.weiche-r').forEach(e => e.classList.remove('ziel', 'paar', 'weiche-l', 'weiche-r'));
  const lu = $('#luecke'); lu.classList.remove('an'); if (!n) return;
  n.el?.classList.add(n.art === 'paar' ? 'paar' : 'ziel');
  if (n.strich) {
    const { x, y, h } = n.strich; lu.style.height = h + 'px'; lu.style.transform = `translate(${x - 2.5}px,${y}px)`; lu.classList.add('an');
    n.links?.classList.add('weiche-l'); n.rechts?.classList.add('weiche-r');
  }
  if (n.feder) z.feder = setTimeout(() => { if (z?.ziel === n) n.feder(); }, n.dauer || FEDER);
}
// Einfügestelle in einer Reihe von Elementen: das nächste Symbol und die Seite davon
function stelle(els, x, y) {
  let b = null, bd = Infinity;
  els.forEach((e, i) => { const r = e.getBoundingClientRect(), [mx, my] = mitte(r), d = Math.abs(x - mx) + Math.abs(y - my) * 2.2; if (d < bd) { bd = d; b = { e, i, r, mx, my }; } });
  return b;
}
function platz(art, els, x, y, mehr) {
  const sicht = els.filter(e => !e.classList.contains('gezogen')), n = stelle(sicht, x, y);
  if (!n) return { k: art + ':leer', art, vor: null, ...mehr };
  const nach = x > n.mx, i = n.i + (nach ? 1 : 0), ic = $('.huelle,.platte', n.e).getBoundingClientRect();
  const l = sicht[i - 1], r = sicht[i], reihe = (a, b) => a && b && Math.abs(a.getBoundingClientRect().y - b.getBoundingClientRect().y) < 12;
  const dock = art === 'dock', rand = nach ? n.r.right : n.r.x;
  return { k: art + ':' + (r?.dataset.app || r?.dataset.ordner || 'ende') + nach, art, vor: r?.dataset.app || r?.dataset.ordner || null, strich: { x: dock ? (nach ? n.r.right + 8 : n.r.x - 8) : rand, y: ic.y + 2, h: ic.height - 4 }, links: nach ? n.e : reihe(l, n.e) ? l : null, rechts: nach ? (reihe(n.e, r) ? r : null) : n.e, ...mehr };
}

function suche() {
  const { x, y } = z, e = document.elementFromPoint(x, y); if (!e) return setzZiel(null);
  if (z.typ === 'ordner') {
    if (!e.closest('#home')) return setzZiel(null);
    return setzZiel(platz('reihe', $$('#feld [data-ordner]').filter(k => k.dataset.ordner !== ORDNER_ABGELAUFEN), x, y));
  }
  if (e.closest('#eimer')) return setzZiel({ k: 'eimer', art: 'eimer', el: $('#eimer') });
  const alt = z.apps.some(abgelaufen);
  const l = oberste('ordner');
  if (l) {
    const r = l.r;
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { z.sprung = null; return setzZiel(l.ordner === ORDNER_ABGELAUFEN || alt ? null : platz('ordnerplatz', $$('.app[data-app]', l.i), x, y, { id: l.ordner })); }
    // Gerade aufgesprungen und der Zeiger war noch nicht drin: offen lassen, Loslassen legt trotzdem in den Ordner
    if (z.sprung?.id === l.ordner) { const weg = Math.hypot(x - z.sprung.x, y - z.sprung.y) > 60; return setzZiel({ k: 'sprung' + weg, art: 'ordnerplatz', id: l.ordner, vor: null, dauer: 1100, feder: weg && (() => { z.sprung = null; schliesse(); }) }); }
    return setzZiel({ k: 'raus', art: 'raus', feder: () => schliesse(), dauer: 260 });
  }
  if (alt) return setzZiel(null); // Abgelaufene Apps lassen sich nur wegwerfen
  if (e.closest('#dock')) return setzZiel(platz('dock', $$('#dock .app[data-app]'), x, y));
  const o = e.closest('[data-ordner]');
  if (o) {
    const id = o.dataset.ordner; if (id === ORDNER_ABGELAUFEN) return setzZiel(null);
    return setzZiel({ k: 'ordner:' + id, art: 'ordner', id, el: o, feder: () => { z.sprung = { id, x: z.x, y: z.y }; zeigOrdner(id); verstecke(true); } });
  }
  const a = e.closest('.zelle>.app[data-app]');
  if (a && !a.classList.contains('gezogen')) {
    const [mx, my] = mitte($('.huelle', a).getBoundingClientRect()), h = z.b;
    const nah = z.ziel?.art === 'paar' && z.ziel.id === a.dataset.app ? .52 : .34; // einmal getroffen, hält es fest
    if (Math.abs(x - mx) < h * nah && Math.abs(y - my) < h * .5) return setzZiel({ k: 'paar:' + a.dataset.app, art: 'paar', id: a.dataset.app, el: a });
  }
  if (e.closest('#home')) return setzZiel(platz('heim', $$('#feld .zelle>.app[data-app]'), x, y));
  setzZiel(null);
}

/* ---------- Ablegen ---------- */
const gemeinsam = (a, b) => { // „halfkey“ und „halfkey-stellar“ → „Halfkey“
  const x = a.subdomain.split('-'), y = b.subdomain.split('-'), k = []; for (let i = 0; i < Math.min(x.length, y.length) && x[i] === y[i]; i++) k.push(x[i]);
  const n = k.join(' '); return n.length > 2 && /[a-z]/.test(n) ? n[0].toUpperCase() + n.slice(1) : '';
};
function legAb() {
  const { ziel: n, typ, apps, finger, bewegt } = z;
  if (finger && !bewegt) { const { el, x, y, typ: t, o } = z; brichAb(true); if (t === 'app') appMenue(app(el.dataset.app), x, y, { imDockTeil: !!el.closest('#dock') }); else dispatchEvent(new CustomEvent('snap:ordnermenue', { detail: { o, x, y } })); return; }
  if (!n) return brichAb();
  const wirf = f => { const zs = z; schluss(); f(); return zs; };
  let zs, ziel = () => $(`.o-feld [data-app="${CSS.escape(apps[0].id)}"] .huelle`) || $(`#feld .app[data-app="${CSS.escape(apps[0]?.id)}"] .huelle`);
  const index = (liste, vor) => { const rest = liste.filter(a => !apps.includes(a)), i = vor ? rest.findIndex(a => a.id === vor) : rest.length; return [rest, i < 0 ? rest.length : i]; };
  if (typ === 'ordner') {
    const rest = alleOrdner().filter(o => o !== z.o), i = n.vor ? rest.findIndex(o => o.id === n.vor) : rest.length, j = i < 0 ? rest.length : i, ganz = alleOrdner().indexOf(z.o), o = z.o;
    if (j === ganz) return brichAb();
    const p = plaetze(rest, j), neu = [...rest.slice(0, j), o, ...rest.slice(j)];
    zs = wirf(() => ordne({ folders: p ? [{ name: o.name, position: p[0] }] : neu.map((x, k) => ({ name: x.name, position: k + 1 })) }, `Ordner „${o.name}“ verschoben`));
    ziel = () => $(`[data-ordner="${CSS.escape(o.id)}"] .platte`);
  } else if (n.art === 'eimer') { zs = wirf(() => { if (waehltGerade()) beendeAuswahl(); wegwerfen(apps); }); ziel = () => $('#hoch'); zs.weg = true; }
  else if (n.art === 'ordner') {
    if (apps.every(a => a.folderId === n.id && !a.dock)) return brichAb();
    const dock = z.ausDock; zs = wirf(() => inOrdnerTun(apps, n.id, `${wer(apps)} ${apps.length === 1 ? 'liegt' : 'liegen'} jetzt in „${ordner(n.id).name}“`, dock));
    ziel = () => $(`[data-ordner="${CSS.escape(n.id)}"] [data-app="${CSS.escape(apps[0].id)}"] .huelle`) || $(`[data-ordner="${CSS.escape(n.id)}"] .platte`);
  } else if (n.art === 'ordnerplatz') {
    const [rest, i] = index(inOrdner(n.id), n.vor), alt = inOrdner(n.id), gleich = apps.length === 1 && alt.indexOf(apps[0]) === i;
    if (gleich) return brichAb();
    const neu = !alt.includes(apps[0]); zs = wirf(() => ordne({ moves: setzeAn(rest, apps, i, { folder: n.id }) }, neu ? `${wer(apps)} ${apps.length === 1 ? 'liegt' : 'liegen'} jetzt in „${ordner(n.id).name}“` : `${wer(apps)} verschoben`));
  } else if (n.art === 'paar') {
    const b = app(n.id), g = gemeinsam(apps[0], b), name = freierOrdnerName(g || undefined);
    zs = wirf(() => ordne({ folders: [{ name }], moves: [{ app: b.id, folder: name, position: 1, dock: false }, ...apps.map((a, k) => ({ app: a.id, folder: name, position: k + 2, dock: false }))] }, `Neuer Ordner „${name}“`));
    ziel = () => $(`[data-ordner="${CSS.escape(ordner(name)?.id || '')}"] .platte`); zs.neuerOrdner = name;
  } else if (n.art === 'dock') {
    const [rest, i] = index(imDock(dockPlatz()), n.vor), alt = imDock(dockPlatz());
    if (imDock().filter(a => !apps.includes(a)).length + apps.length > DOCK_MAX) { brichAb(); return melde(`Im Dock ist Platz für ${DOCK_MAX} Apps. Nimm zuerst eine heraus.`); }
    if (apps.length === 1 && alt.indexOf(apps[0]) === i) return brichAb();
    const neu = !apps[0].dock; zs = wirf(() => ordne({ moves: setzeAn(rest, apps, i, { dock: true }) }, neu ? `${wer(apps)} ${apps.length === 1 ? 'liegt' : 'liegen'} jetzt im Dock` : `${wer(apps)} verschoben`));
    ziel = () => $(`#dock [data-app="${CSS.escape(apps[0].id)}"] .huelle`);
  } else if (n.art === 'raus') { zs = wirf(() => { schliesse(); aufStartseite(apps); }); }
  else {
    const L = lose(dockPlatz()), [rest, i] = index(L, n.vor), neu = !L.includes(apps[0]);
    if (!neu && apps.length === 1 && L.indexOf(apps[0]) === i) return brichAb();
    zs = wirf(() => ordne({ moves: setzeAn(rest, apps, i, { folder: null, dock: false }) }, neu ? `${wer(apps)} ${apps.length === 1 ? 'liegt' : 'liegen'} jetzt auf der Startseite` : `${wer(apps)} verschoben`));
  }
  if (waehltGerade() && apps.length > 1) beendeAuswahl();
  lande(zs, ziel()).then(() => { if (zs.neuerOrdner && !oberste()) zeigOrdner(ordner(zs.neuerOrdner)?.id, { benennen: true }); });
}

async function lande(zs, el) {
  const g = zs.g, r = el?.getBoundingClientRect(), dauer = ruhig() ? 1 : 260;
  if (!r?.width) { await g.animate([{ opacity: 1 }, { opacity: 0 }], dauer).finished.catch(() => {}); g.remove(); return; }
  const gross = el.matches('.platte,.hoch') && zs.typ === 'app', s = gross ? .3 : r.width / zs.b;
  if (!gross) el.style.opacity = 0;
  // liegt das Ziel in einer Zelle, die gerade rutscht, zählt ihr Endplatz
  const zelle = el.closest('.zelle'); let dx = 0, dy = 0; if (zelle) { const t = new DOMMatrix(getComputedStyle(zelle).transform); dx = t.e; dy = t.f; }
  const x = r.x - dx + (r.width - zs.b * s) / 2, y = r.y - dy + (r.height - zs.h * s) / 2;
  await g.animate([{ transform: g.style.transform, opacity: 1 }, { transform: `translate(${x}px,${y}px) scale(${s})`, opacity: gross ? 0 : 1 }], { duration: dauer, easing: 'cubic-bezier(.2,.9,.3,1.05)', fill: 'forwards' }).finished.catch(() => {});
  el.style.opacity = ''; g.remove();
}
function schluss() {
  cancelAnimationFrame(z.raf); clearTimeout(z.feder); setzZiel(null); verstecke(false);
  z.el.removeEventListener('touchmove', bremse); document.body.classList.remove('zieht', 'zieht-app'); z = null; zuletzt = 0;
  const l = [...danach]; danach.clear(); l.forEach(f => f());
}
function brichAb(sofort) {
  const zs = z, el = zs.typ === 'app' ? $('.huelle', zs.el) : $('.platte', zs.el.closest('.ordner') || document); schluss();
  if (sofort) zs.g.remove(); else lande(zs, el?.isConnected ? el : null);
}
