// Symbol einer App wählen: automatisch, ein Zeichen aus der Sammlung oder Buchstaben, dazu die Farben.
import { oeffne, schliesse } from './ebenen.js';
import { ordne } from './zustand.js';
import { GLYPHS } from './glyphs.js';
import { huelle, schriftAuf, kuerzel, symbolFarbe } from './symbole.js';
import { q, qa, esc, zeichen, kurz, wahl } from './werkzeug.js';

export const FARBEN = [['#1f62e0', 'Blau'], ['#0f7b5c', 'Grün'], ['#f5b91f', 'Gelb'], ['#e8481f', 'Orange'], ['#c4245c', 'Pink'], ['#7a2de0', 'Lila'], ['#1c2322', 'Schwarz'], ['#ffffff', 'Weiß']];
export const farbKnoepfe = (name, an, l = FARBEN) => l.map(([c, n]) => `<label title="${n}"><input type="radio" name="${name}" value="${c}" aria-label="${n}" ${c === an ? 'checked' : ''}><i style="--c:${c}"></i></label>`).join('');

export function zeigSymbolwahl(a, quelle) {
  const s = a.icon || {};
  let art = s.kind === 'glyph' ? 'glyph' : s.kind === 'text' ? 'text' : 'auto', glyph = s.kind === 'glyph' ? s.glyph : '', text = s.kind === 'text' ? s.text : kuerzel(kurz(a));
  let bg = (s.kind !== 'image' && s.bg) || symbolFarbe(a), z = s.z || '';
  if (!/^#[0-9a-f]{6}$/i.test(bg)) bg = '#1c2322';
  let fg = s.kind !== 'image' && s.fg || '';
  const icon = () => art === 'auto' ? null : art === 'glyph' && glyph ? { kind: 'glyph', glyph, bg, fg: fg || schriftAuf(bg), ...(z ? { z } : {}) } : art === 'text' && text.trim() ? { kind: 'text', text: text.trim(), bg, fg: fg || schriftAuf(bg) } : undefined;
  oeffne({
    art: 'symbolwahl', b: 780, h: 560, label: 'Symbol wählen', quelle,
    html: `<form class="up sy"><div class="up-l"><div id="s-v"></div><div class="n">${esc(kurz(a))}</div></div><div class="up-r"><div class="t"><h2>Symbol</h2><button type="button" class="zu" data-zu aria-label="Schließen">${zeichen('zu')}</button></div>
      ${wahl('s-art', [['auto', 'Automatisch'], ['glyph', 'Zeichen'], ['text', 'Buchstaben']], art, 'Art des Symbols')}
      <div id="s-in"></div><div class="fg" id="s-f"><span class="lb">Farbe</span><div class="farben" role="radiogroup" aria-label="Farbe">${farbKnoepfe('s-bg', bg.toLowerCase())}<label class="frei" title="Eigene Farbe"><input type="color" id="s-frei" value="${esc(bg)}" aria-label="Eigene Farbe"><i></i></label></div></div>
      <div class="ende"><button class="kn gelb">Übernehmen</button></div></div></form>`,
    nach: i => {
      const inn = q('#s-in', i), mal = () => { const n = icon(); q('#s-v', i).innerHTML = huelle({ ...a, icon: n === null ? (s.kind === 'image' ? s : null) : n || s, status: 'running' }); q('.ende .kn', i).disabled = n === undefined; };
      const teil = () => {
        q('#s-f', i).hidden = art === 'auto';
        inn.innerHTML = art === 'auto' ? '<p class="hin">SnapHost nimmt das Symbol der Website. Hat sie keins, wird aus dem Namen eins gebaut.</p>'
          : art === 'text' ? `<div class="fg"><label for="s-t">Bis zu 3 Buchstaben</label><input class="feldein" id="s-t" maxlength="6" value="${esc(text)}" autocomplete="off"></div>`
          : `<div class="zeich" role="radiogroup" aria-label="Zeichen">${Object.keys(GLYPHS).map(n => `<label><input type="radio" name="s-g" value="${n}" aria-label="${n}" ${n === glyph ? 'checked' : ''}><span style="--bg:${bg};--fg:${fg || schriftAuf(bg)};--z2:${z || fg || schriftAuf(bg)}"><svg viewBox="0 0 48 48" aria-hidden="true">${GLYPHS[n]}</svg></span></label>`).join('')}</div>`;
        mal();
      };
      teil(); q('[name=s-g]:checked', i)?.closest('label').scrollIntoView({ block: 'nearest' });
      const farbe = c => { bg = c; fg = z = ''; if (art === 'glyph') qa('.zeich span', i).forEach(x => { x.style.setProperty('--bg', bg); x.style.setProperty('--fg', schriftAuf(bg)); x.style.setProperty('--z2', schriftAuf(bg)); }); mal(); };
      i.addEventListener('input', e => {
        const x = e.target;
        if (x.name === 's-art') { art = x.value; teil(); }
        if (x.name === 's-g') { glyph = x.value; mal(); }
        if (x.name === 's-bg') farbe(x.value);
        if (x.id === 's-frei') { qa('[name=s-bg]', i).forEach(r => { r.checked = false; }); farbe(x.value); }
        if (x.id === 's-t') { const l = [...x.value]; if (l.length > 3) x.value = l.slice(0, 3).join(''); text = x.value; mal(); }
      });
      q('form', i).addEventListener('submit', e => {
        e.preventDefault(); const n = icon(); if (n === undefined) return;
        schliesse(); if (JSON.stringify(n) !== JSON.stringify(a.icon || null)) ordne({ moves: [{ app: a.id, icon: n }] }, 'Symbol geändert');
      });
    },
  });
}
