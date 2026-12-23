// Aufräumen: Vorschläge des Servers mit Bild und Grund. Vorausgewählt ist nur, was ziemlich sicher weg kann.
import { $, $$, esc, icon, kurz, her, mb, kopiere, mehrzahl, statusText } from './teile.js';
import { vorschau } from './symbole.js';
import { app, daten, wegwerfen } from './zustand.js';
import { hole } from './api.js';
import { oeffne, schliesse } from './ebenen.js';
import { zeigPapierkorb } from './papierkorb.js';

export const SATZ = 'Räum bitte meine Projekte auf SnapHost auf: Sieh sie dir an, sortier sie in passende Ordner und zeig mir, was unnötig ist. Leg es nach meinem Ja in den Papierkorb.';
const GRUPPEN = [['hoch', 'Kann weg', 'ziemlich sicher unnötig'], ['mittel', 'Vielleicht', 'schau kurz drüber'], ['niedrig', 'Eher behalten', 'nur ein Hinweis']];
// Falls der Server Kurzwörter statt Sätzen schickt
const GRUND = { abgelaufen: 'Ist abgelaufen', 'build-fehler': 'Startet nicht, beim Bauen gab es einen Fehler', fehler: 'Startet nicht, beim Bauen gab es einen Fehler', 'nie besucht': 'Wurde noch nie besucht', 'lange nicht besucht': 'Wurde lange nicht besucht', test: 'Der Name klingt nach einem Test', kopie: 'Der Name klingt nach einer Kopie', doppelt: 'Hat die gleiche Startseite wie eine andere App' };
const grund = r => GRUND[String(r).toLowerCase()] || String(r);

let zuletzt = null; // letzte Antwort, damit das Fenster beim zweiten Mal sofort steht
export function zeigAufraeumen() {
  const gewaehlt = new Set(), bekannt = new Set();
  oeffne({
    art: 'aufraeumen', quelle: () => $('#aufraeumen'), b: 980, h: 700, label: 'Aufräumen',
    html: `<div class="lf"><div class="lf-k"><div><h2>Aufräumen</h2><p id="ar-t">Ich schaue nach …</p></div><button type="button" class="zu" data-zu data-fokus aria-label="Schließen">${icon('zu')}</button></div><div class="lf-m" id="ar-l"></div><div class="lf-f"><span id="ar-s"></span><button type="button" class="kn klein" data-korb>${icon('eimer')}<span></span></button><button type="button" class="kn gelb" data-weg disabled></button></div></div>`,
    nach: (i, l) => {
      const liste = $('#ar-l', i);
      const kand = () => (zuletzt || []).map(c => ({ ...c, a: app(c.app?.id || c.app) || app(c.subdomain) })).filter(c => c.a);
      const fuss = () => {
        const k = kand().filter(c => gewaehlt.has(c.a.id)), n = k.length;
        $('#ar-s', i).textContent = n ? `Macht ${mb(k.reduce((s, c) => s + (c.sizeBytes || c.a.sizeBytes || 0), 0))} frei. Im Papierkorb bleibt alles noch ${daten.info.trashDays || 14} Tage.` : '';
        const b = $('[data-weg]', i); b.disabled = !n; b.textContent = n ? `${n} in den Papierkorb` : 'Nichts gewählt';
        $('[data-korb] span', i).textContent = daten.trashCount ? `Papierkorb (${daten.trashCount})` : 'Papierkorb'; 
      };
      const karte = c => `<label class="kand"><input type="checkbox" value="${esc(c.a.id)}" ${gewaehlt.has(c.a.id) ? 'checked' : ''} aria-label="${esc(kurz(c.a))}"><span class="b">${vorschau(c.a)}</span><span class="hk">${icon('haken')}</span><span class="d"><strong>${esc(kurz(c.a))}</strong><span class="w">${esc((c.reasons || []).map(grund).join('. ') || statusText(c.a))}</span><small>${c.sizeBytes || c.a.sizeBytes ? mb(c.sizeBytes || c.a.sizeBytes) + ', ' : ''}${c.lastHitAt || c.a.last_hit_at ? her(c.lastHitAt || c.a.last_hit_at) + ' besucht' : 'nie besucht'}</small></span></label>`;
      l.zeichne = () => {
        if (!zuletzt) return;
        const k = kand(); for (const c of k) if (!bekannt.has(c.a.id)) { bekannt.add(c.a.id); if (c.confidence === 'hoch') gewaehlt.add(c.a.id); }
        for (const id of gewaehlt) if (!k.some(c => c.a.id === id)) gewaehlt.delete(id);
        $('#ar-t', i).textContent = k.length ? `${mehrzahl(k.length, 'Vorschlag', 'Vorschläge')}. Angehakt ist nur, was ziemlich sicher weg kann.` : 'Hier ist alles aufgeräumt.';
        liste.innerHTML = GRUPPEN.map(([art, name, hin]) => { const g = k.filter(c => (c.confidence || 'niedrig') === art); return g.length ? `<div class="gr-k">${name} <small>${g.length}, ${hin}</small><button type="button" data-alle="${art}">${g.every(c => gewaehlt.has(c.a.id)) ? 'Keine' : 'Alle'}</button></div><div class="ka">${g.map(karte).join('')}</div>` : ''; }).join('')
          + `<div class="satz"><div><strong>Oder dein AI-Agent macht das</strong><span>„${esc(SATZ)}“</span></div><button type="button" class="kn klein" data-kopie="${esc(SATZ)}">${icon('kopie')}Kopieren</button></div>`;
        fuss();
      };
      l.zeichne(); fuss();
      hole('/api/cleanup').then(j => { zuletzt = j.candidates || []; if (l.el.isConnected) l.zeichne(); }, e => { if (l.el.isConnected && !zuletzt) $('#ar-t', i).textContent = e.message; });
      liste.addEventListener('change', e => { const x = e.target; if (x.checked) gewaehlt.add(x.value); else gewaehlt.delete(x.value); fuss(); $$('[data-alle]', i).forEach(b => { b.textContent = kand().filter(c => (c.confidence || 'niedrig') === b.dataset.alle).every(c => gewaehlt.has(c.a.id)) ? 'Keine' : 'Alle'; }); });
      i.addEventListener('click', e => {
        const alle = e.target.closest('[data-alle]');
        if (alle) { const g = kand().filter(c => (c.confidence || 'niedrig') === alle.dataset.alle), an = g.every(c => gewaehlt.has(c.a.id)); g.forEach(c => an ? gewaehlt.delete(c.a.id) : gewaehlt.add(c.a.id)); const o = liste.scrollTop, art = alle.dataset.alle; l.zeichne(); liste.scrollTop = o; $(`[data-alle=${art}]`, i)?.focus(); }
        if (e.target.closest('[data-korb]')) { schliesse(true); zeigPapierkorb(); }
        if (e.target.closest('[data-weg]')) { const a = kand().filter(c => gewaehlt.has(c.a.id)).map(c => c.a); if (!a.length) return; schliesse(); wegwerfen(a); }
      });
    }
  });
}
