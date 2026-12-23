import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { imageInfo } from '../src/utils/image.js';
import { BASIS, starte } from './hilfe.js';

const bilder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/bilder');
const WEBP = fs.readFileSync(path.join(bilder, 'wand-hell.webp'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.concat([Buffer.from('ffd8ffe000104a46494600010100000100010000ffc0001108012c019003012200021101031101', 'hex'), Buffer.alloc(40)]);
const box = (typ, ...teile) => { const b = Buffer.concat(teile), k = Buffer.alloc(8); k.writeUInt32BE(b.length + 8); k.write(typ, 4, 'latin1'); return Buffer.concat([k, b]); };
const zahl = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32BE(x, i * 4)); return b; };
const AVIF = Buffer.concat([box('ftyp', Buffer.from('avif'), zahl(0), Buffer.from('avifmif1')), box('meta', zahl(0), box('ispe', zahl(0, 640, 480)))]);
const BOESE = {
  svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  html: Buffer.from('<!doctype html><script>alert(document.cookie)</script><p>' + 'x'.repeat(60)),
  gif: Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(60)]),
  mp4: Buffer.concat([box('ftyp', Buffer.from('isom'), zahl(0), Buffer.from('mp42')), Buffer.alloc(60)]),
  'halbes JPEG': Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(60)]),
  leer: Buffer.alloc(0)
};

test('Bildart kommt aus dem Inhalt', () => {
  assert.deepEqual(imageInfo(PNG), { ext: 'png', type: 'image/png', width: 1, height: 1 });
  assert.deepEqual(imageInfo(JPEG), { ext: 'jpg', type: 'image/jpeg', width: 400, height: 300 });
  assert.deepEqual(imageInfo(WEBP), { ext: 'webp', type: 'image/webp', width: 1920, height: 1200 });
  assert.deepEqual(imageInfo(AVIF), { ext: 'avif', type: 'image/avif', width: 640, height: 480 });
  for (const [n, b] of Object.entries(BOESE)) assert.equal(imageInfo(b), null, n);
  for (const b of [PNG, JPEG, WEBP, AVIF]) for (let i = 0; i < Math.min(80, b.length); i++) imageInfo(b.subarray(0, i)); // abgeschnitten: nie ein Absturz
});

