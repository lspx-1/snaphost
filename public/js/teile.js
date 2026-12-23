// Gemeinsame kleine Teile: DOM-Kürzel, Zeichen, Texte, Meldung, Hinweis, Menü.
//
// Absprachen zwischen den Modulen
// - Alle App-Objekte sind die Originale aus /api/home (Felder vom Server: id, subdomain, title, type, status,
//   version, created_at, last_hit_at, expires_at, password, url, folderId, position, dock, icon, preview …).
// - Aktuelle Daten und Änderungen: zustand.js. Nach einem eigenen Aufruf an den Server `lade()` rufen.
// - Klickbare Symbole tragen data-app="<id>"; Kopieren: data-kopie="<Text>"; Hinweis: data-tip="…";
//   Schließen: data-zu. Diese vier wirken überall von allein (start.js hört am Dokument).
// - zeigAnmelden() gibt ein Promise zurück, das nach erfolgreicher Anmeldung erfüllt ist.
// - Eine Hochlade-Ebene (art:'upload') kann `l.nimm = datei => …` setzen, dann landen abgelegte Dateien dort.
//   Eine Projekt-Ebene (art:'projekt') setzt `l.app = app.id`, dann wird eine abgelegte Datei zur neuen Version.
// - Eine Ebene mit `l.zeichne = () => …` wird bei neuen Daten aufgerufen.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const TAG = 864e5;
export const ruhig = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
export const klein = () => innerWidth <= 700;

