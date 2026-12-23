// Suche über Name, Adresse, Seitentitel und Ordner. Kleine Tippfehler schaden nicht.
import { $, $$, esc, icon, kurz, host, her, statusText, zeit, lage } from './teile.js';
import { huelle, vorschau } from './symbole.js';
import { daten, alleOrdner, inOrdner, woText } from './zustand.js';
import { oeffne, schliesse, oberste } from './ebenen.js';
import { zeigOrdner } from './ordner.js';

const norm = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const worte = s => norm(s).split(/[^a-z0-9$]+/).filter(Boolean);

// Abstand mit Vertauschen, bricht ab, sobald er über `max` liegt
function abstand(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return 99;
  let v2 = [], v = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const n = [i]; let min = i;
    for (let j = 1; j <= b.length; j++) { let x = Math.min(v[j] + 1, n[j - 1] + 1, v[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) x = Math.min(x, v2[j - 2] + 1); n[j] = x; min = Math.min(min, x); }
    if (min > max) return 99; v2 = v; v = n;
  }
  return v[b.length];
}
// Wie gut passt ein Suchwort zu einem Text? 0 = gar nicht
function guete(q, text, ws) {
  if (text === q) return 12;
  if (text.startsWith(q)) return 9;
  if (ws.includes(q)) return 8;
  if (ws.some(w => w.startsWith(q))) return 7;
  if (text.includes(q)) return 5;
  const max = q.length >= 8 ? 2 : q.length >= 4 ? 1 : 0; if (!max) return 0;
  for (const w of ws) if (w.length >= 3 && (abstand(q, w, max) <= max || (w.length > q.length && abstand(q, w.slice(0, q.length), max) <= max))) return 2.5;
  return 0;
}
const kartei = new WeakMap();
function karte(a) {
  const k = kartei.get(a), roh = [a.title, a.subdomain, a.pageTitle, woText(a)].join('\u0001'); if (k?.roh === roh) return k;
  const f = (s, g) => ({ t: norm(s), w: worte(s), g }), n = { roh, felder: [f(kurz(a), 1), f(a.subdomain, 1), f(a.title, .9), f(woText(a), .5), f(a.pageTitle, .45)] };
  kartei.set(a, n); return n;
}
export function finde(q) {
  const w = norm(q).trim().split(/\s+/).filter(Boolean), nachBesuch = (a, b) => zeit(b.last_hit_at || b.created_at) - zeit(a.last_hit_at || a.created_at);
  if (!w.length) return daten.apps.filter(a => a.status !== 'expired').sort(nachBesuch).slice(0, 14).map(a => ({ app: a }));
  const l = [];
  for (const o of alleOrdner()) { let p = 0; const t = norm(o.name), ws = worte(o.name); for (const x of w) { const g = guete(x, t, ws); if (!g) { p = 0; break; } p += g; } if (p) l.push({ ordner: o, p: p + 1.5 }); }
  const zs = w.join('-');
  for (const a of daten.apps) {
    const k = karte(a); let p = 0;
    for (const x of w) { let b = 0; for (const f of k.felder) if (f.g * 12 > b) b = Math.max(b, guete(x, f.t, f.w) * f.g); if (!b) { p = 0; break; } p += b; }
    if (!p && w.length > 1) p = guete(zs, k.felder[1].t, k.felder[1].w);
    if (p) l.push({ app: a, p: p - (a.status === 'expired' ? 3 : 0) });
  }
  const genau = l.some(x => x.p >= 5);
  return l.filter(x => !genau || x.p > 2.6 * Math.min(1, w.length)).sort((x, y) => y.p - x.p || (x.ordner ? -1 : y.ordner ? 1 : nachBesuch(x.app, y.app))).slice(0, 60);
}
function markiert(s, q) {
  let r = '', rest = s; const w = q.trim().toLowerCase().split(/\s+/).filter(Boolean); if (!w.length) return esc(s);
  while (rest) { let i = -1, n = 0; const kl = rest.toLowerCase(); for (const x of w) { const j = kl.indexOf(x); if (j >= 0 && (i < 0 || j < i)) { i = j; n = x.length; } } if (i < 0) break; r += esc(rest.slice(0, i)) + '<mark>' + esc(rest.slice(i, i + n)) + '</mark>'; rest = rest.slice(i + n); }
  return r + esc(rest);
}

