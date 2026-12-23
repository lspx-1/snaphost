import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { BASIS, PORT, besuche, seite, starte } from './hilfe.js';

const HTML = { headers: { accept: 'text/html,*/*' } };

describe('Seite für nicht erreichbare Projekte', () => {
  let s;
  const setze = (slug, werte) => s.db.prepare(`UPDATE apps SET ${Object.keys(werte).map((k) => `${k} = ?`).join(', ')} WHERE subdomain = ?`).run(...Object.values(werte), slug);
  before(async () => {
    s = await starte();
    const form = new FormData();
    form.append('html', seite('Hallo')); form.append('slug', 'hallo');
    const r = await fetch(`${BASIS}/api/deploy`, { method: 'POST', headers: { Authorization: `Bearer ${s.key}` }, body: form });
    assert.equal(r.status < 300, true);
  });
  after(async () => { await s.stoppe(); });

  test('jeder Zustand hat seinen Code und seine Worte', async () => {
    const weg = await besuche('gibts-nicht', HTML);
    assert.equal(weg.status, 404);
    assert.match(weg.text, /Hier unten ist nichts/);
    for (const [status, code, text] of [['expired', 410, /Schon abgehoben/], ['stopped', 503, /Macht gerade Pause/], ['error', 500, /Hier klemmt was/], ['building', 503, /Gleich fertig/]]) {
      setze('hallo', { status, status_message: 'geheimer Grund /opt/snaphost' });
      const a = await besuche('hallo', HTML);
      assert.equal(a.status, code, status);
      assert.match(a.text, text);
      assert.ok(!a.text.includes('geheimer Grund'), 'Technisches bleibt in SnapHost');
      assert.ok(a.text.includes(`http://localhost:${PORT}/#/app/hallo`), 'Link führt in die Verwaltung');
    }
    setze('hallo', { status: 'running', status_message: null });
    assert.equal((await besuche('hallo', HTML)).status, 200);
  });

  test('eine App, die nicht antwortet, bekommt die Warteseite', async () => {
    setze('hallo', { type: 'docker', internal_host: '127.0.0.1', internal_port: 1 });
    const a = await besuche('hallo', HTML);
    assert.equal(a.status, 503);
    assert.match(a.text, /Keine Antwort/);
    setze('hallo', { status: 'building', container_id: 'alt' });
    assert.match((await besuche('hallo', HTML)).text, /Gleich fertig/);
    setze('hallo', { type: 'static', status: 'running', container_id: null });
  });

  test('ohne Passwort kommt die Seite samt Nachfrage des Browsers', async () => {
    setze('hallo', { password: 'geheim' });
    const r = await fetch(`http://127.0.0.1:${PORT}/`, { headers: { accept: 'text/html' } }).catch(() => null);
    assert.ok(r);
    const a = await besuche('hallo', HTML);
    assert.equal(a.status, 401);
    assert.match(a.text, /Nur mit Passwort/);
    setze('hallo', { password: null });
  });

  test('Programme bekommen kurzen Text, fremde Namen werden nicht zu HTML', async () => {
    const kurz = await besuche('gibts-nicht');
    assert.equal(kurz.status, 404);
    assert.ok(kurz.text.length < 200 && !kurz.text.includes('<'));
    const boese = await besuche('"><img src=x onerror=alert(1)>', HTML);
    assert.equal(boese.status, 404);
    assert.ok(!boese.text.includes('<img src=x'));
  });
});
