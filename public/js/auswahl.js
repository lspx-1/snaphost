// Mehrere Apps auswählen und zusammen verschieben oder wegwerfen.
import { $, $$, icon, menue } from './teile.js';
import { app, wegwerfen, abonniere } from './zustand.js';
import { ordnerWahl } from './appmenue.js';

const wahl = new Set();
let an = false, letzte = null;
export const waehltGerade = () => an;
export const gewaehlt = () => [...wahl].map(app).filter(Boolean);

function leiste() {
  let l = $('.leiste');
  if (!an) { l?.remove(); return; }
  if (!l) {
    l = document.createElement('div'); l.className = 'leiste'; l.setAttribute('role', 'toolbar'); l.setAttribute('aria-label', 'Auswahl');
    l.innerHTML = `<b role="status"></b><button type="button" data-l="ordner" aria-haspopup="menu">${icon('ordner')}<span>In Ordner</span></button><button type="button" class="nur" data-l="eimer" aria-label="In den Papierkorb">${icon('eimer')}<span>Papierkorb</span></button><button type="button" data-l="fertig">Fertig</button>`;
    l.addEventListener('click', e => {
      e.stopPropagation();
      const k = e.target.closest('[data-l]'), was = k?.dataset.l, a = gewaehlt(); if (!was) return;
      if (was === 'fertig') return beendeAuswahl();
      if (!a.length) return;
      if (was === 'eimer') { beendeAuswahl(); wegwerfen(a); }
      if (was === 'ordner') { const r = k.getBoundingClientRect(); menue(ordnerWahl(a, beendeAuswahl), r.x, r.y - 12 - Math.min(420, innerHeight * .6), { titel: 'Verschieben nach' }); const m = $('.menue'); if (m) m.style.top = Math.max(8, r.y - m.offsetHeight - 10) + 'px'; }
    });
    document.body.append(l);
    l.animate([{ transform: 'translateY(90px)' }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.9,.25,1.05)' });
  }
  const n = gewaehlt().length;
  $('b', l).textContent = n ? n + ' gewählt' : 'Tippe Apps an';
  $$('[data-l=ordner],[data-l=eimer]', l).forEach(b => { b.disabled = !n; });
}
export function markiere() {
  document.body.classList.toggle('waehlt', an);
  $$('[data-app]').forEach(e => { const x = an && wahl.has(e.dataset.app); if (x || e.classList.contains('gewaehlt')) e.classList.toggle('gewaehlt', x); if (an && e.matches('.app,.mini')) e.setAttribute('aria-pressed', x); else e.removeAttribute('aria-pressed'); });
  leiste();
}
export function starteAuswahl(a) { an = true; if (a) { wahl.add(a.id); letzte = a.id; } markiere(); }
export function beendeAuswahl() { an = false; wahl.clear(); letzte = null; markiere(); }
export function waehleAlle(l) { l.forEach(a => wahl.add(a.id)); markiere(); }
/** Tippen auf eine App im Auswahlmodus; mit Umschalt alles dazwischen. */
export function schalte(id, bereich, el) {
  if (bereich && letzte && letzte !== id) {
    const l = $$('[data-app]', el?.closest('.o-feld,#feld') || document).filter(e => e.matches('.app,.mini')).map(e => e.dataset.app), i = l.indexOf(letzte), j = l.indexOf(id);
    if (i >= 0 && j >= 0) { l.slice(Math.min(i, j), Math.max(i, j) + 1).forEach(x => wahl.add(x)); letzte = id; an = true; return markiere(); }
  }
  an = true; letzte = id; if (!wahl.delete(id)) wahl.add(id); markiere();
}
abonniere(() => { if (an) { for (const id of wahl) if (!app(id)) wahl.delete(id); queueMicrotask(markiere); } });
