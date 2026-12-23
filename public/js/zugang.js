// API-Schlüssel anlegen, ansehen, sperren. Dazu die Server-Auskunft (einmal je Besuch geladen).
import { q, esc, zeichen, ruf, kopiere, melde, frage, mit, datum, her } from './werkzeug.js';

let auskunft;
export const info = () => auskunft ||= ruf('/api/info').catch(e => { auskunft = null; throw e; });

export function schluesselBlatt(b) {
  b.innerHTML = `<h3>API-Schlüssel</h3><p class="hin oben0">Damit laden Programme und KIs Projekte hoch, ohne dein Passwort zu kennen.</p>
    <form class="k-neu"><label class="weg" for="k-name">Wofür ist der Schlüssel?</label><input class="feldein" id="k-name" maxlength="80" placeholder="Zum Beispiel Laptop" autocomplete="off"><button class="kn fest">Erzeugen</button></form>
    <div id="k-frisch" role="status"></div><div id="k-liste"><p class="hin">Wird geladen</p></div>`;
  const liste = q('#k-liste', b);
  const lade = async () => {
    try {
      const { keys } = await ruf('/api/keys');
      liste.innerHTML = keys?.length ? keys.map(k => `<div class="zeile"><div><strong>${esc(k.name)}</strong><small><code>${esc(k.prefix || 'sh_live_')}…</code> Erstellt ${esc(datum(k.created_at, 1))}. ${k.last_used_at ? 'Benutzt ' + esc(her(k.last_used_at)) : 'Noch nie benutzt'}.</small></div>
        <button class="kn klein rot" data-sperr="${esc(k.id)}" data-name="${esc(k.name)}" aria-label="${esc(k.name)} sperren">Sperren</button></div>`).join('') : '<p class="hin">Noch keine Schlüssel.</p>';
    } catch (e) { liste.innerHTML = `<p class="hin">${esc(e.message)}</p>`; }
  };
  lade();
  q('form', b).addEventListener('submit', e => {
    e.preventDefault(); const f = q('#k-name', b), name = f.value.trim(); if (!name) return f.focus();
    mit(q('button', e.target), '', async () => {
      const { key } = await ruf('/api/keys', 'POST', { name }); f.value = '';
      q('#k-frisch', b).innerHTML = `<div class="frisch"><b>Kopier den Schlüssel jetzt.</b><p>Er wird nie wieder angezeigt.</p><div><code>${esc(key.rawToken)}</code><button class="kn klein fest" data-k>${zeichen('kopie')} Kopieren</button></div></div>`;
      q('[data-k]', b).onclick = () => kopiere(key.rawToken, 'Schlüssel kopiert'); q('[data-k]', b).focus();
      lade();
    });
  });
  liste.addEventListener('click', async e => {
    const s = e.target.closest('[data-sperr]'); if (!s) return;
    if (!await frage({ titel: 'Schlüssel sperren?', text: `Alles, was „${s.dataset.name}“ benutzt, kommt dann nicht mehr an SnapHost heran.`, knopf: 'Sperren', rot: true })) return;
    mit(s, '', async () => { await ruf('/api/keys/' + encodeURIComponent(s.dataset.sperr), 'DELETE'); melde('Schlüssel gesperrt'); lade(); });
  });
}
