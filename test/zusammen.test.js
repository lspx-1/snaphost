/** Die Themen zusammen über MCP: nächster Schritt nach deploy, unbekannte Angaben, langer und misslungener Bau. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BASIS, bis, falschesDocker, seite, starte } from './hilfe.js';

const werkzeug = (s) => async (name, args = {}) => {
  const { result } = await (await fetch(`${BASIS}/mcp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  })).json();
  const text = result.content[0].text;
  if (result.isError) throw new Error(text);
  try { return JSON.parse(text); } catch { return text; }
};
const dienst = [{ path: 'package.json', content: '{"scripts":{"start":"node server.js"}}' }, { path: 'server.js', content: '//1' }];

describe('MCP als Ganzes', () => {
  let s, tool, docker;
  before(async () => {
    docker = await falschesDocker();
    s = await starte({ docker, env: { BUILD_WAIT_MS: '1500' } });
    tool = werkzeug(s);
  });
  after(async () => { await s.stoppe(); await docker.stoppe(); });

  test('deploy sagt, was als Nächstes kommt', async () => {
    assert.match((await tool('deploy', { html: seite('Lose'), slug: 'lose-seite' })).nextStep, /look_at_app.*lose auf der Startseite\.$/);
    await tool('organize_apps', { folders: [{ name: 'Spiele' }] });
    assert.match((await tool('deploy', { html: seite('Lose zwei'), slug: 'zweite-seite' })).nextStep, /look_at_app.*update_app.*Es gibt: Spiele\./);
    const drin = await tool('deploy', { html: seite('Ball'), slug: 'ball', folder: 'Spiele' });
    assert.equal(drin.folder, 'Spiele');
    for (const r of [drin, await tool('deploy', { html: seite('Lose neu'), slug: 'lose-seite' })]) {
      assert.match(r.nextStep, /look_at_app/);
      assert.doesNotMatch(r.nextStep, /Startseite/); // schon einsortiert, oder nur ein Update
    }
    assert.match((await tool('deploy', { from_app: 'ball' })).nextStep, /look_at_app/);
    assert.match(await tool('edit_files', { app: 'ball', edits: [{ path: 'neu.txt', content: 'x' }] }), /look_at_app/);
  });

  test('Probelauf in beiden Schreibweisen, Unbekanntes ändert nichts', async () => {
    const moves = [{ app: 'lose-seite', folder: 'Schule' }];
    const ordner = async () => (await tool('get_app', { app: 'lose-seite' })).folder;
    for (const probe of [{ dry_run: true }, { dryRun: true }]) {
      assert.equal((await tool('organize_apps', { moves, ...probe })).dryRun, true);
      assert.equal(await ordner(), null);
      assert.equal((await tool('sort_home', probe)).dryRun, true);
    }
    await assert.rejects(tool('organize_apps', { moves, nur_zeigen: true }), /kennt "nur_zeigen" nicht, es wurde nichts geändert\. Möglich sind: moves/);
    assert.equal(await ordner(), null);
    await tool('organize_apps', { moves, removeEmptyFolders: true });
    assert.equal(await ordner(), 'Schule');
    assert.ok(Array.isArray(await tool('list_apps', { random_string: 'x' }))); // manche Programme schicken das immer mit
    assert.equal((await tool('update_app', { app: 'lose-seite', dock: true })).dock, true); // reicht weiter wie bisher
  });

  test('Laufzeit: deploy sagt, wann die App weg ist und wie sie bleibt', async () => {
    const kurz = await tool('deploy', { html: seite('Kurz'), slug: 'kurz-da', ttl: '24h' });
    assert.match(kurz.nextStep, /läuft am \d+\.\d+\.\d{4}, \d\d:\d\d Uhr ab.*Nutzer.*ttl: "permanent"/);
    assert.doesNotMatch((await tool('deploy', { html: seite('Bleibt'), slug: 'bleibt-da', ttl: 'permanent' })).nextStep, /läuft am/);
  });

  test('list_apps eingrenzen, abgelaufene Apps stehen für sich', async () => {
    await tool('organize_apps', { moves: [{ app: 'kurz-da', folder: 'Spiele' }] });
    const slugs = async (args) => { const r = await tool('list_apps', args); return Array.isArray(r) ? r.map((a) => a.subdomain).sort() : r; };
    const alle = await slugs({});
    assert.ok(alle.includes('bleibt-da') && alle.length > 4);
    assert.deepEqual(await slugs({ query: 'BLEIBT' }), ['bleibt-da']);
    assert.ok((await slugs({ folder: 'spiele' })).includes('kurz-da'));
    assert.ok(!(await slugs({ folder: 'spiele' })).includes('bleibt-da') && (await slugs({ folder: '' })).includes('bleibt-da'));
    assert.match(await slugs({ query: 'gibtsnicht' }), /Keine der \d+ Apps passt/);

    const vorher = (await tool('list_folders')).folders.find((f) => f.name === 'Spiele');
    s.db.prepare("UPDATE apps SET expires_at = '2020-01-01T00:00:00.000Z' WHERE subdomain = 'kurz-da'").run();
    await bis(async () => (await s.app('kurz-da')).status === 'expired', 'abgelaufen');
    const nachher = await tool('list_folders');
    const spiele = nachher.folders.find((f) => f.name === 'Spiele');
    assert.deepEqual(nachher.expired, ['kurz-da']);
    assert.equal(spiele.count, vorher.count - 1);
    assert.ok(!spiele.apps.includes('kurz-da') && !nachher.home.includes('kurz-da'));
    assert.deepEqual(await slugs({ status: 'expired' }), ['kurz-da']);
    const erg = await tool('organize_apps', { moves: [{ app: 'kurz-da', folder: 'Schule' }] });
    assert.match(erg.hint, /„Abgelaufen“: kurz-da\. .*update_apps/);
    assert.equal((await tool('organize_apps', { moves: [{ app: 'bleibt-da', folder: 'Schule' }] })).hint, undefined);
  });

  test('server_status nennt angehaltene Apps, get_logs ohne Container ist ehrlich', async () => {
    await tool('stop_app', { app: 'bleibt-da' });
    assert.deepEqual((await tool('server_status')).stopped, ['bleibt-da']);
    await tool('deploy', { files: dienst, slug: 'ohne-kasten' });
    s.db.prepare("UPDATE apps SET container_id = NULL WHERE subdomain = 'ohne-kasten'").run();
    assert.match(await tool('get_logs', { app: 'ohne-kasten' }), /Kein Container vorhanden.*restart_app/);
    assert.match(await tool('get_logs', { app: 'ball' }), /Statische Seite/);
  });

  test('Langer Bau: Antwort mit Adresse, bevor die Verbindung abreißt', async () => {
    docker.bauzeit = 2500;
    const neu = await tool('deploy', { files: dienst, slug: 'langsam' });
    assert.equal(neu.building, true);
    assert.match(neu.url, /\/\/langsam\./);
    assert.match(neu.message, /'langsam' wird noch gebaut.*get_app/);
    const fertig = () => bis(async () => (await s.app('langsam')).status === 'running', 'fertig gebaut');
    await fertig();
    for (const [name, args] of [['deploy', { files: dienst, slug: 'langsam' }], ['rebuild_app', {}], ['rollback_app', {}]]) {
      assert.equal((await tool(name, name === 'deploy' ? args : { app: 'langsam' })).building, true, name);
      await fertig();
    }
    // Ohne early (Oberfläche, CLI, curl) wartet die Antwort wie bisher auf das Ende
    const r = await s.api('POST', '/apps/langsam/rebuild');
    assert.deepEqual([r.status, r.building, (await s.app('langsam')).status], [200, undefined, 'running']);
    docker.bauzeit = 0;
    await bis(() => !fs.readdirSync(path.join(s.dataDir, 'temp')).length, 'hochgeladene Dateien aufgeräumt');
  });

  test('Bau schlägt fehl: die Meldung nennt die angelegte App und den Weg', async () => {
    const ohneStart = [{ path: 'lies.txt', content: 'weder package.json noch Dockerfile' }];
    await assert.rejects(tool('deploy', { files: ohneStart, type: 'docker', title: 'Kaputter Dienst' }), /'kaputter-dienst' ist angelegt, startet aber nicht.*slug: "kaputter-dienst"/s);
    await assert.rejects(tool('deploy', { files: ohneStart, type: 'docker', slug: 'langsam' }), /ist gespeichert, startet aber nicht.*rollback_app/s);
    assert.equal((await tool('deploy', { files: dienst, slug: 'kaputter-dienst' })).version, 2);
    // Ein Fehler vor dem Bauen legt nichts an und verspricht nichts
    await assert.rejects(tool('deploy', { html: seite('x'), slug: 'a' }), (e) => !/angelegt/.test(e.message));
  });
});
