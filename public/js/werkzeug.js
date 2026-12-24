// Gemeinsame Helfer für Projektfenster, Hochladen, Einstellungen und Anmeldung.
import { icon, melde, esc, datum } from './teile.js';
import { api } from './api.js';

export { $, $ as q, $$ as qa, esc, ruhig, kurz, host, her, datum, kopiere, melde } from './teile.js';
export { frage, eingabe } from './ebenen.js';

// Zeichen, die es im Entwurf noch nicht gab (gleiche Strichart)
const MEHR = {
  qr: '<rect x="4" y="4" width="6.500" height="6.500" rx="1.800"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.800"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.800"/><path d="M14 14h2.500v2.500M20 14v.01M20 17v3h-3M14 20v-.01"/>',
  handy: '<rect x="7" y="3" width="10" height="18" rx="3"/><path d="M11 17.800h2"/>',
  schirm: '<rect x="3" y="4.500" width="18" height="12" rx="3"/><path d="M9 20h6M12 16.500V20"/>',
  stecker: '<path d="M9 3.500V8M15 3.500V8M6.500 8h11v3.500a5.500 5.500 0 0 1-11 0zM12 17v3.500"/>',
  buch: '<path d="M12 6.500C10 5 7 4.500 4 5v13c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V5c-3-.5-6 0-8 1.500zM12 6.500v13"/>',
  laden: '<path d="M12 4v11M6.500 10L12 15.500 17.500 10M5 20h14"/>',
  code: '<path d="M8.500 7l-5 5 5 5M15.500 7l5 5-5 5"/>',
  hammer: '<path d="M13.500 8.500l-8.800 8.800a1.800 1.800 0 0 0 2.500 2.500l8.800-8.800M10.500 6l3-2.500 7 7L18 13.500z"/>',
  start: '<path d="M8 5.500v13l10.500-6.500z"/>',
  kurve: '<path d="M3.500 12.500h4l2.500-7 4 13 2.500-6h4"/>',
  raster: '<rect x="4" y="4" width="6.500" height="6.500" rx="2"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="2"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="2"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="2"/>',
  auge: '<path d="M3 12c2.500-4.300 5.500-6.500 9-6.500s6.500 2.200 9 6.500c-2.500 4.300-5.500 6.500-9 6.500S5.500 16.300 3 12z"/><circle cx="12" cy="12" r="2.800"/>',
  augezu: '<path d="M9.500 5.900A8.600 8.600 0 0 1 12 5.500c3.500 0 6.500 2.200 9 6.500a18 18 0 0 1-2.700 3.600M6 7.600A17 17 0 0 0 3 12c2.500 4.300 5.500 6.500 9 6.500 1.500 0 2.900-.4 4.200-1.200M4.500 4.500l15 15"/>',
};
export const zeichen = n => MEHR[n] ? `<svg class="s" viewBox="0 0 24 24" aria-hidden="true">${MEHR[n]}</svg>` : icon(n);

export const ruf = (pfad, method = 'GET', daten) => api(pfad, { method, daten });
const abgemeldet = () => ruf('/api/info').catch(() => {}); // läuft auf 401 und stößt damit die Anmeldung an

/* Hochladen mit Fortschritt (fetch kann das nicht). Liefert {fertig, abbruch}.
   Große Dateien gehen vorab in Stücken hoch, weil Cloudflare Anfragen über 100 MB ablehnt. */
