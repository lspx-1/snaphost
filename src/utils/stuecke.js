/**
 * Große Dateien in Stücken schicken. Läuft im CLI und im lokalen MCP-Server, die Oberfläche macht
 * dasselbe in public/js/werkzeug.js. Ohne Abhängigkeiten vom Server.
 */
export const STUECK_BYTES = 32 * 1024 * 1024;
/** Ab hier in Stücken. Deutlich unter den 100 MB, die Cloudflare je Anfrage durchlässt. */
export const AM_STUECK_BYTES = 64 * 1024 * 1024;
const VERSUCHE = 5;

/**
 * Lädt die Datei aus dem Formular vorab hoch und ersetzt sie durch ihre Kennung.
 * `schicke(method, pfad, { json, body })` → { ok, status, data }, wirft nur bei Netzwerkfehlern.
 */
export async function inStuecken(form, schicke, warte = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const datei = form.get('file');
  if (!datei || typeof datei === 'string' || datei.size <= AM_STUECK_BYTES) return;
  const start = await schicke('POST', '/uploads', { json: { name: datei.name, size: datei.size } });
  if (!start.ok) throw new Error(start.data.error || `HTTP ${start.status}`);
  const { id, chunkBytes } = start.data;
  let fehler = 0;
  for (let ab = 0; ab < datei.size;) {
    let r;
    try {
      r = await schicke('PUT', `/uploads/${id}?offset=${ab}`, { body: datei.slice(ab, ab + chunkBytes) });
    } catch (err) {
      r = { ok: false, status: 0, data: { error: err.message } };
    }
    if (r.ok) { ab = r.data.received; fehler = 0; continue; }
    if ((r.status >= 400 && r.status < 500 && ![408, 409, 429].includes(r.status)) || ++fehler >= VERSUCHE) {
      throw new Error(`Hochladen abgebrochen bei ${Math.round(ab / datei.size * 100)} %: ${r.data.error || `HTTP ${r.status}`}`);
    }
    await warte(500 * 2 ** fehler);
    // Vielleicht kam das Stück an und nur die Antwort ging verloren
    const s = await schicke('GET', `/uploads/${id}`, {}).catch(() => null);
    if (s?.ok) ab = s.data.received;
  }
  form.delete('file');
  form.append('upload', id);
}
