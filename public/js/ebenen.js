// Ebenen wachsen aus ihrem Ursprung und fallen beim Schließen dorthin zurück.
// Bewegt werden nur transform und opacity: vier ineinander liegende Fenster halten je eine runde Ecke,
// ihr gemeinsamer Ausschnitt ist die wachsende Karte. Dadurch bleiben Ecken und Inhalt unverzerrt.
//
// oeffne({ quelle, b, h, html, label, art, nach, vorZu, decke, klar, adresse }) → l
//   quelle   () => Element, aus dem die Karte wächst (oder null)      b, h  gewünschte Größe in px
//   html     Inhalt, füllt die Karte (height:100%)                    label Name für Vorlesehilfen
//   art      Klasse und Kennung ('projekt','ordner','suche','upload') klar  durchscheinende Karte
//   nach     (inhalt, l) => …  Ereignisse anhängen                    vorZu () => … kurz vor dem Schließen
//   decke    () => html, liegt beim Wachsen kurz darüber (das Symbol) adresse '#…' für die Adresszeile
//   Auf dem Handy füllt eine Ebene den Schirm. l.alsBlatt(true) lässt oben Platz, damit man die Startseite sieht.
//   Das Element mit data-fokus bekommt den Fokus. l = { el, s, i, art, zeichne, nimm, app, groesse(b,h), … }
// lege({ el, art, frei, raus, … }) → l   eine Ebene ohne Karte, mit denselben Regeln für Esc, Zurück-Taste und Abmelden.
//   frei: die Startseite bleibt sichtbar und scrollbar, reagiert aber nicht    raus(sofort) räumt beim Schließen auf
// schliesse(sofort) schließt die oberste Ebene. ebenen ist die Liste der offenen Ebenen.
// frage({ titel, text, knopf, rot }) → Promise<boolean>, eingabe({ titel, wert, knopf }) → Promise<string|null>
import { $, $$, esc, icon, klein, ruhig, tipWeg, menueWeg } from './teile.js';

export const ebenen = [];
export const oberste = art => { const l = ebenen.at(-1); return !art || l?.art === art ? l : undefined; };
export const oben = () => ebenen.at(-1)?.el || document.body;

const RADIUS = 38, RAND = 14;
const ziel = (b, h, karte, blatt) => {
  if (klein() && !karte) { const y = (blatt ? Math.round(innerHeight * .4) : 0) - RAND; return { x: -RAND, y, w: innerWidth + 2 * RAND, h: innerHeight - y + RAND, rand: RAND }; }
  const w = Math.min(b, innerWidth - (klein() ? 28 : 48)), hh = Math.min(h, innerHeight - 40);
  return { x: Math.round((innerWidth - w) / 2), y: Math.round((innerHeight - hh) / 2), w, h: hh, rand: 0 };
};
function setz(l) {
  const r = l.r = ziel(l.b, l.h, l.art === 'frage', l.blatt);
  for (const f of [l.fenster[0], l.schatten]) Object.assign(f.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
  Object.assign(l.i.style, { left: r.rand + 'px', top: r.rand + 'px', width: r.w - 2 * r.rand + 'px', height: r.h - 2 * r.rand + 'px' });
}

function sperren() {
  const o = ebenen.at(-1);
  $('#home').inert = !!o && !o.frei; $('#dock').inert = !!o;
  for (const x of $('#home').children) x.inert = !!o?.frei;
  ebenen.forEach(l => l.el.inert = l !== o);
  document.body.classList.toggle('hat-ebene', !!o);
}

function ursprung(l) {
  const e = l.quelle?.(); if (!e?.isConnected) return null;
  const r = e.getBoundingClientRect();
  if (!r.width || r.bottom <= 0 || r.top >= innerHeight) return null;
  return { e, x: r.x, y: r.y, w: r.width, h: r.height, rad: Math.min(parseFloat(getComputedStyle(e).borderTopLeftRadius) || 16, r.width * .24, 34) };
}

/* Zurück-Taste: solange etwas offen ist, liegt ein Eintrag im Verlauf */
let eintrag = false, uebergehen = 0;
const grundAdresse = () => location.pathname + location.search;
function verlauf() {
  if (uebergehen) return; // der Schritt zurück läuft noch, danach geht es im popstate weiter
  const l = ebenen.at(-1), a = grundAdresse() + (l?.adresse || '');
  if (l && !eintrag) { eintrag = true; history.pushState({ ebene: 1 }, '', a); }
  else if (l) history.replaceState({ ebene: 1 }, '', a);
  else if (eintrag) setTimeout(() => { if (uebergehen) return; if (ebenen.length || !eintrag) return verlauf(); eintrag = false; if (history.state?.ebene) { uebergehen = 1; history.back(); } });
}
addEventListener('popstate', () => {
  if (uebergehen) { uebergehen = 0; verlauf(); return; }
  eintrag = false;
  if (ebenen.length) schliesse();
});

export function oeffne({ quelle, b = 640, h = 480, html = '', label = '', klar, decke, nach, vorZu, art = '', adresse = '' }) {
  tipWeg(); menueWeg();
  const vorher = document.activeElement, el = document.createElement('div');
  el.className = 'ebene ' + art;
  el.innerHTML = `<div class="schleier"></div><div class="schatten${klar ? ' klar' : ''}"></div><div class="fen"><div class="fen"><div class="fen"><div class="fen schale${klar ? ' klar' : ''}" role="dialog" aria-modal="true" aria-label="${esc(label)}"><div class="innen">${html}</div></div></div></div></div>`;
  const l = { el, art, b, h, quelle, vorher, decke, vorZu, adresse, fenster: $$('.fen', el), schatten: $('.schatten', el), s: $('.schale', el), i: $('.innen', el) };
  l.groesse = (nb, nh) => { l.b = nb; l.h = nh; setz(l); };
  l.alsBlatt = an => {
    if (!!l.blatt === an) return; const y = l.r.y; l.blatt = an; setz(l); const d = y - l.r.y;
    if (d && !ruhig() && l.el.isConnected && l.fertig) for (const f of [l.fenster[0], l.schatten]) f.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.2,.8,.2,1)' });
  };
  setz(l);
  const u = ursprung(l);
  document.body.append(el); ebenen.push(l); sperren(); verlauf();
  nach?.(l.i, l);
  ($('[data-fokus]', l.i) || $('.zu', l.i))?.focus({ preventScroll: true });
  bewege(l, u, true); l.fertig = true;
  return l;
}

