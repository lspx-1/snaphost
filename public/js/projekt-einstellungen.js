// Einstellungen eines Projekts. Einfache Felder speichern sofort, Adresse und Server-Werte erst auf Knopfdruck.
import { alleOrdner, ordne, inOrdnerTun, aufStartseite, ordner } from './zustand.js';
import { artText, abgelaufen, online } from './teile.js';
import { huelle } from './symbole.js';
import { q, qa, esc, zeichen, ruf, kurz, zeitpunkt, melde, mit, wahl, schalter, eingabe, LAUFZEITEN, slugFehler, istFrei } from './werkzeug.js';
import { zeigSymbolwahl } from './symbolwahl.js';

const envLesen = t => {
  let j; try { j = typeof t === 'string' ? JSON.parse(t || '{}') : t; } catch { return []; }
  return Array.isArray(j) ? j.map(x => String(x)).map(x => [x.split('=')[0], x.slice(x.indexOf('=') + 1)]) : Object.entries(j || {}).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]);
};
export const ordnerWahl = (an, extra = '') => `${extra}<option value="">Startseite</option>${alleOrdner().map(o => `<option value="${esc(o.id)}" ${o.id === an ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}<option value="__neu">Neuer Ordner …</option>`;

export function einstellungenBlatt(b, { hole, neu, tu }) {
  const a = hole(), docker = a.type === 'docker', suffix = a.url.replace(/^https?:\/\/[^.]+/, '');
  b.innerHTML = `<h3>Einstellungen</h3><div class="rollt" tabindex="-1">
    <div class="ein"><label for="e-name">Name</label><input class="feldein" id="e-name" value="${esc(a.title || a.subdomain)}" maxlength="120" autocomplete="off"></div>
    <div class="ein"><label for="e-adr">Adresse</label><div><form class="adr-z" id="e-adr-f"><div class="adrf"><input class="feldein" id="e-adr" value="${esc(a.subdomain)}" maxlength="48" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="e-pr"><span>${esc(suffix)}</span></div><button class="kn klein fest" hidden>Ändern</button></form><div class="pruef" id="e-pr" aria-live="polite" hidden></div></div></div>
    <div class="ein"><span class="lb">Symbol</span><div class="e-sym">${huelle(a)}<button class="kn klein" id="e-sym">Ändern</button></div></div>
    <div class="ein"><label for="e-ord">Ordner</label>${abgelaufen(a) ? '<p class="hin">Abgelaufen</p>' : `<select class="feldein" id="e-ord">${ordnerWahl(a.folderId)}</select>`}</div>
    <div class="ein"><span class="lb">Laufzeit</span><div>${wahl('e-lz', LAUFZEITEN, a.expires_at ? '' : 'permanent', 'Laufzeit').replace('class="wahl"', 'class="wahl sechs"')}<p class="hin" id="e-bis"></p></div></div>
    <div class="ein"><label for="e-pw">Passwort</label><div class="e-pw"><input class="feldein" id="e-pw" value="${esc(a.password || '')}" placeholder="Kein Passwort, offen für alle" autocomplete="off" autocapitalize="none" spellcheck="false" data-1p-ignore data-lpignore="true"><button class="kn klein" id="e-pw-weg" ${a.password ? '' : 'hidden'}>Entfernen</button></div></div>
    <div class="ein"><span class="lb">Unterseiten</span>${schalter('e-spa', a.spa, 'Unbekannte Pfade zeigen die Startseite')}</div>
    ${docker ? `<form class="e-server" id="e-server"><h4>Server</h4>
      <div class="ein"><label for="e-port">Port</label><input class="feldein" id="e-port" type="number" min="1" max="65535" inputmode="numeric" value="${esc(a.container_port || a.internal_port || '')}"></div>
      <div class="ein"><label for="e-start">Startbefehl</label><input class="feldein fest-b" id="e-start" value="${esc(a.start_cmd || '')}" placeholder="node server.js" autocomplete="off" spellcheck="false"></div>
      <div class="ein"><label for="e-build">Baubefehl</label><input class="feldein fest-b" id="e-build" value="${esc(a.build_cmd || '')}" placeholder="npm run build" autocomplete="off" spellcheck="false"></div>
      <div class="ein oben"><span class="lb">Umgebungs&shy;variablen</span><div id="e-env"></div></div>
      <div class="ein"><span></span><div class="reihe"><button class="kn klein fest" value="bauen">Speichern und neu bauen</button><button class="kn klein" value="nur">Nur speichern</button></div></div></form>` : ''}
    <div class="ein"><span class="lb">Kennung</span><p class="hin kenn">${esc(artText(a))} <button class="kopf-code" data-kopie="${esc(a.id)}"><code>${esc(a.id)}</code>${zeichen('kopie')}</button>${a.container_id ? ` Container <code>${esc(a.container_id.slice(0, 12))}</code>` : ''}</p></div>
    <div class="ein"><span></span><div class="reihe">${online(a) ? '<button class="kn klein" data-tu="halt">Anhalten</button>' : a.status === 'stopped' ? '<button class="kn klein" data-tu="start">Wieder starten</button>' : ''}<button class="kn klein rot" data-tu="weg">In den Papierkorb</button></div></div></div>`;

  const $ = s => q(s, b), aendere = async (daten, text = 'Gespeichert') => { try { await ruf('/api/apps/' + a.id, 'PATCH', daten); melde(text); return true; } catch (e) { melde(e.message); return false; } finally { await neu(); } };
  const bis = () => { const n = hole(); $('#e-bis').textContent = n.expires_at ? (abgelaufen(n) ? 'Abgelaufen am ' : 'Läuft ab am ') + zeitpunkt(n.expires_at) + '.' : ''; $('#e-bis').hidden = !n.expires_at; };
  bis();
  const stand = a.status;

  /* Adresse */
  let nr = 0;
  const adr = $('#e-adr'), pr = $('#e-pr'), los = $('#e-adr-f button');
  const zeig = (art, t) => { pr.hidden = !t; pr.className = 'pruef ' + art; pr.innerHTML = (art === 'ja' ? zeichen('haken') : '') + esc(t); los.hidden = art !== 'ja'; };
  adr.addEventListener('input', () => {
    const w = adr.value.trim().toLowerCase(), n = ++nr;
    if (w === hole().subdomain) return zeig('', '');
    const f = slugFehler(w); if (f) return zeig('nein', f);
    zeig('', 'Wird geprüft');
    setTimeout(async () => { if (n !== nr) return; try { const frei = await istFrei(w); if (n === nr) frei ? zeig('ja', 'Frei. Der alte Link geht danach nicht mehr.') : zeig('nein', 'Vergeben'); } catch (e) { if (n === nr) zeig('nein', e.message); } }, 280);
  });
  $('#e-adr-f').addEventListener('submit', e => {
    e.preventDefault(); if (los.hidden) return;
    mit(los, '', async () => { if (await aendere({ subdomain: adr.value.trim().toLowerCase() }, 'Adresse geändert')) { adr.value = hole().subdomain; zeig('', ''); adr.focus(); } });
  });

  /* Umgebungsvariablen */
  if (docker) {
    const env = $('#e-env');
    const zeile = (k = '', v = '') => `<div class="env"><input class="feldein fest-b" data-k value="${esc(k)}" placeholder="NAME" aria-label="Name" autocomplete="off" spellcheck="false"><input class="feldein fest-b" data-v value="${esc(v)}" placeholder="Wert" aria-label="Wert" autocomplete="off" spellcheck="false"><button type="button" class="kl" data-env-weg aria-label="Zeile entfernen">${zeichen('zu')}</button></div>`;
    env.innerHTML = envLesen(a.env_vars).map(x => zeile(...x)).join('') + `<button type="button" class="kn klein" data-env-neu>${zeichen('plus')} Variable</button>`;
    env.addEventListener('click', e => {
      const w = e.target.closest('[data-env-weg]'), n = e.target.closest('[data-env-neu]');
      if (w) { w.parentElement.remove(); q('[data-env-neu]', env).focus(); }
      if (n) { n.insertAdjacentHTML('beforebegin', zeile()); qa('[data-k]', env).at(-1).focus(); }
    });
    $('#e-server').addEventListener('submit', e => {
      e.preventDefault(); const k = e.submitter, bauen = k?.value !== 'nur', o = {};
      for (const z of qa('.env', env)) { const n = q('[data-k]', z).value.trim(); if (!n) continue; if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) { melde(`„${n}“ geht nicht als Name. Nimm Buchstaben, Zahlen und _.`); q('[data-k]', z).focus(); return; } o[n] = q('[data-v]', z).value; }
      const port = $('#e-port').value.trim(); if (port && !(port >= 1 && port <= 65535)) { melde('Der Port liegt zwischen 1 und 65535.'); $('#e-port').focus(); return; }
      mit(k, bauen ? 'Wird gebaut' : '', async () => {
        await ruf('/api/apps/' + a.id, 'PATCH', { ...(port ? { port } : {}), start: $('#e-start').value.trim(), build: $('#e-build').value.trim(), env: o });
        if (!bauen) { melde('Gespeichert. Gilt ab dem nächsten Bauen.'); await neu(); return; }
        try { await ruf(`/api/apps/${a.id}/rebuild`, 'POST'); melde('Gespeichert und neu gebaut'); } catch (x) { melde(x.message); tu('logs'); } finally { await neu(); }
      });
    });
  }

  b.addEventListener('change', async e => {
    const x = e.target;
    if (x.id === 'e-name') { const n = x.value.trim(); if (!n) { x.value = hole().title || hole().subdomain; return; } if (n !== hole().title) ordne({ moves: [{ app: a.id, title: n }] }, 'Name geändert'); }
    else if (x.id === 'e-ord') {
      if (x.value === '__neu') {
        const n = await eingabe({ titel: 'Neuer Ordner', label: 'Name des Ordners', knopf: 'Anlegen', laenge: 40 });
        if (n) await inOrdnerTun([hole()], ordner(n)?.id || n).catch(() => {});
        await neu(); x.innerHTML = ordnerWahl(hole().folderId); x.focus();
      } else if (x.value) inOrdnerTun([hole()], x.value); else aufStartseite([hole()]);
    }
    else if (x.name === 'e-lz') { await aendere({ ttl: x.value }, x.value === 'permanent' ? 'Bleibt dauerhaft online' : 'Laufzeit geändert'); if (b.isConnected) bis(); }
    else if (x.id === 'e-pw') { const w = x.value.trim(); if (w === (hole().password || '')) return; await aendere({ password: w }, w ? 'Passwort gesetzt' : 'Passwort entfernt'); $('#e-pw-weg').hidden = !w; }
    else if (x.id === 'e-spa') aendere({ spa: x.checked });
  });
  b.addEventListener('click', async e => {
    if (e.target.closest('#e-pw-weg')) { if (await aendere({ password: '' }, 'Passwort entfernt')) { $('#e-pw').value = ''; $('#e-pw-weg').hidden = true; $('#e-pw').focus(); } }
    if (e.target.closest('#e-sym')) zeigSymbolwahl(hole(), () => $('.e-sym .huelle'));
  });
  b.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('#e-name,#e-pw')) e.target.blur(); });
  return {
    zeichne() { // neue Daten: Symbol und Knöpfe anpassen, Eingaben in Ruhe lassen
      const n = hole(), h = $('.e-sym .huelle'); if (h) h.outerHTML = huelle(n);
      if (n.status !== stand && !(b.contains(document.activeElement) && document.activeElement.matches('input,select'))) tu('einstellungen');
    },
  };
}
