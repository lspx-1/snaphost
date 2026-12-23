/**
 * Type and size of a PNG, JPEG, WebP or AVIF, read from the content. Anything else (SVG, HTML, GIF …) gives null.
 * Only the header is read, the picture itself is never decoded on the server.
 */
export function imageInfo(b) {
  if (!Buffer.isBuffer(b) || b.length < 32) return null;
  const is = (at, text) => b.toString('latin1', at, at + text.length) === text;
  try {
    if (is(0, '\x89PNG\r\n\x1a\n') && is(12, 'IHDR')) return { ext: 'png', type: 'image/png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpeg(b);
    if (is(0, 'RIFF') && is(8, 'WEBP')) return webp(b, is);
    if (is(4, 'ftyp')) return avif(b);
  } catch (_) { /* cut off in the middle of a header */ }
  return null;
}

function jpeg(b) {
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; } // fill byte
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { ext: 'jpg', type: 'image/jpeg', width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
    if (marker === 0xda || marker === 0xd9) return null; // picture data without a size
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

function webp(b, is) {
  const out = (width, height) => ({ ext: 'webp', type: 'image/webp', width, height });
  if (is(12, 'VP8X')) return out(b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1);
  if (is(12, 'VP8L') && b[20] === 0x2f) { const v = b.readUInt32LE(21); return out((v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1); }
  if (is(12, 'VP8 ') && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return out(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
  return null;
}

function avif(b) {
  const end = b.readUInt32BE(0);
  if (end < 16 || end > 512 || end > b.length) return null;
  const brands = [b.toString('latin1', 8, 12)];
  for (let i = 16; i + 4 <= end; i += 4) brands.push(b.toString('latin1', i, i + 4));
  if (!brands.includes('avif')) return null;
  // Size box of the largest item (a grid lists its tiles too)
  const head = b.subarray(0, 65536);
  let best = null;
  for (let i = head.indexOf('ispe'); i > 0; i = head.indexOf('ispe', i + 4)) {
    const width = b.readUInt32BE(i + 8), height = b.readUInt32BE(i + 12);
    if (!best || width * height > best.width * best.height) best = { ext: 'avif', type: 'image/avif', width, height };
  }
  return best;
}
