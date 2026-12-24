import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import AdmZip from 'adm-zip';
import { createApiClient } from '../src/mcp.js';
import { AM_STUECK_BYTES, inStuecken, STUECK_BYTES } from '../src/utils/stuecke.js';
import { BASIS, besuche, bis, seite, starte } from './hilfe.js';

const zip = (text, ballast = 0) => {
  const z = new AdmZip();
  z.addFile('index.html', Buffer.from(seite(text)));
  if (ballast) { z.addFile('gross.bin', crypto.randomBytes(ballast)); z.getEntry('gross.bin').header.method = 0; }
  return z.toBuffer();
};

describe('Hochladen in Stücken', () => {
  let s;
  const temp = () => fs.readdirSync(path.join(s.dataDir, 'temp'));
  const kopf = () => ({ Authorization: `Bearer ${s.key}` });
  const stueck = async (id, offset, body, headers = kopf()) => {
    const r = await fetch(`${BASIS}/api/uploads/${id}?offset=${offset}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', ...headers }, body });
    return { status: r.status, ...await r.json() };
  };
  before(async () => { s = await starte(); });
  after(async () => { await s.stoppe(); });

  test('setzt Stücke zusammen, neu und als nächste Version', async () => {
    for (const [text, version] of [['Eins', 1], ['Zwei', 2]]) {
      const datei = zip(text), halb = Math.floor(datei.length / 2);
      const { id, chunkBytes } = await s.api('POST', '/uploads', { name: 'teile.zip', size: datei.length });
      assert.equal(chunkBytes, STUECK_BYTES);
      assert.equal((await stueck(id, 0, datei.subarray(0, halb))).received, halb);
      const form = new FormData(); form.append('upload', id); form.append('slug', 'teile');
      assert.equal((await s.api('POST', '/deploy', form)).status, 409, 'noch nicht vollständig');
      assert.equal((await stueck(id, 0, datei.subarray(0, halb))).status, 409, 'dasselbe Stück noch einmal');
      assert.equal((await s.api('GET', `/uploads/${id}`)).received, halb);
      assert.equal((await stueck(id, halb, datei.subarray(halb))).received, datei.length);
      const r = version === 1 ? await s.api('POST', '/deploy', form) : await s.api('POST', '/apps/teile/deploy', form);
      assert.equal(r.version, version, r.error);
      assert.match((await besuche('teile')).text, new RegExp(text));
      assert.equal((await s.api('GET', `/uploads/${id}`)).status, 404, 'eine Kennung gilt einmal');
    }
    await bis(() => !temp().length, 'Reste gelöscht');
  });

  test('nimmt nichts Überzähliges, Fremdes oder Unbekanntes an', async () => {
    const { id } = await s.api('POST', '/uploads', { name: 'a.zip', size: 10 });
    assert.equal((await stueck(id, 0, Buffer.alloc(11))).status, 413);
    assert.equal((await s.api('GET', `/uploads/${id}`)).received, 0);
    assert.equal((await stueck(id, 'x', Buffer.alloc(3))).status, 409);
    assert.equal((await stueck(id, 0, Buffer.alloc(3), {})).status, 401);
    assert.equal((await stueck(id, 0, Buffer.alloc(3), { Cookie: s.cookie, Origin: 'http://boese.localhost' })).status, 403);
    assert.equal((await stueck('..%2F..%2Fsnaphost.db', 0, Buffer.alloc(3))).status, 404);
    for (const size of [0, -1, 1.5, '10', undefined]) assert.equal((await s.api('POST', '/uploads', { size })).status, 400);
    const form = new FormData(); form.append('upload', '../snaphost.db');
    assert.equal((await s.api('POST', '/deploy', form)).status, 404);
    await s.api('DELETE', `/uploads/${id}`);
    assert.equal((await s.api('GET', `/uploads/${id}`)).status, 404);
  });

  test('ein kaputtes ZIP legt nichts an und lässt nichts liegen', async () => {
    const muell = crypto.randomBytes(100);
    const { id } = await s.api('POST', '/uploads', { name: 'kaputt.zip', size: 100 });
    await stueck(id, 0, muell);
    const form = new FormData(); form.append('upload', id); form.append('slug', 'kaputt');
    assert.equal((await s.api('POST', '/deploy', form)).status, 400);
    assert.equal((await s.api('GET', '/apps/kaputt')).status, 404);
    await bis(() => !temp().length, 'Reste gelöscht');
  });

  test('CLI und MCP schicken große Dateien von selbst in Stücken, entpackt wird nebenher', async () => {
    const datei = zip('Riese', AM_STUECK_BYTES + 5e6);
    const form = new FormData(); form.append('file', new Blob([datei]), 'riese.zip'); form.append('slug', 'riese');
    let fertig = false, laengste = 0;
    const arbeit = createApiClient(BASIS, kopf())('POST', '/deploy', { form }).finally(() => { fertig = true; });
    while (!fertig) { const t = Date.now(); await besuche('teile'); laengste = Math.max(laengste, Date.now() - t); await new Promise((r) => setTimeout(r, 20)); }
    const r = await arbeit;
    assert.equal(form.get('file'), null);
    assert.equal(fs.statSync(s.pfad(r.app.id, 'content', 'gross.bin')).size, AM_STUECK_BYTES + 5e6);
    assert.match((await besuche('riese')).text, /Riese/);
    assert.ok(laengste < 1500, `andere Seiten warteten ${laengste} ms`);
    await bis(() => !temp().length, 'Reste gelöscht');
  });

  test('macht nach einem Aussetzer an der richtigen Stelle weiter', async () => {
    const groesse = AM_STUECK_BYTES + 10, da = [];
    let ausfall = 2;
    const form = new FormData(); form.append('file', new Blob([Buffer.alloc(groesse)]), 'x.zip');
    let received = 0;
    await inStuecken(form, async (method, pfad, { body }) => {
      if (method === 'POST') return { ok: true, status: 200, data: { id: 'abc', chunkBytes: STUECK_BYTES } };
      if (method === 'GET') return { ok: true, status: 200, data: { received } };
      const ab = Number(new URL(pfad, 'http://x').searchParams.get('offset'));
      assert.equal(ab, received); da.push(ab); received += body.size;
      if (ausfall-- > 0) throw new Error('Leitung weg'); // angekommen, aber die Antwort fehlt
      return { ok: true, status: 200, data: { received } };
    }, async () => {});
    assert.equal(received, groesse);
    assert.deepEqual(da, [0, STUECK_BYTES, 2 * STUECK_BYTES]);
    assert.equal(form.get('upload'), 'abc');
  });

  test('die Grenze lässt sich ändern und gilt für beide Wege', async () => {
    assert.equal((await s.api('GET', '/server/status')).upload.maxBytes, 1024 * 1048576);
    for (const uploadMb of [0, 9, 2001, '500', null, 10.5]) assert.equal((await s.api('PATCH', '/server/limits', { uploadMb })).status, 400);
    assert.equal((await s.api('PATCH', '/server/limits', { uploadMb: 10 })).upload.maxBytes, 10 * 1048576);
    assert.equal((await s.api('POST', '/uploads', { name: 'a.zip', size: 10 * 1048576 + 1 })).status, 413);
    const r = await s.deploy({ zip: Buffer.alloc(10 * 1048576 + 1), slug: 'zu-gross' });
    assert.equal(r.status, 413);
    assert.match(r.error, /höchstens 10 MB/);
    await s.api('PATCH', '/server/limits', { uploadMb: 2000 });
    assert.notEqual((await s.api('POST', '/uploads', { name: 'a.zip', size: 1500 * 1048576 })).status, 413);
  });
});