describe('Hintergründe', () => {
  let s;
  const lade = (felder, opt) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(felder)) Buffer.isBuffer(v) ? f.append(k, new Blob([v], { type: 'image/svg+xml' }), '../../boese.svg') : f.append(k, v);
    return s.api('POST', '/wallpapers', f, opt);
  };
  const dateien = () => fs.existsSync(path.join(s.dataDir, 'waende')) ? fs.readdirSync(path.join(s.dataDir, 'waende')) : [];
  before(async () => { s = await starte(); });
  after(() => s.stoppe());

  test('am Anfang Schnee, die Liste zeigt nur, was wirklich da ist', async () => {
    const { wallpapers, current, limits } = await s.api('GET', '/wallpapers');
    assert.deepEqual([current.hell.id, current.dunkel.id, current.mode, current.rev], ['schnee-hell', 'schnee-dunkel', null, 0]);
    assert.deepEqual(limits, { own: 20, bytes: 25 * 1024 * 1024 });
    for (const id of ['schwarz', 'schnee-hell', 'schnee-dunkel']) assert.ok(wallpapers.some((w) => w.id === id), id);
    for (const w of wallpapers) for (const u of [w.wide, w.tall, w.thumb].filter(Boolean)) {
      const r = await fetch(BASIS + u);
      assert.equal(r.status, 200, u);
      assert.match(r.headers.get('content-type'), /^image\/(avif|webp)$/, u);
      assert.match(r.headers.get('cache-control'), /max-age=31536000, immutable/, u);
      await r.arrayBuffer();
    }
  });

  test('Wahl gilt überall, Hell und Dunkel getrennt', async () => {
    const vorher = (await s.api('GET', '/home')).kopf.get('etag');
    let r = await s.api('PATCH', '/wallpapers', { dunkel: { id: 'schwarz' }, mode: 'dunkel' });
    assert.deepEqual([r.current.dunkel.id, r.current.hell.id, r.current.mode, r.current.rev], ['schwarz', 'schnee-hell', 'dunkel', 1]);
    const heim = await s.api('GET', '/home');
    assert.equal(heim.wallpaper.dunkel.id, 'schwarz');
    assert.notEqual(heim.kopf.get('etag'), vorher, 'andere Geräte merken die Änderung');
    for (const [body, status] of [[{ hell: { id: 'schwarz' } }, 400], [{ dunkel: { id: 'schnee-hell' } }, 400], [{ dunkel: { id: '../../etc' } }, 404], [{ dunkel: null }, 404],
      [{ dunkel: { id: 'schwarz', dim: 200 } }, 400], [{ dunkel: { id: 'schwarz', dim: '1' } }, 400], [{ mode: 'bunt' }, 400], [[], 400]]) {
      assert.equal((await s.api('PATCH', '/wallpapers', body)).status, status, JSON.stringify(body));
    }
    assert.equal((await s.api('GET', '/wallpapers')).current.rev, 1, 'Fehler ändern nichts');
  });

  test('eigenes Bild: hochladen, wählen, abdunkeln, löschen', async () => {
    const r = await lade({ bild: PNG, hoch: JPEG, kachel: WEBP, name: 'Mein <b>Bild</b>', low: '0.2', high: '0.9', color: '#AABBCC' });
    assert.equal(r.status, 201);
    const w = r.wallpaper;
    assert.match(w.id, /^w_[0-9a-f]{16}$/);
    assert.deepEqual([w.kind, w.low, w.high, w.color, w.name], ['own', 0.2, 0.9, '#aabbcc', 'Mein <b>Bild</b>']);
    assert.deepEqual(dateien().sort(), [`${w.id}-bild.png`, `${w.id}-hoch.jpg`, `${w.id}-kachel.webp`], 'Namen und Endungen vom Server');

    const bild = await fetch(BASIS + w.wide, { headers: { Cookie: s.cookie } });
    assert.equal(bild.status, 200);
    assert.equal(bild.headers.get('content-type'), 'image/png');
    assert.equal(bild.headers.get('x-content-type-options'), 'nosniff');
    assert.match(bild.headers.get('content-security-policy'), /sandbox/);
    assert.match(bild.headers.get('cache-control'), /^private, .*immutable/);
    assert.deepEqual(Buffer.from(await bild.arrayBuffer()), PNG);
    assert.equal((await fetch(BASIS + w.wide)).status, 401, 'nur angemeldet');

    await s.api('PATCH', '/wallpapers', { hell: { id: w.id, dim: 30 }, dunkel: { id: w.id, dim: 55 } });
    let { current, wallpapers } = await s.api('GET', '/wallpapers');
    assert.deepEqual([current.hell.dim, current.dunkel.dim], [30, 55]);
    assert.deepEqual(wallpapers.find((x) => x.id === w.id).dims, { hell: 30, dunkel: 55 });

    for (const p of [`/wallpapers/${w.id}/..%2f..%2fsnaphost.db`, '/wallpapers/..%2f..%2fsnaphost.db/bild', `/wallpapers/${w.id}/files`, `/wallpapers/${w.id}/__proto__`, '/wallpapers/w_0/bild']) {
      assert.equal((await s.api('GET', p)).status, 404, p);
    }
    const weg = await s.api('DELETE', `/wallpapers/${w.id}`);
    assert.deepEqual([weg.current.hell.id, weg.current.dunkel.id], ['schnee-hell', 'schnee-dunkel']);
    assert.deepEqual(dateien(), []);
    assert.equal((await s.api('DELETE', `/wallpapers/${w.id}`)).status, 404);
  });

  test('nur echte Bilder, nicht zu groß, höchstens 20', async () => {
    for (const [n, b] of Object.entries(BOESE)) assert.equal((await lade({ bild: b })).status, 415, n);
    assert.equal((await lade({ bild: PNG, hoch: BOESE.svg })).status, 415);
    assert.equal((await lade({ name: 'ohne Bild' })).status, 400);
    assert.equal((await lade({ bild: PNG, anderes: PNG })).status, 400);
    assert.equal((await lade({ bild: PNG, low: 'viel' })).status, 400);
    const riese = Buffer.from(PNG); riese.writeUInt32BE(60000, 16);
    assert.equal((await lade({ bild: riese })).status, 400, 'Bildbombe');
    const zuGross = await lade({ bild: Buffer.concat([PNG, Buffer.alloc(25 * 1024 * 1024)]) });
    assert.equal(zuGross.status, 413);
    assert.match(zuGross.error, /25 MB/);
    assert.equal((await lade({ bild: Buffer.concat([PNG, Buffer.alloc(14e6)]), hoch: Buffer.concat([PNG, Buffer.alloc(14e6)]) })).status, 413, 'zusammen zu groß');
    assert.deepEqual(dateien(), [], 'nichts bleibt liegen');

    const alle = await Promise.all(Array.from({ length: 24 }, () => lade({ bild: PNG })));
    assert.equal(alle.filter((r) => r.status === 201).length, 20);
    assert.equal(alle.filter((r) => r.status === 409).length, 4);
    assert.equal(dateien().length, 20);
  });

  test('ohne Anmeldung und von fremder Seite geht nichts', async () => {
    const fremd = { headers: { Origin: 'http://boese.localhost:4351' } };
    assert.equal((await s.api('PATCH', '/wallpapers', { dunkel: { id: 'schwarz' } }, fremd)).status, 403);
    assert.equal((await lade({ bild: PNG }, fremd)).status, 403);
    assert.equal((await s.api('DELETE', '/wallpapers/w_1', undefined, fremd)).status, 403);
    for (const m of ['GET', 'PATCH', 'POST']) assert.equal((await fetch(`${BASIS}/api/wallpapers`, { method: m })).status, 401, m);
  });
});