const AM_STUECK = 64 * 1024 * 1024;
export function sende(pfad, form, fortschritt) {
  const datei = form.get('file');
  if (!(datei instanceof Blob) || datei.size <= AM_STUECK) return schicke('POST', pfad, form, fortschritt);
  let jetzt = null, gestoppt = false, id = '';
  const abgebrochen = () => Object.assign(new Error('Abgebrochen'), { abgebrochen: true });
  const fertig = (async () => {
    const start = await ruf('/api/uploads', 'POST', { name: datei.name, size: datei.size });
    id = start.id;
    let fehler = 0;
    for (let ab = 0; ab < datei.size;) {
      if (gestoppt) throw abgebrochen();
      const stueck = datei.slice(ab, ab + start.chunkBytes);
      try {
        jetzt = schicke('PUT', `/api/uploads/${id}?offset=${ab}`, stueck, x => fortschritt(Math.min(.999, (ab + x * stueck.size) / datei.size)));
        ab = (await jetzt.fertig).received; fehler = 0;
      } catch (e) {
        if (e.abgebrochen || (e.status >= 400 && e.status < 500 && ![408, 409, 429].includes(e.status)) || ++fehler >= 5) throw e;
        await new Promise(r => setTimeout(r, 500 * 2 ** fehler));
        try { ab = (await ruf(`/api/uploads/${id}`)).received; } catch { /* gleich noch einmal */ }
      }
    }
    if (gestoppt) throw abgebrochen();
    form.delete('file'); form.append('upload', id); fortschritt(1);
    jetzt = schicke('POST', pfad, form, () => {});
    return jetzt.fertig;
  })();
  fertig.catch(() => { if (id) ruf(`/api/uploads/${id}`, 'DELETE').catch(() => {}); });
  return { fertig, abbruch: () => { gestoppt = true; jetzt?.abbruch(); } };
}
function schicke(method, pfad, inhalt, fortschritt) {
  const x = new XMLHttpRequest();
  const fertig = new Promise((ja, nein) => {
    x.open(method, pfad); x.responseType = 'json'; x.setRequestHeader('Accept', 'application/json');
    x.upload.onprogress = e => e.lengthComputable && fortschritt(e.loaded / e.total);
    x.upload.onload = () => fortschritt(1);
    x.onload = () => {
      const j = x.response || {};
      if (x.status >= 200 && x.status < 300 && j.success !== false && j.ok !== false) return ja(j);
      if (x.status === 401) abgemeldet();
      nein(Object.assign(new Error(j.error || (x.status === 413 ? 'Die Datei ist zu groß.' : `Fehler ${x.status}`)), { status: x.status }));
    };
    x.onerror = () => nein(new Error('Keine Verbindung zum Server.'));
    x.onabort = () => nein(Object.assign(new Error('Abgebrochen'), { abgebrochen: true }));
  });
  x.send(inhalt);
  return { fertig, abbruch: () => x.abort() };
}

/* Zeit und Größe */
export const zeitpunkt = t => `${datum(t)}, ${new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`;
export const groesse = n => { n = +n || 0; const z = (x, e) => x.toLocaleString('de-DE', { maximumFractionDigits: x < 10 ? 1 : 0 }) + ' ' + e; return n < 1000 ? z(n, 'B') : n < 1e6 ? z(n / 1e3, 'KB') : n < 1e9 ? z(n / 1e6, 'MB') : z(n / 1e9, 'GB'); };

/* Adresse prüfen: gleiche Regeln wie src/utils/slug.js */
const BELEGT = new Set('admin api app apps dashboard login logout root www mail smtp imap ftp ssh dns ns ns1 ns2 static cdn assets ws wss proxy preview deploy snaphost'.split(' '));
export const zuSlug = s => String(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '');
export function slugFehler(s) {
  if (s.length < 3) return 'Mindestens 3 Zeichen';
  if (s.length > 48) return 'Höchstens 48 Zeichen';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)) return 'Nur a bis z, Zahlen und Bindestriche';
  return BELEGT.has(s) ? 'Diese Adresse ist gesperrt' : '';
}
export async function istFrei(slug) {
  try { await ruf('/api/apps/' + encodeURIComponent(slug)); return false; } catch (e) { if (e.status === 404) return true; throw e; }
}

/* Bausteine */
export const wahl = (name, werte, an, label) => `<div class="wahl" role="radiogroup" aria-label="${esc(label)}">${werte.map(([v, t]) => `<label><input type="radio" name="${name}" value="${esc(v)}" ${String(v) === String(an) ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>`;
export const LAUFZEITEN = [['permanent', 'Dauerhaft'], ['1h', '1 Std.'], ['6h', '6 Std.'], ['24h', '1 Tag'], ['7d', '7 Tage'], ['30d', '30 Tage']];
export const schalter = (id, an, text) => `<label class="schalter"><input type="checkbox" role="switch" id="${id}" ${an ? 'checked' : ''}><i></i><span>${esc(text)}</span></label>`;

/* Knopf während einer Anfrage sperren */
export async function mit(knopf, text, fn) {
  const alt = knopf?.innerHTML;
  if (knopf) { if (knopf.disabled) return; knopf.disabled = true; knopf.setAttribute('aria-busy', 'true'); if (text) knopf.textContent = text; }
  try { return await fn(); } catch (e) { melde(e.message); }
  finally { if (knopf?.isConnected) { knopf.disabled = false; knopf.removeAttribute('aria-busy'); if (text) knopf.innerHTML = alt; } }
}

/** Reiter in einer seitlich scrollenden Leiste sichtbar machen, ohne die Seite zu bewegen. */
export const insLicht = k => { const l = k?.parentElement; if (l && l.scrollWidth > l.clientWidth) l.scrollLeft = k.offsetLeft - l.offsetLeft - (l.clientWidth - k.offsetWidth) / 2; };
