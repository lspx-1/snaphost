// QR-Code ohne fremden Dienst: Byte-Modus, Fehlerkorrektur M, Version 1 bis 10 (reicht für Adressen bis 213 Zeichen).
// qrSvg(text) liefert ein fertiges <svg>.
const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];      // Korrekturbytes je Block
const BLOECKE = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = x << 1 ^ (x > 127 ? 0x11d : 0); }
const mal = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;

function reedSolomon(daten, grad) {
  let gen = [1];
  for (let i = 0; i < grad; i++) {
    const n = new Array(gen.length + 1).fill(0);
    gen.forEach((g, k) => { n[k] ^= g; n[k + 1] ^= mal(g, EXP[i]); });
    gen = n;
  }
  const rest = new Array(grad).fill(0);
  for (const b of daten) {
    const f = b ^ rest.shift();
    rest.push(0);
    for (let i = 0; i < grad; i++) rest[i] ^= mal(gen[i + 1], f);
  }
  return rest;
}

const ausricht = v => {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, g = v * 4 + 17, schritt = Math.ceil((g - 13) / (n * 2 - 2)) * 2, l = [6];
  for (let p = g - 7; l.length < n; p -= schritt) l.splice(1, 0, p);
  return l;
};
function rohBits(v) {
  let r = (16 * v + 128) * v + 64;
  if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
  return r;
}

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 1, kap = 0;
  for (; v <= 10; v++) {
    kap = Math.floor(rohBits(v) / 8) - EC[v] * BLOECKE[v];
    if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= kap * 8) break;
  }
  if (v > 10) throw new Error('Zu lang für einen QR-Code');

  const bits = [], push = (w, n) => { for (let i = n - 1; i >= 0; i--) bits.push(w >>> i & 1); };
  push(4, 4); push(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => push(b, 8));
  push(0, Math.min(4, kap * 8 - bits.length)); push(0, (8 - bits.length % 8) % 8);
  for (let p = 0xec; bits.length < kap * 8; p ^= 0xec ^ 0x11) push(p, 8);
  const d = []; for (let i = 0; i < bits.length; i += 8) d.push(parseInt(bits.slice(i, i + 8).join(''), 2));

  // Blöcke bilden und verschränken
  const nb = BLOECKE[v], roh = Math.floor(rohBits(v) / 8), kurz = nb - roh % nb, laenge = Math.floor(roh / nb) - EC[v];
  const bl = []; let k = 0;
  for (let i = 0; i < nb; i++) { const t = d.slice(k, k += laenge + (i < kurz ? 0 : 1)); bl.push({ t, e: reedSolomon(t, EC[v]) }); }
  const strom = [];
  for (let i = 0; i <= laenge; i++) for (const b of bl) if (i < b.t.length) strom.push(b.t[i]);
  for (let i = 0; i < EC[v]; i++) for (const b of bl) strom.push(b.e[i]);

  const g = v * 4 + 17, m = Array.from({ length: g }, () => new Array(g).fill(false)), fest = m.map(z => z.slice());
  const setz = (x, y, an) => { m[y][x] = !!an; fest[y][x] = true; };
  for (let i = 0; i < g; i++) { setz(6, i, i % 2 === 0); setz(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [g - 4, 3], [3, g - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
    const r = Math.max(Math.abs(x), Math.abs(y)), a = cx + x, b = cy + y;
    if (a >= 0 && a < g && b >= 0 && b < g) setz(a, b, r !== 2 && r !== 4);
  }
  const au = ausricht(v), letzt = au.length - 1;
  au.forEach((ax, i) => au.forEach((ay, j) => {
    if ((!i && !j) || (!i && j === letzt) || (i === letzt && !j)) return;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) setz(ax + x, ay + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  }));
  const format = maske => {                                       // Stufe M = 00
    let r = maske; for (let i = 0; i < 10; i++) r = r << 1 ^ (r >>> 9) * 0x537;
    const b = (maske << 10 | r) ^ 0x5412, bit = i => b >>> i & 1;
    for (let i = 0; i <= 5; i++) setz(8, i, bit(i));
    setz(8, 7, bit(6)); setz(8, 8, bit(7)); setz(7, 8, bit(8));
    for (let i = 9; i < 15; i++) setz(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) setz(g - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) setz(8, g - 15 + i, bit(i));
    setz(8, g - 8, true);
  };
  format(0);
  if (v >= 7) {
    let r = v; for (let i = 0; i < 12; i++) r = r << 1 ^ (r >>> 11) * 0x1f25;
    const b = v << 12 | r;
    for (let i = 0; i < 18; i++) { const a = g - 11 + i % 3, c = Math.floor(i / 3); setz(a, c, b >>> i & 1); setz(c, a, b >>> i & 1); }
  }
  let n = 0;
  for (let r = g - 1; r >= 1; r -= 2) {
    if (r === 6) r = 5;
    for (let z = 0; z < g; z++) for (let j = 0; j < 2; j++) {
      const x = r - j, y = (r + 1 & 2) === 0 ? g - 1 - z : z;
      if (!fest[y][x] && n < strom.length * 8) { m[y][x] = !!(strom[n >>> 3] >>> 7 - (n & 7) & 1); n++; }
    }
  }
  const M = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
    (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
  const maskiere = k => { for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) if (!fest[y][x] && !M[k](x, y)) m[y][x] = !m[y][x]; };
  const strafe = () => {
    let s = 0, dunkel = 0;
    const reihe = f => { for (let a = 0; a < g; a++) { let lauf = 0, alt = null, t = ''; for (let b = 0; b < g; b++) { const w = f(a, b); t += w ? 1 : 0; if (w === alt) { lauf++; if (lauf === 5) s += 3; else if (lauf > 5) s++; } else { lauf = 1; alt = w; } }
      for (const muster of ['10111010000', '00001011101']) for (let i = t.indexOf(muster); i >= 0; i = t.indexOf(muster, i + 1)) s += 40; } };
    reihe((a, b) => m[a][b]); reihe((a, b) => m[b][a]);
    for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) { if (m[y][x]) dunkel++; if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) s += 3; }
    return s + Math.floor(Math.abs(dunkel * 20 - g * g * 10) / (g * g)) * 10;
  };
  let best = 0, bs = Infinity;
  for (let k = 0; k < 8; k++) { maskiere(k); format(k); const s = strafe(); if (s < bs) { bs = s; best = k; } maskiere(k); }
  maskiere(best); format(best);
  return m;
}

export function qrSvg(text) {
  const m = qrMatrix(text), g = m.length;
  let d = '';
  m.forEach((z, y) => { for (let x = 0; x < g; x++) if (z[x]) { let b = 1; while (z[x + b]) b++; d += `M${x + 4} ${y + 4}h${b}v1h-${b}z`; x += b; } });
  return `<svg viewBox="0 0 ${g + 8} ${g + 8}" shape-rendering="crispEdges" role="img" aria-label="QR-Code"><path fill="#fff" d="M0 0h${g + 8}v${g + 8}H0z"/><path fill="#11201f" d="${d}"/></svg>`;
}
