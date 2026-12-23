// Ganze Ordner im Browser zu einer ZIP packen (Ablage im Format, das jeder Entpacker liest).
// ordnerAusEingabe(files) / ordnerAusAblage(dataTransfer) → {name, dateien:[{pfad, file}], ausgelassen:[…]}
// packe(dateien, fortschritt) → Blob

const WEG = new Set(['node_modules', '.git', '.DS_Store', 'Thumbs.db', '.next', '.nuxt', '.cache', 'dist.zip', 'bundle.zip', 'deploy.zip']);
const istWeg = n => WEG.has(n) || (/^\.env(\.|$)/.test(n) && n !== '.env.example');

export function ordnerAusEingabe(files) {
  const dateien = [], aus = new Set();
  let name = '';
  for (const file of files) {
    const teile = (file.webkitRelativePath || file.name).split('/');
    if (teile.length > 1) name = teile.shift();
    const weg = teile.find(istWeg);
    if (weg) aus.add(weg); else dateien.push({ pfad: teile.join('/'), file });
  }
  return { name, dateien, ausgelassen: [...aus] };
}

// Muss noch im drop-Ereignis aufgerufen werden (danach sind die Einträge leer). null = kein Ordner dabei.
export function ordnerAusAblage(dt) {
  const eintraege = [...dt?.items || []].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!eintraege.length || (eintraege.length === 1 && eintraege[0].isFile)) return null;
  const einzeln = eintraege.length === 1, dateien = [], aus = new Set();
  const lies = async (e, vor) => {
    if (istWeg(e.name)) { aus.add(e.name); return; }
    if (e.isFile) { dateien.push({ pfad: vor + e.name, file: await new Promise((ja, nein) => e.file(ja, nein)) }); return; }
    const l = e.createReader();
    for (;;) { // liefert höchstens 100 Einträge je Aufruf
      const teil = await new Promise((ja, nein) => l.readEntries(ja, nein));
      if (!teil.length) break;
      for (const x of teil) await lies(x, vor + e.name + '/');
    }
  };
  return (async () => {
    for (const e of eintraege) await lies(e, '');
    if (einzeln) for (const d of dateien) d.pfad = d.pfad.slice(eintraege[0].name.length + 1);
    return { name: einzeln ? eintraege[0].name : '', dateien, ausgelassen: [...aus] };
  })();
}

// Wie das CLI: Liegt eine fertig gebaute Seite in dist/, build/ oder out/, gehört nur die hoch. Server-Projekte (start-Skript) bleiben ganz.
export async function waehleInhalt(o) {
  const hat = p => o.dateien.some(d => d.pfad === p), finde = p => o.dateien.find(d => d.pfad === p);
  if (hat('Dockerfile') || hat('server.js')) return o;
  try { if (JSON.parse(await finde('package.json').file.text()).scripts?.start) return o; } catch { /* keine package.json */ }
  for (const u of ['dist', 'build', 'out']) if (hat(u + '/index.html'))
    return { ...o, unter: u, dateien: o.dateien.filter(d => d.pfad.startsWith(u + '/')).map(d => ({ ...d, pfad: d.pfad.slice(u.length + 1) })) };
  return o;
}

const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xedb88320 : n >>> 1; return n; });
const crc32 = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
const FERTIG = /\.(png|jpe?g|gif|webp|avif|mp[34]|m4[av]|webm|ogg|woff2?|zip|gz|br|glb)$/i; // schon gepackt, nicht noch einmal

export async function packe(dateien, fortschritt) {
  const teile = [], verz = [], enc = new TextEncoder();
  let ort = 0, i = 0;
  const kopf = (n, felder) => { const v = new DataView(new ArrayBuffer(n)); let p = 0; for (const [w, b] of felder) { b === 4 ? v.setUint32(p, w, true) : v.setUint16(p, w, true); p += b; } return new Uint8Array(v.buffer); };
  const heute = new Date(), zeit = heute.getHours() << 11 | heute.getMinutes() << 5 | heute.getSeconds() >> 1, tag = heute.getFullYear() - 1980 << 9 | heute.getMonth() + 1 << 5 | heute.getDate();
  for (const { pfad, file } of dateien) {
    const roh = new Uint8Array(await file.arrayBuffer()), name = enc.encode(pfad), crc = crc32(roh);
    let daten = roh, art = 0;
    if (roh.length > 64 && !FERTIG.test(pfad) && self.CompressionStream) {
      const klein = new Uint8Array(await new Response(new Blob([roh]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
      if (klein.length < roh.length) { daten = klein; art = 8; }
    }
    const gemein = [[20, 2], [0x800, 2], [art, 2], [zeit, 2], [tag, 2], [crc, 4], [daten.length, 4], [roh.length, 4], [name.length, 2], [0, 2]];
    teile.push(kopf(30, [[0x04034b50, 4], ...gemein]), name, daten);
    verz.push(kopf(46, [[0x02014b50, 4], [20, 2], ...gemein, [0, 2], [0, 2], [0, 2], [0, 4], [ort, 4]]), name);
    ort += 30 + name.length + daten.length;
    fortschritt?.(++i / dateien.length);
  }
  const vl = verz.reduce((s, x) => s + x.length, 0);
  teile.push(...verz, kopf(22, [[0x06054b50, 4], [0, 2], [0, 2], [dateien.length, 2], [dateien.length, 2], [vl, 4], [ort, 4], [0, 2]]));
  return new Blob(teile, { type: 'application/zip' });
}