export function zeigSuche(start = '') {
  if (oberste('suche')) return;
  let l = [], n = 0;
  oeffne({
    art: 'suche', quelle: () => $('#suchfeld'), b: 960, h: 604, label: 'Suche',
    html: `<div class="su"><div class="su-ein">${icon('suche')}<input data-fokus id="q" type="text" role="combobox" aria-expanded="true" aria-controls="tr" aria-label="Suchen" placeholder="Name, Adresse oder Ordner" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"><button type="button" class="zu" data-zu aria-label="Schließen">${icon('zu')}</button></div><div class="su-u"><div class="su-l" id="tr" role="listbox" aria-label="Treffer"></div><div class="su-v"></div></div></div>`,
    nach: (i, ebene) => {
      const q = $('#q', i), li = $('#tr', i), v = $('.su-v', i); let vz = null;
      const mark = () => {
        $$('.tr', li).forEach((x, k) => x.setAttribute('aria-selected', k === n)); $$('.tr', li)[n]?.scrollIntoView({ block: 'nearest' });
        const t = l[n]; if (t) q.setAttribute('aria-activedescendant', 't' + n); else q.removeAttribute('aria-activedescendant');
        const k = t && (t.app?.id || t.ordner.id); if (k === vz && k) return; vz = k;
        if (t?.app) { const a = t.app; v.innerHTML = `<div class="su-b">${vorschau(a, { gross: true })}</div><h3>${esc(kurz(a))}</h3><p>${esc(a.pageTitle && a.pageTitle !== kurz(a) ? a.pageTitle : host(a))}</p><p>${esc(statusText(a))}</p><p>${a.last_hit_at ? 'Zuletzt besucht ' + her(a.last_hit_at) : ''}</p><div class="stapel"><button type="button" class="kn" data-gehe="${n}">Ansehen <span class="tasten">Enter</span></button>${a.status === 'expired' ? '' : `<a class="kn fest" href="${esc(a.url)}" target="_blank" rel="noopener">Öffnen <span class="tasten">Strg Enter</span></a>`}</div>`; }
        else if (t) { const x = inOrdner(t.ordner.id); v.innerHTML = `<div class="su-b platte">${x.slice(0, 8).map(a => huelle(a)).join('')}</div><h3>${esc(t.ordner.name)}</h3><p>${x.length === 1 ? '1 Projekt' : x.length + ' Projekte'}</p><div class="stapel" style="grid-template-columns:1fr"><button type="button" class="kn fest" data-gehe="${n}">Ordner öffnen <span class="tasten">Enter</span></button></div>`; }
        else v.innerHTML = '';
      };
      const such = () => {
        l = finde(q.value); n = 0; vz = null; const w = q.value;
        li.innerHTML = l.length ? l.map((t, k) => t.app ? `<div class="tr" role="option" id="t${k}" data-gehe="${k}">${huelle(t.app)}<div><strong>${markiert(kurz(t.app), w)}</strong><small>${markiert(t.app.subdomain, w)}${esc(host(t.app).slice(t.app.subdomain.length))}</small></div><small>${esc(lage(t.app) === 'stopped' ? 'Angehalten' : t.app.status === 'error' ? 'Fehler' : woText(t.app) === 'Startseite' ? '' : woText(t.app))}</small></div>`
          : `<div class="tr" role="option" id="t${k}" data-gehe="${k}"><span class="zg">${icon('ordner')}</span><div><strong>${markiert(t.ordner.name, w)}</strong><small>Ordner</small></div><small>${inOrdner(t.ordner.id).length}</small></div>`).join('')
          : `<div class="leerblatt" style="height:100%">Nichts gefunden<button type="button" class="kn klein" data-leeren>Suche leeren</button></div>`;
        li.scrollTop = 0; mark();
      };
      const geh = k => { const t = l[k]; if (!t) return; schliesse(true); if (t.ordner) zeigOrdner(t.ordner.id); else { while (oberste('projekt')) schliesse(true); dispatchEvent(new CustomEvent('snap:projekt', { detail: t.app })); } };
      q.value = start; such(); q.addEventListener('input', such);
      ebene.zeichne = () => { const k = l[n]?.app?.id; such(); const j = l.findIndex(t => t.app && t.app.id === k); if (j > 0) { n = j; mark(); } };
      li.addEventListener('pointermove', e => { const t = e.pointerType === 'mouse' && e.target.closest('.tr'); if (t && +t.dataset.gehe !== n) { n = +t.dataset.gehe; mark(); } });
      i.addEventListener('click', e => { const t = e.target.closest('[data-gehe]'); if (t) geh(+t.dataset.gehe); if (e.target.closest('[data-leeren]')) { q.value = ''; such(); q.focus(); } });
      q.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); n = (n + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % (l.length || 1); mark(); }
        else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); const a = l[n]?.app; if ((e.ctrlKey || e.metaKey) && a) { if (a.status !== 'expired') open(a.url, '_blank', 'noopener'); } else geh(n); }
      });
    }
  });
}
