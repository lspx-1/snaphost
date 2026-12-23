// Offener Ordner: Inhalt, umbenennen, löschen.
import { $, $$, esc, icon, ruhig, menue, kurz } from './teile.js';
import { appKnopf } from './symbole.js';
import { ordner, inOrdner, ORDNER_ABGELAUFEN, ordnerName, ordnerWeg, inOrdnerTun, freierOrdnerName } from './zustand.js';
import { oeffne, schliesse, eingabe } from './ebenen.js';
import { starteAuswahl, waehleAlle } from './auswahl.js';

const masse = n => { const sn = n <= 8 ? 4 : n <= 15 ? 5 : n <= 35 ? 7 : 8, z = Math.max(1, Math.ceil(n / sn)); return { sn, b: sn * 122 + 44, h: 84 + z * 126 + 26 }; };

export function zeigOrdner(id, { benennen = false } = {}) {
  const alt = id === ORDNER_ABGELAUFEN, o = alt ? { id, name: 'Abgelaufen' } : ordner(id); if (!o) return;
  let m = masse(inOrdner(o.id).length), html = null;
  return oeffne({
    art: 'ordner', klar: true, b: m.b, h: m.h, label: 'Ordner ' + o.name,
    quelle: () => $(`[data-ordner="${CSS.escape(id)}"] .platte`) || $(`[data-ordner="${CSS.escape(ordner(id)?.id || '')}"] .platte`),
    html: `<div class="o"><div class="o-kopf"><h2></h2>${alt ? '' : `<button type="button" class="zu" data-o-mehr aria-label="Ordner bearbeiten" aria-haspopup="menu">${icon('mehr')}</button>`}<button type="button" class="zu" data-zu aria-label="Schließen">${icon('zu')}</button></div><div class="o-feld"></div></div>`,
    nach: (i, l) => {
      l.ordner = id;
      const kopf = $('h2', i), feld = $('.o-feld', i);
      const name = () => { if ($('input', kopf)) return; const n = (alt ? o : ordner(l.ordner))?.name || ''; kopf.innerHTML = alt ? `<span class="o-name">${n}</span>` : `<button type="button" class="o-name" data-o-name data-tip="Umbenennen">${esc(n)}</button>`; };
      const bearbeite = () => {
        const x = ordner(l.ordner); kopf.innerHTML = `<input class="o-name" value="${esc(x.name)}" maxlength="40" aria-label="Name des Ordners" autocomplete="off" spellcheck="false">`;
        const f = $('input', kopf); f.focus(); f.select(); let fertig = false;
        const ende = sichern => { if (fertig) return; fertig = true; const n = f.value.trim(), war = document.activeElement === f; f.remove(); if (sichern && n && n !== x.name) ordnerName(x, n); name(); if (war) $('button', kopf)?.focus({ preventScroll: true }); };
        f.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ende(true); } else if (e.key === 'Escape') { e.stopPropagation(); ende(false); } });
        f.addEventListener('blur', () => ende(true));
      };
      l.zeichne = () => {
        const x = alt ? o : ordner(l.ordner); if (!x) { if (l === undefined || l.el.isConnected) queueMicrotask(() => { if (l.el.isConnected) schliesse(); }); return; }
        l.ordner = x.id; const liste = inOrdner(x.id), neu = liste.map(a => appKnopf(a)).join('');
        name();
        if (neu === html) return;
        const vorher = html != null && !ruhig() ? new Map($$('[data-app]', feld).map(e => [e.dataset.app, e.getBoundingClientRect()])) : null;
        const f = document.activeElement?.dataset?.app;
        html = neu; feld.innerHTML = neu || `<p class="o-leer">${alt ? 'Hier ist nichts abgelaufen.' : 'Noch leer. Zieh Apps auf diesen Ordner.'}</p>`;
        const n = masse(liste.length); feld.style.setProperty('--sn', n.sn);
        if (n.b !== m.b || n.h !== m.h) { m = n; l.groesse(n.b, n.h); }
        if (f) $(`[data-app="${CSS.escape(f)}"]`, feld)?.focus({ preventScroll: true });
        if (vorher) for (const e of $$('[data-app]', feld)) { const a = vorher.get(e.dataset.app), r = e.getBoundingClientRect(); if (e.matches('.gezogen')) continue; if (!a) e.animate([{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'none' }], 300); else if (Math.abs(a.x - r.x) + Math.abs(a.y - r.y) > 1) e.animate([{ transform: `translate(${a.x - r.x}px,${a.y - r.y}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.2,.9,.25,1.06)' }); }
      };
      l.zeichne();
      i.addEventListener('click', e => {
        if (e.target.closest('[data-o-name]')) bearbeite();
        const k = e.target.closest('[data-o-mehr]');
        if (k) { e.stopPropagation(); const r = k.getBoundingClientRect(); menue(ordnerPunkte(ordner(l.ordner), { umbenennen: bearbeite, drin: true }), r.right - 236, r.bottom + 6); }
      });
      if (benennen && !alt) setTimeout(() => l.el.isConnected && bearbeite(), ruhig() ? 0 : 420);
    }
  });
}

export function ordnerPunkte(o, { umbenennen, drin } = {}) {
  const l = inOrdner(o.id);
  return [
    !drin && { text: 'Öffnen', zeichen: 'ordner', tu: () => zeigOrdner(o.id) },
    { text: 'Umbenennen', zeichen: 'stift', tu: umbenennen || (async () => { const n = await eingabe({ titel: 'Ordner umbenennen', wert: o.name, laenge: 40 }); if (n && n !== o.name) ordnerName(o, n); }) },
    l.length > 0 && { text: 'Alle auswählen', zeichen: 'wahl', tu: () => { starteAuswahl(); waehleAlle(l); if (!drin) zeigOrdner(o.id); } },
    null,
    { text: 'Ordner löschen', zeichen: 'eimer', rot: true, tu: () => { if (drin) schliesse(true); ordnerWeg(o); } }
  ];
}

export async function neuerOrdnerMit(apps, vorschlag = '') {
  const n = await eingabe({ titel: 'Neuer Ordner', wert: vorschlag || freierOrdnerName(), label: 'Name des Ordners', knopf: 'Anlegen', laenge: 40 });
  if (n) { inOrdnerTun(apps, n, `${apps.length === 1 ? kurz(apps[0]) + ' liegt' : apps.length + ' Apps liegen'} jetzt in „${n}“`); return n; }
}
