// Papierkorb: zurückholen, endgültig löschen, leeren.
import { $, esc, icon, kurz, her, mb, zeit, jetzt, TAG, melde, mehrzahl } from './teile.js';
import { huelle } from './symbole.js';
import { daten, lade, optimistisch, benachrichtige } from './zustand.js';
import { hole, sende, loesche } from './api.js';
import { oeffne, frage } from './ebenen.js';

export function zeigPapierkorb() {
  oeffne({
    art: 'papierkorb', quelle: () => $('#mehr'), b: 720, h: 620, label: 'Papierkorb',
    html: `<div class="lf"><div class="lf-k"><div><h2>Papierkorb</h2><p id="pk-t">&nbsp;</p></div><button type="button" class="zu" data-zu data-fokus aria-label="Schließen">${icon('zu')}</button></div><div class="lf-m" id="pk-l"></div><div class="lf-f" hidden><span id="pk-s"></span><button type="button" class="kn klein rot" data-leeren>Papierkorb leeren</button></div></div>`,
    nach: (i, l) => {
      let liste = null, tage = daten.info.trashDays || 14;
      const zeichne = () => {
        if (!liste) return;
        $('#pk-t', i).textContent = liste.length ? `Nach ${tage} Tagen wird hier von allein gelöscht.` : 'Hier landet, was du löschst.';
        $('.lf-f', i).hidden = !liste.length; $('#pk-s', i).textContent = mehrzahl(liste.length, 'Projekt', 'Projekte') + (liste.some(a => a.sizeBytes) ? ', ' + mb(liste.reduce((s, a) => s + (a.sizeBytes || 0), 0)) : '');
        $('#pk-l', i).innerHTML = liste.length ? liste.map(a => { const t = zeit(a.deletedAt || a.deleted_at), rest = Math.max(0, Math.ceil((t + tage * TAG - jetzt()) / TAG)); return `<div class="pz" data-id="${esc(a.id)}">${huelle(a)}<div><strong>${esc(kurz(a))}</strong><small>${her(t)} gelöscht, noch ${mehrzahl(rest, 'Tag', 'Tage')}</small></div><button type="button" class="kn klein" data-holen aria-label="${esc(kurz(a))} zurückholen">Zurückholen</button><button type="button" class="zu" data-weg aria-label="${esc(kurz(a))} endgültig löschen" data-tip="Endgültig löschen">${icon('eimer')}</button></div>`; }).join('') : '<div class="leerblatt" style="height:100%">Der Papierkorb ist leer.</div>';
      };
      const holen = () => hole('/api/trash').then(j => { liste = (j.apps || j.trash || j.items || []).map(a => ({ ...a, subdomain: a.originalSubdomain || a.original_subdomain || a.subdomain })); tage = j.trashDays || j.days || tage; if (l.el.isConnected) zeichne(); }, e => { if (l.el.isConnected) $('#pk-t', i).textContent = e.message; });
      holen(); let stand = daten.trashCount; l.zeichne = () => { if (daten.trashCount !== stand) { stand = daten.trashCount; holen(); } };
      i.addEventListener('click', async e => {
        const a = liste?.find(x => x.id === e.target.closest('[data-id]')?.dataset.id);
        if (a && e.target.closest('[data-holen]')) {
          liste = liste.filter(x => x !== a); zeichne();
          optimistisch(() => { daten.trashCount = Math.max(0, daten.trashCount - 1); stand = daten.trashCount; }, () => sende(`/api/trash/${encodeURIComponent(a.id)}/restore`)).then(j => { const n = j?.app?.subdomain; melde(n && n !== a.subdomain ? `${kurz(a)} ist zurück, jetzt unter der Adresse ${n}` : `${kurz(a)} ist zurück`); }, holen);
        } else if (a && e.target.closest('[data-weg]')) {
          if (!await frage({ titel: `${kurz(a)} endgültig löschen?`, text: 'Dateien und gespeicherte Daten sind danach weg. Das lässt sich nicht zurücknehmen.', knopf: 'Löschen', rot: true })) return;
          try { await loesche('/api/trash/' + encodeURIComponent(a.id)); liste = liste.filter(x => x !== a); zeichne(); melde('Endgültig gelöscht'); } catch (x) { melde(x.message); }
          lade().catch(() => {});
        } else if (e.target.closest('[data-leeren]')) {
          if (!await frage({ titel: 'Papierkorb leeren?', text: `${mehrzahl(liste.length, 'Projekt wird', 'Projekte werden')} mit allen Dateien und Daten gelöscht. Das lässt sich nicht zurücknehmen.`, knopf: 'Leeren', rot: true })) return;
          try { await loesche('/api/trash'); liste = []; zeichne(); daten.trashCount = 0; benachrichtige('lokal'); melde('Papierkorb geleert'); } catch (x) { melde(x.message); holen(); }
          lade().catch(() => {});
        }
      });
    }
  });
}
