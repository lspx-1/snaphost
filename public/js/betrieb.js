// Betrieb: Aufrufe im Projektfenster, Sicherungen im Reiter Daten, Server in den Einstellungen.
import { q, esc, zeichen, ruf, kurz, her, datum, zeitpunkt, groesse, melde, frage, mit, wahl } from './werkzeug.js';
import { mehrzahl } from './teile.js';
import { info } from './zugang.js';
import { app as finde, lade as ladeAlles } from './zustand.js';

/* ---------- Aufrufe ---------- */
export const ladeAufrufe = id => ruf(`/api/apps/${id}/stats?days=30`);
const zahl = n => n.toLocaleString('de-DE');
/** „Bemerkt vor 3 Std.“, immer mit genau einem Punkt am Ende */
export const bemerkt = seit => seit ? `Bemerkt ${her(seit).replace(/\.$/, '')}.` : '';
const mittag = t => Date.parse(t + 'T12:00:00');

// Weiche Kurve ohne Überschwingen: zwischen zwei Tagen immer waagerecht los und waagerecht an
function kurve(werte) {
  const max = Math.max(4, ...werte), n = werte.length - 1, p = werte.map((w, i) => [i / n * 100, 31 - w / max * 29]);
  const linie = p.map(([x, y], i) => { if (!i) return `M${x} ${y.toFixed(1)}`; const [a, b] = p[i - 1], m = ((a + x) / 2).toFixed(2); return `C${m} ${b.toFixed(1)} ${m} ${y.toFixed(1)} ${x.toFixed(2)} ${y.toFixed(1)}`; }).join('');
  return { linie, ende: p.at(-1)[1] / 32 * 100 };
}
export function aufrufeZeile(s) {
  if (!s) return '<div><small>Aufrufe heute</small><strong>…</strong></div>';
  const erst = s.days[0].day, jung = s.since > erst, { linie, ende } = kurve(s.days.map(d => d.views));
  return `<div><small>Aufrufe heute</small><strong>${zahl(s.today)}</strong></div><div><small>${jung ? 'Seit ' + esc(datum(mittag(s.since))) : '30 Tage'}</small><strong>${zahl(s.total)}</strong></div>
    <div class="p-ku" role="img" aria-label="Aufrufe der letzten 30 Tage, zusammen ${zahl(s.total)}"><svg viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true"><path class="fl" d="${linie}V32H0Z"/><path class="li" d="${linie}"/></svg><i style="top:${ende}%"></i>
    <span aria-hidden="true">${s.days.map(d => `<b data-tip="${esc(datum(mittag(d.day)))}: ${d.day < s.since ? 'noch nicht gezählt' : mehrzahl(d.views, 'Aufruf', 'Aufrufe')}"></b>`).join('')}</span></div>`;
}

/* ---------- Sicherungen ---------- */
export function sicherungenTeil({ hole, neu, lade }) {
  let liste = [], alle = false;
  const zeile = s => `<div class="zeile"><div><strong>${esc(zeitpunkt(s.createdAt))}</strong><small>${esc(s.note || s.reason)}, ${groesse(s.sizeBytes)}${s.version ? `, Version ${s.version}` : ''}</small>${s.warning ? `<small>${esc(s.warning)}</small>` : ''}</div>
    <button class="kn klein" data-holen="${esc(s.id)}" aria-label="Sicherung vom ${esc(zeitpunkt(s.createdAt))} zurückholen">Zurückholen</button><button class="kl" data-sw="${esc(s.id)}" aria-label="Sicherung vom ${esc(zeitpunkt(s.createdAt))} löschen" data-tip="Löschen">${zeichen('eimer')}</button></div>`;
  let ort = null, daten = false;
  const mal = () => {
    if (!ort?.isConnected) return;
    ort.hidden = !daten && !liste.length;
    ort.innerHTML = `<div class="si-k"><h4>Sicherungen</h4>${daten ? `<button class="kn klein" data-sichern>${zeichen('daten')} Jetzt sichern</button>` : ''}</div>
      <p class="hin">Vor jeder neuen Version sichert SnapHost die Daten von selbst.</p>
      ${(alle ? liste : liste.slice(0, 4)).map(zeile).join('')}${!alle && liste.length > 4 ? `<button class="kn klein si-m" data-smehr>Alle ${liste.length} zeigen</button>` : ''}`;
  };
  const hol = async () => { try { liste = (await ruf(`/api/apps/${hole().id}/backups`)).backups; } catch { return; } mal(); };
  const von = id => liste.find(s => s.id === id);
  return {
    platz: '<section class="si" hidden></section>',
    zeig(b, hatDaten) { ort = q('.si', b); daten = hatDaten; if (ort) { mal(); hol(); } },
    async klick(e) {
      const s = e.target.closest('[data-sichern]'), h = e.target.closest('[data-holen]'), w = e.target.closest('[data-sw]'), a = hole();
      if (e.target.closest('[data-smehr]')) { alle = true; mal(); }
      if (s) mit(s, 'Wird gesichert', async () => { const r = await ruf(`/api/apps/${a.id}/backups`, 'POST', {}); melde(r.backup.warning || 'Daten gesichert'); await hol(); });
      if (h) {
        const x = von(h.dataset.holen);
        if (!x || !await frage({ titel: 'Sicherung zurückholen?', text: `${kurz(a)} bekommt die Daten vom ${zeitpunkt(x.createdAt)} und startet neu. Der jetzige Stand wird vorher gesichert.`, knopf: 'Zurückholen' })) return;
        mit(h, 'Wird geholt', async () => { try { const r = await ruf(`/api/apps/${a.id}/backups/${x.id}/restore`, 'POST'); melde(r.running ? 'Die Daten sind wieder da' : r.message); } finally { neu(); await lade(); } });
      }
      if (w) {
        const x = von(w.dataset.sw);
        if (!x || !await frage({ titel: 'Sicherung löschen?', text: `Die Sicherung vom ${zeitpunkt(x.createdAt)} ist dann weg. Die Daten der App bleiben, wie sie sind.`, knopf: 'Löschen', rot: true })) return;
        mit(w, '', async () => { await ruf(`/api/apps/${a.id}/backups/${x.id}`, 'DELETE'); melde('Sicherung gelöscht'); await hol(); });
      }
    },
  };
}