/* Zeichen der Oberfläche (24er-Feld, Linien) */
const I = {
  suche: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  hoch: '<path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/>',
  kopie: '<rect x="8.500" y="8.500" width="12" height="12" rx="3.500"/><path d="M15.500 8.500V7A3.500 3.500 0 0 0 12 3.500H7A3.500 3.500 0 0 0 3.500 7v5A3.500 3.500 0 0 0 7 15.500h1.500"/>',
  auf: '<path d="M7 17L17 7M8.500 7H17v8.500"/>',
  zu: '<path d="M6 6l12 12M18 6L6 18"/>',
  mond: '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z"/>',
  sonne: '<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400"/>',
  haken: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
  bild: '<rect x="3.500" y="4.500" width="17" height="15" rx="4"/><path d="M4 16l4.500-4 4 3.500 3-2.500 5 4"/>',
  stapel: '<path d="M12 3.500l8.500 4.500L12 12.500 3.500 8z"/><path d="M4 12.500l8 4.200 8-4.200M4 16.700l8 4.200 8-4.200"/>',
  text: '<path d="M5 6.500h14M5 12h14M5 17.500h8"/>',
  daten: '<ellipse cx="12" cy="6" rx="7.500" ry="3"/><path d="M4.500 6v12c0 1.700 3.400 3 7.500 3s7.500-1.300 7.500-3V6M4.500 12c0 1.700 3.400 3 7.500 3s7.500-1.300 7.500-3"/>',
  regler: '<path d="M4 7.500h9M18.500 7.500H20M4 16.500h1.500M11 16.500h9"/><circle cx="15.700" cy="7.500" r="2.700"/><circle cx="8.300" cy="16.500" r="2.700"/>',
  datei: '<path d="M13.500 3.500H8A2.500 2.500 0 0 0 5.500 6v12A2.500 2.500 0 0 0 8 20.500h8a2.500 2.500 0 0 0 2.500-2.500V8.500z"/><path d="M13.500 3.500v5h5"/>',
  halt: '<path d="M8.500 5.500v13M15.500 5.500v13"/>',
  weiter: '<path d="M9.500 6l6 6-6 6"/>',
  zurueck: '<path d="M14.500 6l-6 6 6 6"/>',
  runter: '<path d="M12 5v14M5.500 12.500L12 19l6.500-6.500"/>',
  ordner: '<path d="M3.500 8.500V8A2.500 2.500 0 0 1 6 5.500h3.200c.7 0 1.300.3 1.800.8l1.200 1.200H18A2.500 2.500 0 0 1 20.500 10v6.500A2.500 2.500 0 0 1 18 19H6a2.500 2.500 0 0 1-2.500-2.500z"/>',
  ordnerplus: '<path d="M3.500 8.500V8A2.500 2.500 0 0 1 6 5.500h3.200c.7 0 1.300.3 1.800.8l1.200 1.200H18A2.500 2.500 0 0 1 20.500 10v6.500A2.500 2.500 0 0 1 18 19H6a2.500 2.500 0 0 1-2.500-2.500z"/><path d="M12 10.500v5M9.500 13h5"/>',
  eimer: '<path d="M4.500 7h15M9.500 7V5.500A1.500 1.500 0 0 1 11 4h2a1.500 1.500 0 0 1 1.500 1.500V7M6.500 7l.8 11a2.200 2.200 0 0 0 2.200 2h5a2.200 2.200 0 0 0 2.200-2l.8-11M10.300 11v5M13.700 11v5"/>',
  besen: '<path d="M19.500 4.500l-7 7M9.200 10.200l4.600 4.600M9.200 10.200c-2.200.3-4 1.500-5.700 3.300 1 3.300 3.700 6 7 7 1.800-1.700 3-3.500 3.300-5.700M8 16.800l-1.500 1.700M5.500 15.500l1.500-.8"/>',
  mehr: '<path d="M5.500 12h.01M12 12h.01M18.500 12h.01" stroke-width="3.4"/>',
  stift: '<path d="M5 19l1-4L15.500 5.500a2.100 2.100 0 0 1 3 3L9 18z"/>',
  wahl: '<rect x="4" y="4" width="16" height="16" rx="5"/><path d="M8.500 12.300l2.500 2.500 4.700-5"/>',
  dock: '<rect x="3.500" y="4.500" width="17" height="15" rx="4"/><path d="M8 15.500h8"/>',
  haus: '<path d="M4 11l8-6.500L20 11v6.500a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>',
  undo: '<path d="M8.500 5L4 9.500 8.500 14"/><path d="M4.500 9.500H14a5.500 5.500 0 0 1 0 11h-3"/>',
  schluessel: '<circle cx="8" cy="15.500" r="4"/><path d="M11 12.500L19.500 4M16 7.500l2.500 2.500"/>',
  ki: '<path d="M12 4l1.800 5.200L19 11l-5.200 1.800L12 18l-1.800-5.200L5 11l5.200-1.800z"/><path d="M18.500 16.500v4M16.500 18.500h4"/>',
  raus: '<path d="M10 4.500H7A2.500 2.500 0 0 0 4.500 7v10A2.500 2.500 0 0 0 7 19.500h3M10.500 12H20M16 7.800l4.200 4.200-4.200 4.200"/>',
  uhr: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
  achtung: '<path d="M12 6v7.500M12 17.500h.01"/>',
  schloss: '<rect x="5" y="10.500" width="14" height="9.500" rx="3"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>',
  neu: '<path d="M19.500 12a7.500 7.500 0 1 1-2.300-5.400M19.500 4v4h-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  frage: '<path d="M9 9.200A3 3 0 0 1 12 6.500c1.700 0 3 1.100 3 2.700 0 2.200-3 2.300-3 4.600M12 17.500h.01"/>'
};
export const icon = name => `<svg class="s" viewBox="0 0 24 24" aria-hidden="true">${I[name] || ''}</svg>`;

/* App-Texte. Zeiten dürfen ISO-Text, Zahl oder leer sein. */
let versatz = 0;
export const setzUhr = now => { const t = zeit(now); if (t) versatz = t - Date.now(); };
export const jetzt = () => Date.now() + versatz;
export const zeit = t => !t ? 0 : typeof t === 'number' ? t : Date.parse(t) || 0;

