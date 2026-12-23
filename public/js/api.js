// Aufrufe an den Server. Fehler kommen als Error mit deutschem Text und `status`.
export class ApiFehler extends Error { constructor(text, status, daten) { super(text); this.status = status; this.daten = daten; } }

export async function api(pfad, { methode, method = methode || 'GET', daten, body, kopf = {}, roh = false, still = false, signal } = {}) {
  const h = { Accept: 'application/json', ...kopf };
  if (daten !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(daten); }
  let r;
  try { r = await fetch(pfad, { method, headers: h, body, credentials: 'same-origin', signal }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw new ApiFehler('Der Server ist gerade nicht erreichbar.', 0); }
  if (r.status === 401 && roh && !still) dispatchEvent(new CustomEvent('snap:abgemeldet'));
  if (roh) return r;
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !pfad.startsWith('/auth/') && !still) dispatchEvent(new CustomEvent('snap:abgemeldet')); // start.js zeigt dann die Anmeldung
  if (!r.ok || j.ok === false || j.success === false) throw new ApiFehler(j.message && r.status === 401 ? 'Du bist nicht angemeldet.' : j.error || j.message || `Das hat nicht geklappt (${r.status}).`, r.status, j);
  return j;
}
export const hole = (pfad, o) => api(pfad, o);
export const sende = (pfad, daten, o) => api(pfad, { method: 'POST', daten: daten ?? {}, ...o });
export const aendere = (pfad, daten, o) => api(pfad, { method: 'PATCH', daten, ...o });
export const loesche = (pfad, o) => api(pfad, { method: 'DELETE', ...o });