/* ---------- Server ---------- */
const GRENZEN = [[250, '250 MB'], [500, '500 MB'], [1024, '1 GB'], [2000, '2 GB']];
export function serverBlatt(b) {
  b.innerHTML = '<h3>Server</h3><p class="hin">Wird geladen</p>';
  const balken = (name, { freeBytes: f, totalBytes: g }) => { const voll = g ? (g - f) / g : 0; return `<div class="sv-b ${voll > .9 ? 'eng' : ''}"><div><b>${name}</b><span>${groesse(f)} frei von ${groesse(g)}</span></div><i role="meter" aria-label="${name} belegt" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(voll * 100)}"><u style="width:${Math.max(1, voll * 100).toFixed(1)}%"></u></i></div>`; };
  const grenze = mb => wahl('sv-grenze', GRENZEN.some(([w]) => w === mb) ? GRENZEN : [[mb, `${mb} MB`], ...GRENZEN], mb, 'Größte Datei beim Hochladen');
  const lade = async () => {
    let s, i; try { [s, i] = await Promise.all([ruf('/api/server/status'), info().catch(() => ({}))]); } catch (e) { if (b.isConnected && !b.querySelector('.sv-b')) b.innerHTML = `<h3>Server</h3><p class="hin">${esc(e.message)}</p>`; return; }
    if (!b.isConnected) return;
    const fakten = [['Online', `${s.apps.online} von ${s.apps.total}`], ['Server-Apps', s.docker.ok ? 'Bereit' : (s.docker.message || 'Docker fehlt').replace(/\.$/, '')], ['Sicherungen', s.backups.count ? `${s.backups.count} (${groesse(s.backups.bytes)})` : 'Keine'],
      ['Adressen', '*.' + (i.rootDomain || '')], ['Version', String(s.version.sha || 'unbekannt').slice(0, 7)], ['Gestartet', her(s.version.startedAt)]];
    b.innerHTML = `<h3>Server</h3>${balken('Speicherplatz', s.disk)}${balken('Arbeitsspeicher', s.memory)}
      <dl class="p-dat es-dat">${fakten.map(([x, y]) => `<div><dt>${x}</dt><dd>${esc(y)}</dd></div>`).join('')}</dl>
      <h3>Größte Datei beim Hochladen</h3>${grenze(Math.round(s.upload.maxBytes / 1048576))}<p class="hin">Gilt für ZIP-Dateien, Ordner und Uploads durch deine KI.</p>
      <h3>Kaputte Apps</h3>${s.broken.length ? `<div>${s.broken.map(a => `<div class="zeile"><div><strong>${esc(kurz(a))}</strong><small>${esc(a.kind === 'build' ? 'Startet nicht: ' + a.reason.split('\n')[0].slice(0, 140) : a.reason)} ${esc(bemerkt(a.since))}</small></div>
        ${a.kind === 'build' ? '' : `<button class="kn klein" data-neustart="${esc(a.id)}">Neu starten</button>`}<button class="kn klein" data-zeig="${esc(a.id)}">Ansehen</button></div>`).join('')}</div>`
        : `<p class="hin">${s.checkedAt || !s.apps.total ? 'Alle Apps laufen.' : s.docker.ok ? 'Bisher ist nichts aufgefallen, die erste Prüfung läuft gerade.' : 'Ohne Docker lassen sich Server-Apps nicht prüfen.'}</p>`}`;
  };
  b.addEventListener('click', e => {
    const n = e.target.closest('[data-neustart]'), z = e.target.closest('[data-zeig]');
    if (n) mit(n, 'Startet neu', async () => { try { await ruf(`/api/apps/${n.dataset.neustart}/restart`, 'POST'); melde('Läuft wieder'); } finally { ladeAlles().catch(() => {}); await lade(); } });
    const a = z && finde(z.dataset.zeig); if (a) dispatchEvent(new CustomEvent('snap:projekt', { detail: a }));
  });
  b.addEventListener('change', async e => {
    if (e.target.name !== 'sv-grenze') return;
    try { await ruf('/api/server/limits', 'PATCH', { uploadMb: +e.target.value }); melde('Gespeichert'); } catch (x) { melde(x.message); lade(); }
  });
  lade();
}