export function lege(l) {
  tipWeg(); menueWeg(); l.vorher = document.activeElement;
  document.body.append(l.el); ebenen.push(l); sperren(); verlauf();
  return l;
}

/* Bewegung */
function bezier(x1, y1, x2, y2) {
  const k = (a, b, t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  return x => { let u = 0, o = 1, t = x; for (let i = 0; i < 22; i++) { t = (u + o) / 2; if (k(x1, x2, t) < x) u = t; else o = t; } return k(y1, y2, t); };
}
const AUF = bezier(.34, .76, .06, 1), ZU = bezier(.7, 0, .75, .1);
const mix = (a, b, t) => a + (b - a) * t, stufe = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const matrix = (s, x, y) => `matrix(${s.toFixed(5)},0,0,${s.toFixed(5)},${x.toFixed(2)},${y.toFixed(2)})`;

function bewege(l, u, rein) {
  const { el, i, r } = l, dauer = ruhig() ? 1 : rein ? 520 : 360, kurve = rein ? AUF : ZU;
  const opt = d => ({ duration: d, easing: 'linear', fill: rein ? 'backwards' : 'both' });
  const reihe = f => { const n = Math.max(2, Math.round(dauer / 11)); return Array.from({ length: n + 1 }, (_, k) => { const z = k / n; return f(rein ? kurve(z) : 1 - kurve(1 - (1 - z)) , rein ? z : 1 - z); }); };
  const s = $('.schleier', el);
  s.animate(rein ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { ...opt(dauer * .85), easing: 'ease' });
  if (!u || ruhig()) {
    const f = [{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }]; if (!rein) f.reverse();
    l.schatten.animate(f, { ...opt(ruhig() ? 1 : dauer * .6), easing: 'cubic-bezier(.2,.8,.2,1)' });
    return l.fenster[0].animate(f, { ...opt(ruhig() ? 1 : dauer * .6), easing: 'cubic-bezier(.2,.8,.2,1)' }).finished;
  }
  u.e.classList.add('verborgen'); l.versteckt = u.e;
  // Rechteck der Karte zum Fortschritt p, dazu die Lage jedes der vier Fenster (eigene Ecke bleibt an der Karte)
  const karte = p => ({ x: mix(u.x, r.x, p), y: mix(u.y, r.y, p), w: mix(u.w, r.w, p), h: mix(u.h, r.h, p) });
  const s0 = Math.max(u.rad / RADIUS, u.w / r.w, u.h / r.h);
  const lage = (n, p) => { const k = karte(p), m = mix(s0, 1, p); return { s: m, x: n % 2 ? k.x + k.w - r.w * m : k.x, y: n > 1 ? k.y + k.h - r.h * m : k.y }; };
  const inEltern = (kind, eltern) => matrix(kind.s / eltern.s, (kind.x - eltern.x) / eltern.s, (kind.y - eltern.y) / eltern.s);
  l.fenster.forEach((f, n) => f.animate(reihe(p => { const w = lage(n, p); return { transform: n ? inEltern(w, lage(n - 1, p)) : matrix(w.s, w.x - r.x, w.y - r.y) }; }), opt(dauer)));
  // Inhalt: gleichmäßig mitwachsen, linke obere Ecke bleibt an der Karte
  const lauf = i.animate(reihe((p, z) => {
    const m = mix(u.w / r.w, 1, p), k = karte(p), w = lage(3, p);
    const t = inEltern({ s: m, x: k.x + r.rand * m, y: k.y + r.rand * m }, w), g = new DOMMatrix(t);
    return { transform: matrix(g.a, g.e - r.rand, g.f - r.rand), opacity: stufe(z, .1, .55) };
  }), opt(dauer));
  l.schatten.animate(rein ? [{ opacity: 0 }, { opacity: 0, offset: .45 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: .35 }, { opacity: 0 }], opt(dauer));
  if (l.decke) {
    const c = document.createElement('div'); c.className = 'decke'; c.style.setProperty('--ic', u.w + 'px'); c.innerHTML = l.decke(); l.s.append(c);
    c.animate(reihe((p, z) => { const k = karte(p), m = Math.max(k.w, k.h) / u.w; return { transform: inEltern({ s: m, x: k.x, y: k.y }, lage(3, p)), opacity: 1 - stufe(z, .12, .5) }; }), opt(dauer)).finished.then(() => c.remove(), () => {});
  }
  return lauf.finished;
}

export async function schliesse(sofort) {
  const l = ebenen.pop(); if (!l) return;
  l.vorZu?.(); sperren(); verlauf(); tipWeg(); menueWeg();
  l.versteckt?.classList.remove('verborgen');
  l.el.style.pointerEvents = 'none'; l.el.inert = true;
  const u = sofort ? null : ursprung(l);
  const p = l.raus ? l.raus(sofort) : sofort ? null : bewege(l, u, false);
  const f = u?.e.closest('button') || (l.vorher?.isConnected && l.vorher !== document.body ? l.vorher : null);
  f?.focus?.({ preventScroll: true }); if (f && !f.matches(':focus-visible')) f.blur();
  if (p && !sofort) await p.catch(() => {});
  l.versteckt?.classList.remove('verborgen'); l.el.remove();
}
export const schliesseAlle = () => { while (ebenen.length) schliesse(true); };

addEventListener('resize', () => ebenen.forEach(l => l.fenster && setz(l)));

/* Kleine Rückfragen */
function kleineFrage({ titel, text = '', mitte = '', knopf, rot, h = 220 }, wert) {
  return new Promise(fertig => {
    let antwort = null;
    const l = oeffne({
      art: 'frage', b: 420, h, label: titel, vorZu: () => fertig(antwort),
      html: `<form class="fr" novalidate><h2>${esc(titel)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${mitte}<div class="fr-k"><button type="button" class="kn" data-zu>Abbrechen</button><button class="kn ${rot ? 'warn' : 'fest'}" ${mitte ? '' : 'data-fokus'}>${esc(knopf)}</button></div></form>`,
      nach: i => { $('form', i).onsubmit = e => { e.preventDefault(); const w = wert(i); if (w == null) return; antwort = w; schliesse(); }; }
    });
    // Höhe an den Text anpassen
    const f = $('.fr', l.i); f.style.height = 'auto'; const hoehe = f.offsetHeight; f.style.height = ''; if (Math.abs(hoehe - h) > 4) l.groesse(420, hoehe);
  });
}
export const frage = o => kleineFrage({ knopf: 'Ja', ...o }, () => true).then(Boolean);
export const eingabe = ({ wert = '', label, laenge = 60, ...o }) => kleineFrage({ knopf: 'Fertig', ...o, mitte: `<input class="feldein" data-fokus name="w" value="${esc(wert)}" maxlength="${laenge}" autocomplete="off" aria-label="${esc(label || o.titel)}">` }, i => $('input', i).value.trim() || null);
