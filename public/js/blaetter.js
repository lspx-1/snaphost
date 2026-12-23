// Die Blätter Versionen, Logs und Daten im Projektfenster. Jedes bekommt (b, o) und liefert optional {ende, zeichne}.
// Alles aus der App (Logs, Tabellen, Dateinamen) wird escaped oder als textContent gesetzt.
import { sicherungenTeil } from './betrieb.js';
import { q, qa, esc, zeichen, ruf, kurz, zeitpunkt, groesse, kopiere, melde, frage, mit, wahl } from './werkzeug.js';

const leer = t => `<div class="leerblatt">${esc(t)}</div>`;

/* Versionen */
export function versionenBlatt(b, { hole, neu, tu }) {
  b.innerHTML = `<h3>Versionen <button class="kn klein" data-tu="neuversion">${zeichen('hoch')} Neue Version</button></h3><div class="rollt" tabindex="-1"><p class="hin">Wird geladen</p></div>`;
  const r = q('.rollt', b);
  const lade = async () => {
    let l;
    try { l = (await ruf(`/api/apps/${hole().id}/deployments`)).deployments || []; } catch (e) { r.innerHTML = leer(e.message); return; }
    const a = hole(), da = new Set(), aktuell = a.version || 1;
    // Nach dem Zurücksetzen kann es eine Nummer zweimal geben: die neueste zählt
    l = l.sort((x, y) => y.version - x.version || String(y.created_at).localeCompare(x.created_at)).filter(v => !da.has(v.version) && da.add(v.version));
    if (!l.some(v => v.version === aktuell)) l.unshift({ version: aktuell, created_at: a.created_at });
    r.innerHTML = l.map(v => {
      const an = v.version === aktuell;
      return `<div class="ver ${an ? 'an' : ''}"><b>Version ${v.version}</b><span class="st">${an ? `<em>${a.status === 'running' ? 'Jetzt online' : 'Aktuell'}</em> ` : ''}${esc(zeitpunkt(v.created_at))}${v.size_bytes ? ', ' + groesse(v.size_bytes) : ''}</span>${an ? '' : `<button class="kn klein" data-zurueck="${v.version}" aria-label="Version ${v.version} online stellen">Online stellen</button>`}</div>`;
    }).join('');
  };
  const auf = async (v, k, zurueck) => mit(k, 'Wird gestartet', async () => {
    const alt = hole().version || 1;
    let r;
    try { r = await ruf(`/api/apps/${hole().id}/rollback`, 'POST', { version: v }); } finally { await neu(); if (b.isConnected) await lade(); }
    melde(`Version ${v} ist online${r.hint ? `. ${r.hint}` : ''}`, ...(zurueck ? [] : ['Rückgängig', () => auf(alt, null, true)]));
  });
  r.addEventListener('click', e => { const k = e.target.closest('[data-zurueck]'); if (k) auf(+k.dataset.zurueck, k); });
  lade();
}