export const kurz = a => (a.title || a.subdomain || '').replace(/\.(zip|html?)$/i, '').replace(/\s*\((?!Test\))[^)]*\)\s*$/, '').trim() || a.subdomain || 'Ohne Namen';
export const host = a => (a.url || a.subdomain || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
export const abgelaufen = a => a.status === 'expired';
/** Wirklicher Zustand: ein Container kann stehen, obwohl die App laufen soll. */
export const lage = a => a.status === 'running' && ['stopped', 'exited', 'dead'].includes(a.liveStatus) ? 'stopped' : a.status;
export const online = a => lage(a) === 'running';
// Sollte laufen, tut es aber nicht (der Server sieht regelmäßig nach): { kind, reason, since } oder nichts
export const kaputt = a => a.status === 'running' && a.problem || null;
export const artText = a => a.type === 'docker' ? 'Server-App' : 'Webseite';

const jahr = t => new Date(t).getFullYear();
export const datum = (t, mitJahr) => { t = zeit(t); return !t ? '' : new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', ...(mitJahr || jahr(t) !== jahr(jetzt()) ? { year: 'numeric' } : {}) }); };
const tagNr = t => { const d = new Date(t); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / TAG); };
export function her(t) {
  t = zeit(t); if (!t) return 'noch nie';
  const m = Math.round((jetzt() - t) / 6e4), d = tagNr(jetzt()) - tagNr(t);
  return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} Min.` : m < 360 ? `vor ${Math.round(m / 60)} Std.` : d === 0 ? 'heute' : d === 1 ? 'gestern' : d < 14 ? `vor ${d} Tagen` : 'am ' + datum(t);
}
export function frist(a) {
  const e = zeit(a.expires_at); if (!e) return 'dauerhaft';
  const h = (e - jetzt()) / 36e5;
  return h < 0 ? 'abgelaufen' : h < 1 ? 'noch wenige Minuten' : h < 48 ? `noch ${Math.floor(h)} Std.` : `noch ${Math.floor(h / 24)} Tage`;
}
export const statusText = a => abgelaufen(a) ? 'Abgelaufen' + (a.expires_at ? ' am ' + datum(a.expires_at) : '')
  : kaputt(a) ? (a.problem.kind === 'crashed' ? 'Abgestürzt' : 'Antwortet nicht') : lage(a) === 'stopped' ? 'Angehalten' : a.status === 'error' ? 'Fehler beim Bauen' : a.status === 'building' ? 'Wird gebaut'
  : a.expires_at ? 'Online, ' + frist(a) : 'Online, dauerhaft';
export const mb = n => n < 1e6 ? Math.max(1, Math.round((n || 0) / 1e3)) + ' KB' : (n / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB';
export const mehrzahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;

/* Meldung unten, wahlweise mit Knopf (z. B. „Rückgängig“) */
let mt;
export function melde(text, knopf, fn) {
  const m = $('#meldung');
  m.innerHTML = `<span>${esc(text)}</span>${knopf ? `<button type="button">${esc(knopf)}</button>` : ''}`;
  m.removeAttribute('data-zu');
  // Neben dem Dock, wenn dort Platz ist: so verdeckt die Meldung keine Apps
  const d = $('#dock')?.getBoundingClientRect(), frei = d ? innerWidth - d.right - 44 : 0;
  m.classList.toggle('neben', frei >= 280); m.style.setProperty('--frei', frei + 'px');
  if (knopf) $('button', m).onclick = () => { m.dataset.zu = ''; fn(); };
  clearTimeout(mt);
  mt = setTimeout(function weg() { if (m.matches(':hover,:focus-within')) mt = setTimeout(weg, 1500); else m.dataset.zu = ''; }, knopf ? 7000 : 2600);
}

export async function kopiere(text, meldung = 'Kopiert') {
  try { await navigator.clipboard.writeText(text); } catch {
    const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0';
    ($$('.ebene').at(-1) || document.body).append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  melde(meldung);
}

/* Hinweis beim Überfahren: data-tip="…" */
let tt;
export function tipWeg() { clearTimeout(tt); $('#tip')?.classList.remove('an'); }
function tipAn(e) {
  const x = e.target.closest?.('[data-tip]'), tip = $('#tip'); if (!x || !tip) return tipWeg();
  clearTimeout(tt);
  tt = setTimeout(() => {
    if (!x.isConnected || document.body.classList.contains('zieht')) return;
    const r = x.getBoundingClientRect(); tip.textContent = x.dataset.tip;
    const h = tip.offsetWidth / 2 + 8, unter = r.y < 40;
    tip.style.left = Math.min(innerWidth - h, Math.max(h, r.x + r.width / 2)) + 'px';
    tip.style.top = (unter ? r.bottom + 7 + tip.offsetHeight : r.y - 7) + 'px'; tip.classList.add('an');
  }, e.type === 'focusin' || tip.classList.contains('an') ? 0 : 260);
}
if (matchMedia('(hover:hover)').matches) {
  document.addEventListener('mouseover', tipAn);
  document.addEventListener('focusin', e => e.target.matches(':focus-visible') ? tipAn(e) : tipWeg());
}
document.addEventListener('pointerdown', tipWeg);

/* Menü. punkte: [{text, zeichen, tu, rot, href, an, unter:[…] | () => […]} | null (Trennlinie)] */
let menueVorher = null;
export const menueOffen = () => !!$('.menue');
export function menueWeg(fokus) {
  const m = $('.menue'); if (!m) return; m.remove();
  if (fokus && menueVorher?.isConnected) menueVorher.focus({ preventScroll: true });
}
// Der zweite Klick eines Doppelklicks träfe sonst, was unter dem Menü lag
function ohneZweiten(e) {
  if (!e.detail) return;
  const weg = z => { if (Math.hypot(z.clientX - e.clientX, z.clientY - e.clientY) < 8) { z.preventDefault(); z.stopPropagation(); } };
  addEventListener('click', weg, true); setTimeout(() => removeEventListener('click', weg, true), 400);
}
export function menue(punkte, x, y, { titel = '', zurueck } = {}) {
  if (!menueOffen()) menueVorher = document.activeElement;
  menueWeg(); tipWeg();
  const l = punkte.filter((p, i, a) => p !== undefined && p !== false && !(p === null && (i === 0 || i === a.length - 1)));
  const m = document.createElement('div');
  m.className = 'menue'; m.setAttribute('role', 'menu'); if (titel) m.setAttribute('aria-label', titel);
  m.innerHTML = (zurueck ? `<button type="button" class="m-kopf" role="menuitem" data-zurueck>${icon('zurueck')}<span>${esc(titel)}</span></button>` : titel ? `<div class="m-kopf"><span>${esc(titel)}</span></div>` : '')
    + l.map((p, i) => p === null ? '<hr>' : `<${p.href ? `a href="${esc(p.href)}" target="_blank" rel="noopener"` : 'button type="button"'} role="menuitem" data-n="${i}" class="${p.rot ? 'rot' : ''}">${p.html || (p.zeichen ? icon(p.zeichen) : '')}<span>${esc(p.text)}</span>${p.an ? icon('haken') : p.unter ? icon('weiter') : p.taste ? `<kbd>${esc(p.taste)}</kbd>` : ''}</${p.href ? 'a' : 'button'}>`).join('');
  ($$('.ebene:not([inert])').at(-1) || document.body).append(m); // eine Ebene, die gerade zufällt, nähme das Menü mit
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
  if (!ruhig()) m.animate([{ opacity: 0, transform: 'scale(.94) translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 140, easing: 'cubic-bezier(.2,.9,.3,1)' });
  const alle = $$('[role=menuitem]', m);
  alle[zurueck ? 1 : 0]?.focus({ preventScroll: true });
  m.addEventListener('click', e => {
    e.stopPropagation();
    if (e.target.closest('[data-zurueck]')) { menue(zurueck.punkte, x, y, zurueck.opt); return; }
    const p = l[e.target.closest('[data-n]')?.dataset.n]; if (!p) return;
    if (p.unter) { menue(typeof p.unter === 'function' ? p.unter() : p.unter, x, y, { titel: p.text, zurueck: { punkte, opt: { titel } } }); return; }
    menueWeg(true); p.tu?.(); ohneZweiten(e);
  });
  m.addEventListener('keydown', e => {
    const i = alle.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') alle[(i + (e.key === 'ArrowDown' ? 1 : -1) + alle.length) % alle.length].focus();
    else if (e.key === 'ArrowRight' && l[alle[i]?.dataset.n]?.unter) alle[i].click();
    else if (e.key === 'ArrowLeft' && zurueck) $('[data-zurueck]', m).click();
    else if (e.key === 'Home') alle[0].focus();
    else if (e.key === 'End') alle.at(-1).focus();
    else if (e.key === 'Tab') menueWeg(true);
    else return;
    e.preventDefault(); e.stopPropagation();
  });
  return m;
}
