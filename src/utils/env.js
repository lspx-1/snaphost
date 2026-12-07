/**
 * Normalise environment variables to a plain object.
 * Accepts an object, a JSON object string or `KEY=VALUE` lines (as typed in the dashboard).
 * Never throws: invalid input yields null instead of breaking a rebuild.
 */
export function parseEnvVars(value) {
  if (!value) return null;
  if (typeof value === 'object' && !Array.isArray(value)) return value;

  const text = String(value).trim();
  if (!text) return null;

  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch (_) {}

  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx > 0) out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return Object.keys(out).length ? out : null;
}