/* Logs: eine Antwort, darin mehrere Abschnitte */
export function teileLogs(text) {
  const o = { bau: '', fehler: '', server: '' };
  const teile = String(text || '').split(/^=== (BUILD LOG|STATUS \/ FEHLERMELDUNG|CONTAINER RUNTIME LOGS) ===$/m);
  o.sonst = teile[0].trim();
  for (let i = 1; i < teile.length; i += 2) { const k = teile[i][0] === 'B' ? 'bau' : teile[i][0] === 'S' ? 'fehler' : 'server'; o[k] += (o[k] ? '\n' : '') + teile[i + 1].trim(); }
  return o;
}
export function logsBlatt(b, { hole }) {
  const docker = hole().type === 'docker';
  if (!docker) { b.innerHTML = `<h3>Logs</h3>${leer('Webseiten laufen nur im Browser. Sie schreiben keine Logs.')}`; return; }
  let art = hole().status === 'error' ? 'bau' : 'server', o = null, uhr = 0, weg = false;
  b.innerHTML = `<h3>Logs</h3><div class="log-l">${wahl('log-a', [['server', 'Server'], ['bau', 'Bauen']], art, 'Art der Logs')}
    <select class="feldein klein" id="log-n" aria-label="Anzahl Zeilen">${[50, 150, 300, 600].map(n => `<option value="${n}" ${n === 150 ? 'selected' : ''}>${n} Zeilen</option>`).join('')}</select>
    <label class="schalter"><input type="checkbox" role="switch" id="log-auto" checked><i></i><span>Live</span></label>
    <span class="frei"></span><button class="kl" data-neu aria-label="Neu laden" data-tip="Neu laden">${zeichen('neu')}</button><button class="kl" data-kop aria-label="Logs kopieren" data-tip="Kopieren">${zeichen('kopie')}</button></div>
    <pre class="code log" tabindex="0" aria-label="Logs">Wird geladen</pre>`;
  const p = q('.log', b);
  const mal = () => {
    if (!o) return;
    const t = art === 'server' ? [o.fehler && 'Fehler:\n' + o.fehler, o.server || o.sonst].filter(Boolean).join('\n\n') || 'Der Server hat noch nichts ausgegeben.' : [o.bau, o.fehler && 'Fehler:\n' + o.fehler].filter(Boolean).join('\n\n') || 'Kein Bauprotokoll vorhanden.';
    if (p.textContent === t) return;
    const unten = p.scrollHeight - p.scrollTop - p.clientHeight < 40;
    p.textContent = t; if (unten) p.scrollTop = p.scrollHeight;
  };
  const lade = async () => {
    try { o = teileLogs((await ruf(`/api/apps/${hole().id}/logs?tail=${q('#log-n', b).value}`)).logs); mal(); }
    catch (e) { if (!o) p.textContent = e.message; }
  };
  const lauf = async () => { clearTimeout(uhr); if (weg) return; if (!document.hidden) await lade(); if (!weg && q('#log-auto', b)?.checked) uhr = setTimeout(lauf, 3000); };
  lauf();
  b.addEventListener('change', e => { if (e.target.name === 'log-a') { art = e.target.value; p.textContent = ''; mal(); p.scrollTop = p.scrollHeight; } else lauf(); });
  b.addEventListener('click', e => { if (e.target.closest('[data-neu]')) lade(); if (e.target.closest('[data-kop]')) kopiere(p.textContent, 'Logs kopiert'); });
  return { ende() { weg = true; clearTimeout(uhr); } };
}

/* Daten */
const SEITE = 50;
export function datenBlatt(b, { hole, neu }) {
  const a = hole();
  b.innerHTML = `<h3>Daten</h3><div class="rollt dat" tabindex="-1"><p class="hin">Wird geladen</p></div>`;
  const r = q('.rollt', b), sicher = sicherungenTeil({ hole, neu, lade: () => lade() }); let s = null, datei = '', tabelle = '', ab = 0, lauf = 0;
  const beispiel = `import Database from 'better-sqlite3';
const db = new Database(process.env.DATABASE_PATH || './data/app.db');
db.pragma('journal_mode = WAL'); // Schreiben geht auch während einer Sicherung
db.exec('CREATE TABLE IF NOT EXISTS punkte (id INTEGER PRIMARY KEY, name TEXT, wert INT)');`;
  const hilfe = `<details class="mehr-i"><summary>So speichert eine App ihre Daten</summary><p class="hin">Alles in <code>/data</code> oder <code>./data</code> bleibt bei neuen Versionen und Neustarts erhalten. Der Pfad steht auch in <code>DATA_DIR</code>.</p><pre class="code" tabindex="0">${esc(beispiel)}</pre></details>`;
  const lade = async () => {
    try { s = (await ruf(`/api/apps/${a.id}/data`)).storage; } catch (e) { r.innerHTML = leer(e.message); return; }
    if (!s.files.length) { r.innerHTML = (a.type === 'docker' ? leer('Diese App hat gerade nichts gespeichert.') + sicher.platz + hilfe : leer('Webseiten speichern keine Daten auf dem Server.')); sicher.zeig(b, false); return; }
    const t = s.sqlite?.tables || []; datei = s.sqlite?.file || '';
    if (!t.some(x => x.name === tabelle)) { tabelle = t[0]?.name || ''; ab = 0; }
    r.innerHTML = `<div class="da-k"><p><b>${groesse(s.totalSizeBytes)}</b> in ${s.fileCount} ${s.fileCount === 1 ? 'Datei' : 'Dateien'}</p><div><button class="kl" data-neu aria-label="Neu laden" data-tip="Neu laden">${zeichen('neu')}</button><a class="kn klein" href="/api/apps/${esc(a.id)}/data/download" download="${esc(a.subdomain)}-data.zip">${zeichen('laden')} Alles laden</a><button class="kn klein rot" data-leeren>Leeren</button></div></div>
      ${datei ? `<section><h4>Datenbank <small>${esc(datei)}</small></h4>${t.length ? `<div class="pillen" role="group" aria-label="Tabellen">${t.map(x => `<button data-t="${esc(x.name)}" aria-pressed="${x.name === tabelle}">${esc(x.name)} <small>${x.rowCount}</small></button>`).join('')}</div><div class="tab-r" tabindex="0" role="region" aria-label="Einträge"></div><div class="seiten"></div>` : '<p class="hin">Noch keine Tabellen.</p>'}</section>` : ''}
      <section><h4>Dateien</h4>${s.files.map(f => `<div class="zeile"><div><strong>${esc(f.path)}</strong><small>${groesse(f.sizeBytes)}, geändert ${esc(zeitpunkt(f.mtime))}</small></div></div>`).join('')}</section>${sicher.platz}${hilfe}`;
    sicher.zeig(b, true);
    if (tabelle) seite();
  };
  const seite = async () => {
    const z = q('.tab-r', b), f = q('.seiten', b), nr = ++lauf; let j;
    qa('[data-t]', b).forEach(x => x.setAttribute('aria-pressed', x.dataset.t === tabelle));
    try { j = await ruf(`/api/apps/${a.id}/data/table?file=${encodeURIComponent(datei)}&table=${encodeURIComponent(tabelle)}&limit=${SEITE}&offset=${ab}`); }
    catch (e) { if (nr === lauf && z.isConnected) { z.innerHTML = `<p class="hin">${esc(e.message)}</p>`; f.innerHTML = ''; } return; }
    if (nr !== lauf || !z.isConnected) return; // inzwischen eine andere Tabelle gewählt
    if (!j.rows.length && ab) { ab = 0; return seite(); }
    const zelle = w => w === null || w === undefined ? '<td class="null">leer</td>' : `<td>${esc((typeof w === 'object' ? JSON.stringify(w) : String(w)).slice(0, 400))}</td>`;
    z.innerHTML = `<table><thead><tr>${j.columns.map(c => `<th scope="col">${esc(c.name)}${c.pk ? ' <small>Schlüssel</small>' : ''}</th>`).join('')}</tr></thead><tbody>${j.rows.map(w => `<tr>${j.columns.map(c => zelle(w[c.name])).join('')}</tr>`).join('')}</tbody></table>${j.rows.length ? '' : '<p class="hin">Diese Tabelle ist leer.</p>'}`;
    z.scrollTop = 0;
    f.innerHTML = j.total > SEITE ? `<button class="kn klein" data-s="-1" ${ab ? '' : 'disabled'}>Zurück</button><span>${ab + 1} bis ${ab + j.rows.length} von ${j.total}</span><button class="kn klein" data-s="1" ${ab + j.rows.length < j.total ? '' : 'disabled'}>Weiter</button>` : `<span>${j.total} ${j.total === 1 ? 'Eintrag' : 'Einträge'}</span>`;
  };
  b.addEventListener('click', async e => {
    const t = e.target.closest('[data-t]'), w = e.target.closest('[data-s]'), l = e.target.closest('[data-leeren]');
    if (t) { tabelle = t.dataset.t; ab = 0; seite(); }
    if (w) { ab = Math.max(0, ab + w.dataset.s * SEITE); await seite(); const n = q(`[data-s="${w.dataset.s}"]:not(:disabled)`, b) || q('[data-s]:not(:disabled)', b); n?.focus({ preventScroll: true }); }
    if (e.target.closest('[data-neu]')) lade();
    if (l && await frage({ titel: 'Alle Daten löschen?', text: `${kurz(a)} fängt danach leer an. Der jetzige Stand bleibt als Sicherung und lässt sich zurückholen.`, knopf: 'Daten löschen', rot: true }))
      mit(l, '', async () => {
        const leere = ohne => ruf(`/api/apps/${a.id}/data${ohne ? '?without_backup=1' : ''}`, 'DELETE');
        try { await leere(); } catch (e) {
          if (e.status !== 409 || !await frage({ titel: 'Ohne Sicherung löschen?', text: `${e.message} Ohne Sicherung lässt sich das nicht rückgängig machen.`, knopf: 'Trotzdem löschen', rot: true })) throw e;
          await leere(true);
        }
        melde('Daten gelöscht'); neu(); await lade();
      });
    sicher.klick(e);
  });
  lade();
}
