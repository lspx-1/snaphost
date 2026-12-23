import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
import { createApiClient, createMcpServer } from '../src/mcp.js';
import { BASIS, besuche, bis, falschesDocker, neuerOrdner, seite, starte, warte } from './hilfe.js';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const zip = (dateien) => {
  const z = new AdmZip();
  for (const [name, inhalt] of Object.entries(dateien)) z.addFile(name, Buffer.from(inhalt));
  return z.toBuffer();
};
const SERVER_APP = { 'package.json': '{"name":"x","scripts":{"start":"node server.js"}}', 'server.js': '1' };
const DOKUMENT = { 'sec-fetch-dest': 'document', accept: 'text/html', 'user-agent': 'Mozilla/5.0' };
const heute = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(Date.now());
const mcpFuer = (s) => {
  const server = createMcpServer({ api: createApiClient(BASIS, { Authorization: `Bearer ${s.key}` }) });
  return async (name, args) => {
    const { result } = await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args || {} } });
    return { text: result.content[0].text, fehler: !!result.isError };
  };
};

// ---------------------------------------------------------------------------
describe('Besucherzahlen', () => {
  let s;
  before(async () => { s = await starte({ env: { STATS_FLUSH_MS: '100' } }); });
  after(async () => { await s.stoppe(); });

  test('zählt Seiten, nicht Dateien, Bots, Vorabladen oder Fehlerseiten', async () => {
    const { id } = await s.deploy({ zip: zip({ 'index.html': seite('Zählen'), 'bild.png': 'x' }), slug: 'zaehlen' });
    await s.deploy({ html: seite('Leer'), slug: 'niemand-da' });
    for (let i = 0; i < 3; i++) assert.equal((await besuche('zaehlen', { headers: DOKUMENT })).status, 200);
    await besuche('zaehlen', { headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': 'Mozilla/5.0 (alt)' } }); // alter Browser
    await besuche('zaehlen', { headers: { ...DOKUMENT, 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'cross-site' } }); // fremde Seite baut es ein
    // zählt alles nicht
    await besuche('zaehlen', { headers: { ...DOKUMENT, 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-site' } });
    await besuche('zaehlen', { pfad: '/bild.png', headers: { ...DOKUMENT, 'sec-fetch-dest': 'image' } });
    await besuche('zaehlen', { headers: { ...DOKUMENT, 'sec-purpose': 'prefetch' } });
    await besuche('zaehlen', { headers: { ...DOKUMENT, 'user-agent': 'Googlebot/2.1' } });
    await besuche('zaehlen', { pfad: '/.env', headers: DOKUMENT });
    await besuche('zaehlen'); // kein Browser
    await besuche('gibts-nicht', { headers: DOKUMENT });

    const r = await s.api('GET', '/apps/zaehlen/stats');
    assert.equal(r.today, 5);
    assert.equal(r.total, 5);
    assert.equal(r.days.length, 30);
    assert.deepEqual(r.days.at(-1), { day: heute(), views: 5 });
    assert.equal(r.since, heute());
    const alle = await s.api('GET', '/stats?days=7');
    assert.equal(alle.days.length, 7);
    assert.equal(alle.total, 5);
    assert.deepEqual(alle.apps.map((a) => [a.subdomain, a.views]), [['zaehlen', 5], ['niemand-da', 0]]);
    assert.deepEqual(s.db.prepare('PRAGMA table_info(visits_daily)').all().map((c) => c.name), ['app_id', 'day', 'views'], 'nichts Persönliches');
    assert.equal((await s.api('GET', '/stats?days=0')).status, 400);
    assert.equal((await fetch(`${BASIS}/api/stats`)).status, 401);

    const ruf = mcpFuer(s);
    const t = JSON.parse((await ruf('get_stats', {})).text);
    assert.equal(t.apps.length, 1);
    assert.equal(t.notVisited, 1);
    assert.match((await ruf('get_stats', { app: 'zaehlen', days: 30 })).text, new RegExp(`${heute()}: 5`));

    // Endgültig gelöscht: auch die Zahlen sind weg
    await s.api('DELETE', '/apps/zaehlen?permanent=1');
    assert.equal(s.db.prepare('SELECT COUNT(*) n FROM visits_daily WHERE app_id = ?').get(id).n, 0);
  });

  test('beim Beenden wird gesichert, nach etwa einem Jahr gelöscht', () => {
    const dataDir = neuerOrdner();
    const skript = `
      import { EventEmitter } from 'node:events';
      const { db, appDb } = await import(${JSON.stringify(new URL('../src/db.js', import.meta.url).href)});
      const { besuche, tag } = await import(${JSON.stringify(new URL('../src/services/besuche.js', import.meta.url).href)});
      appDb.createApp({ id: 'app_1', subdomain: 'eins', type: 'static' });
      const rein = db.prepare('INSERT INTO visits_daily VALUES (?, ?, 1)');
      rein.run('app_1', tag(400)); rein.run('app_1', tag(360)); rein.run('app_weg', tag(1));
      besuche.start();
      const res = Object.assign(new EventEmitter(), { statusCode: 200, getHeader: () => 'text/html' });
      besuche.zaehle({ method: 'GET', headers: { 'sec-fetch-dest': 'document' } }, res, 'app_1');
      res.emit('finish');
      process.exit(0);`;
    const lauf = spawnSync(process.execPath, ['--input-type=module', '-e', skript], { cwd: dataDir, env: { ...process.env, DATA_DIR: dataDir }, encoding: 'utf8' });
    assert.equal(lauf.status, 0, lauf.stderr);
    const db = new DatabaseSync(path.join(dataDir, 'snaphost.db'));
    const zeilen = db.prepare('SELECT * FROM visits_daily ORDER BY day').all();
    db.close();
    assert.equal(zeilen.length, 2);
    assert.deepEqual({ ...zeilen[1] }, { app_id: 'app_1', day: heute(), views: 1 });
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
});

// ---------------------------------------------------------------------------
describe('Zustand', () => {
  let s, docker;
  before(async () => {
    docker = await falschesDocker();
    s = await starte({ docker, env: { HEALTH_INTERVAL_MS: '150', HEALTH_RETRY_MS: '100', HEALTH_TIMEOUT_MS: '150' } });
  });
  after(async () => { await s.stoppe(); await docker.stoppe(); });
  const containerVon = (id) => [...docker.container.values()].find((c) => c.name === `snaphost-app-${id}`);
  const problem = async (slug) => (await s.app(slug)).problem;

  test('findet stumme und abgestürzte Apps, greift nicht ein und zählt nicht als Besuch', async () => {
    const a = await s.deploy({ zip: zip(SERVER_APP), slug: 'stumme-app', title: 'Stumm' });
    const b = await s.deploy({ zip: zip(SERVER_APP), slug: 'tote-app' });
    const c = await s.deploy({ zip: zip(SERVER_APP), slug: 'gute-app' });
    await s.deploy({ zip: zip(SERVER_APP), slug: 'ruhende-app' });
    await s.api('POST', '/apps/ruhende-app/stop');
    await warte(700);
    for (const slug of ['stumme-app', 'tote-app', 'gute-app', 'ruhende-app']) assert.equal(await problem(slug), null, slug);

    containerVon(a.id).stumm = true;
    const tot = containerVon(b.id);
    tot.server.closeAllConnections();
    await new Promise((r) => tot.server.close(r));
    tot.server = null;
    tot.state = { OOMKilled: true, ExitCode: 137 };
    const schritte = docker.protokoll.length;
    await bis(() => problem('stumme-app'), 'stumme App');
    await bis(() => problem('tote-app'), 'tote App');
    assert.equal((await problem('stumme-app')).kind, 'silent');
    assert.match((await problem('stumme-app')).reason, /antwortet aber nicht/);
    assert.equal((await problem('tote-app')).kind, 'crashed');
    assert.match((await problem('tote-app')).reason, /Arbeitsspeicher ausgegangen \(höchstens 512 MB\)/);
    assert.equal(await problem('gute-app'), null);
    assert.equal(await problem('ruhende-app'), null, 'angehalten ist nicht kaputt');
    assert.deepEqual(docker.protokoll.slice(schritte), [], 'kein automatisches Eingreifen');
    assert.equal((await s.app('gute-app')).last_hit_at, null, 'kein Besuch');
    assert.equal((await s.api('GET', '/stats')).total, 0);
    const heim = await s.api('GET', '/home');
    assert.equal(heim.apps.filter((x) => x.problem).length, 2);

    const st = await s.api('GET', '/server/status');
    assert.ok(st.disk.freeBytes > 0 && st.disk.freeBytes <= st.disk.totalBytes);
    assert.ok(st.memory.freeBytes > 0 && st.memory.freeBytes <= st.memory.totalBytes);
    assert.equal(st.docker.ok, true);
    assert.deepEqual([st.apps.total, st.apps.online, st.apps.broken, st.apps.stopped], [4, 1, 2, 1]);
    assert.deepEqual(st.broken.map((x) => x.subdomain).sort(), ['stumme-app', 'tote-app']);
    const text = (await mcpFuer(s)('server_status', {})).text;
    assert.match(text, /frei von/);
    assert.match(text, /Arbeitsspeicher ausgegangen/);

    // Neustart: sofort kein Zeichen mehr, und es bleibt weg
    containerVon(a.id).stumm = false;
    await s.api('POST', '/apps/stumme-app/restart');
    assert.equal(await problem('stumme-app'), null);
    await s.api('POST', '/apps/tote-app/restart');
    await warte(600);
    assert.equal(await problem('tote-app'), null);

    // Fehlerseite auf der Startseite, geht von allein wieder weg
    containerVon(c.id).code = 503;
    await bis(() => problem('gute-app'), 'Fehler 503');
    assert.match((await problem('gute-app')).reason, /Fehler 503/);
    containerVon(c.id).code = 404;
    await bis(async () => !(await problem('gute-app')), '404 ist eine Antwort');
  });

  test('bald ablaufende und größte Apps', async () => {
    await s.deploy({ html: seite('Bald'), slug: 'bald-weg', ttl: '24h' });
    await s.deploy({ html: seite('Später'), slug: 'spaeter-weg', ttl: '30d' });
    const st = await s.api('GET', '/server/status');
    assert.deepEqual(st.expiringSoon.map((x) => x.subdomain), ['bald-weg']);
    assert.ok(st.biggest.length && st.biggest.every((x, i, l) => !i || l[i - 1].sizeBytes >= x.sizeBytes));
  });
});

// ---------------------------------------------------------------------------
describe('Datensicherungen', () => {
  let s, docker, ruf;
  before(async () => {
    docker = await falschesDocker();
    s = await starte({ docker, env: { RESTORE_WATCH_MS: '300', BACKUP_KEEP_FREE_MB: '1' } });
    ruf = mcpFuer(s);
  });
  after(async () => { await s.stoppe(); await docker.stoppe(); });

  const neu = async (slug) => (await s.deploy({ zip: zip(SERVER_APP), slug })).id;
  const update = (slug, text = '2') => s.deploy({ zip: zip({ ...SERVER_APP, 'server.js': text }), slug });
  const schreibe = (id, name, inhalt) => { fs.mkdirSync(path.dirname(s.pfad(id, 'data', name)), { recursive: true }); fs.writeFileSync(s.pfad(id, 'data', name), inhalt); };
  const lies = (id, name) => fs.readFileSync(s.pfad(id, 'data', name), 'utf8');
  const sicherungen = async (slug) => (await s.api('GET', `/apps/${slug}/backups`)).backups;
  const reste = (id) => fs.readdirSync(s.pfad(id, 'sicherungen')).filter((n) => !n.startsWith('sich_'));

  test('SQLite mitten im Betrieb (WAL), danach zurückholen', async () => {
    const id = await neu('wal-app');
    const db = new DatabaseSync(s.pfad(id, 'data', 'spiel.daten')); // die Endung ist egal
    db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE punkte (name TEXT, wert INT); INSERT INTO punkte VALUES ('a', 1), ('b', 2)");
    schreibe(id, 'bilder/eins.txt', 'Bild');
    fs.mkdirSync(s.pfad(id, 'data', 'leer'));
    assert.ok(fs.statSync(s.pfad(id, 'data', 'spiel.daten-wal')).size > 0, 'alles steht noch im WAL');

    const r = await s.api('POST', '/apps/wal-app/backups', { note: 'Vor dem Umbau' });
    assert.equal(r.status, 201, r.error);
    assert.equal(r.backup.kind, 'manual');
    assert.equal(r.backup.note, 'Vor dem Umbau');
    assert.equal(r.backup.warning, undefined);
    const ort = s.pfad(id, 'sicherungen', r.backup.id, 'data');
    assert.deepEqual(fs.readdirSync(ort).sort(), ['bilder', 'leer', 'spiel.daten'], 'eine fertige Datenbank ohne WAL');
    const kopie = new DatabaseSync(path.join(ort, 'spiel.daten'), { readOnly: true });
    assert.equal(kopie.prepare('SELECT SUM(wert) w FROM punkte').get().w, 3);
    kopie.close();
    db.exec('DELETE FROM punkte'); // läuft weiter und wurde nicht gestört
    db.close();
    schreibe(id, 'bilder/eins.txt', 'Neues Bild');
    schreibe(id, 'zwei.txt', 'kam danach');

    docker.protokoll.length = 0;
    const z = await s.api('POST', `/apps/wal-app/backups/${r.backup.id}/restore`);
    assert.equal(z.status, 200, z.error);
    assert.deepEqual(docker.protokoll, [`stop snaphost-app-${id}`, `restart snaphost-app-${id}`], 'erst anhalten, dann starten');
    const da = new DatabaseSync(s.pfad(id, 'data', 'spiel.daten'));
    assert.equal(da.prepare('SELECT COUNT(*) n FROM punkte').get().n, 2);
    da.close();
    assert.equal(lies(id, 'bilder/eins.txt'), 'Bild');
    assert.ok(!fs.existsSync(s.pfad(id, 'data', 'zwei.txt')));
    assert.equal((await besuche('wal-app')).status, 200);

    // Der Stand davor ist selbst eine Sicherung und kommt genauso zurück
    const [vorher, erste] = await sicherungen('wal-app');
    assert.equal(vorher.reason, 'Vor dem Zurückholen');
    assert.equal(vorher.id, z.previous.id);
    assert.equal(erste.id, r.backup.id);
    assert.match((await ruf('restore_backup', { app: 'wal-app', backup: vorher.id })).text, /wieder auf dem Stand/);
    assert.equal(lies(id, 'zwei.txt'), 'kam danach');
    assert.deepEqual(reste(id), []);
  });

  test('startet die App mit der Sicherung nicht, kommt der alte Stand zurück', async () => {
    const id = await neu('heikle-app');
    schreibe(id, 'stand.txt', 'gift');
    const { backup } = await s.api('POST', '/apps/heikle-app/backups', {});
    schreibe(id, 'stand.txt', 'gut');
    docker.beimStart = () => lies(id, 'stand.txt') !== 'gift';
    const r = await s.api('POST', `/apps/heikle-app/backups/${backup.id}/restore`);
    docker.beimStart = null;
    assert.equal(r.status, 409);
    assert.match(r.error, /bisherigen Daten wieder da und die App läuft wie vorher/);
    assert.equal(lies(id, 'stand.txt'), 'gut');
    assert.equal((await besuche('heikle-app')).status, 200);
    assert.deepEqual((await sicherungen('heikle-app')).map((b) => b.id), [backup.id], 'die Sicherung selbst bleibt');
    assert.deepEqual(reste(id), []);
    // Stürzt sie ab und lässt sich dann nicht einmal anhalten: der bisherige Stand geht als Sicherung in die Liste
    docker.beimStart = (c) => { c.state = { Restarting: true }; docker.stopKaputt = true; return false; };
    const klemmt = await s.api('POST', `/apps/heikle-app/backups/${backup.id}/restore`);
    docker.beimStart = null;
    assert.equal(klemmt.status, 503);
    const gerettet = (await sicherungen('heikle-app'))[0];
    assert.ok(klemmt.error.includes(gerettet.id), klemmt.error);
    // Docker klemmt schon vorher: gar nichts ändert sich
    assert.match((await s.api('POST', `/apps/heikle-app/backups/${gerettet.id}/restore`)).error, /nichts geändert/);
    assert.match((await s.api('DELETE', '/apps/heikle-app/data')).error, /nichts geändert/);
    assert.equal(lies(id, 'stand.txt'), 'gift');
    docker.stopKaputt = false;
    assert.equal((await s.api('POST', `/apps/heikle-app/backups/${gerettet.id}/restore`)).status, 200);
    assert.equal(lies(id, 'stand.txt'), 'gut');
    assert.deepEqual(reste(id), []);
    // Beschädigte und unbekannte Sicherungen ändern nichts
    fs.writeFileSync(s.pfad(id, 'sicherungen', backup.id, 'data', 'stand.txt'), '');
    assert.match((await s.api('POST', `/apps/heikle-app/backups/${backup.id}/restore`)).error, /beschädigt/);
    for (const falsch of ['..', '%2e%2e%2fdata', 'sich_20260101-000000-abcdef']) assert.equal((await s.api('POST', `/apps/heikle-app/backups/${falsch}/restore`)).status, 404, falsch);
    assert.equal(lies(id, 'stand.txt'), 'gut');
  });

  test('vor Update und Rollback von selbst, unverändert nur einmal, höchstens fünf', async () => {
    const id = await neu('oft-app');
    assert.equal((await update('oft-app')).backup, undefined, 'ohne Daten keine Sicherung');
    assert.deepEqual(await sicherungen('oft-app'), []);
    schreibe(id, 'a.txt', 'eins');
    fs.utimesSync(s.pfad(id, 'data', 'a.txt'), new Date(Date.now() - 60000), new Date(Date.now() - 60000));
    const u = await update('oft-app', '3');
    assert.match(u.backup, /^sich_/);
    assert.equal(u.hint, undefined);
    const [b] = await sicherungen('oft-app');
    assert.deepEqual([b.kind, b.reason, b.version], ['auto', 'Vor dem Update auf Version 3', 2]);
    assert.equal((await update('oft-app', '4')).backup, b.id, 'nichts geändert, keine zweite');
    assert.equal((await s.api('POST', '/apps/oft-app/rollback')).backup, b.id);
    const { backup: eigene } = await s.api('POST', '/apps/oft-app/backups', {});
    for (let i = 0; i < 7; i++) { schreibe(id, 'a.txt', `Stand ${i}`); await update('oft-app', `v${i}`); }
    const liste = await sicherungen('oft-app');
    assert.equal(liste.filter((x) => x.kind === 'auto').length, 5);
    assert.ok(liste.some((x) => x.id === eigene.id), 'die eigene bleibt');
    assert.equal(lies(id, 'a.txt'), 'Stand 6');
    // Die älteste zurückholen: sie darf dabei nicht selbst herausfallen
    const aelteste = liste.filter((x) => x.kind === 'auto').at(-1);
    schreibe(id, 'a.txt', 'ganz neu');
    assert.equal((await s.api('POST', `/apps/oft-app/backups/${aelteste.id}/restore`)).status, 200);
    assert.equal(lies(id, 'a.txt'), 'Stand 2');
    assert.ok((await sicherungen('oft-app')).some((x) => x.id === aelteste.id));
    for (let i = 0; i < 11; i++) await s.api('POST', '/apps/oft-app/backups', { note: `Nr. ${i}` });
    const eigeneListe = (await sicherungen('oft-app')).filter((x) => x.kind === 'manual');
    assert.equal(eigeneListe.length, 10);
    assert.equal(eigeneListe.at(-1).note, 'Nr. 1');
  });

  test('Leeren hebt den alten Stand auf', async () => {
    const id = await neu('leer-app');
    schreibe(id, 'app.db', 'spielstände');
    const r = await ruf('reset_data', { app: 'leer-app' });
    assert.match(r.text, /liegt als Sicherung sich_/);
    assert.deepEqual(fs.readdirSync(s.pfad(id, 'data')), []);
    assert.equal((await besuche('leer-app')).status, 200, 'läuft wieder');
    const [b] = await sicherungen('leer-app');
    assert.equal(b.reason, 'Vor dem Leeren');
    await s.api('POST', `/apps/leer-app/backups/${b.id}/restore`);
    assert.equal(lies(id, 'app.db'), 'spielstände');
    await ruf('reset_data', { app: 'leer-app', without_backup: true });
    assert.equal((await sicherungen('leer-app')).length, 1);
    assert.deepEqual(reste(id), []);
    assert.equal((await s.api('POST', '/apps/leer-app/backups', {})).status, 409, 'nichts zu sichern');
  });

  test('Papierkorb nimmt die Sicherungen mit, endgültig löschen entfernt sie', async () => {
    const id = await neu('korb-app');
    schreibe(id, 'x.txt', 'x');
    const { backup } = await s.api('POST', '/apps/korb-app/backups', {});
    await s.api('DELETE', '/apps/korb-app');
    assert.equal((await s.api('GET', '/apps/korb-app/backups')).status, 404);
    assert.ok(fs.existsSync(s.pfad(id, 'sicherungen', backup.id)));
    await s.api('POST', '/trash/korb-app/restore');
    assert.equal((await sicherungen('korb-app')).length, 1);
    assert.equal((await s.api('DELETE', `/apps/korb-app/backups/${backup.id}`)).status, 200);
    assert.deepEqual(await sicherungen('korb-app'), []);
    await s.api('POST', '/apps/korb-app/backups', {});
    await s.api('DELETE', '/apps/korb-app?permanent=1');
    assert.ok(!fs.existsSync(s.pfad(id)));
  });
});

// ---------------------------------------------------------------------------
describe('Datensicherungen an der Grenze', () => {
  test('kein Platz: das Update läuft trotzdem und sagt es, Leeren hält an', async () => {
    const docker = await falschesDocker();
    let s = await starte({ docker, env: { BACKUP_TOTAL_MB: '1', BACKUP_AUTO_MAX_MB: '5', BACKUP_KEEP_FREE_MB: '1' } });
    const dick = Buffer.alloc(700 * 1024, 'a');
    try {
      const { id } = await s.deploy({ zip: zip(SERVER_APP), slug: 'dicke-app' });
      const { id: zwei } = await s.deploy({ zip: zip(SERVER_APP), slug: 'zweite-app' });
      fs.writeFileSync(s.pfad(id, 'data', 'a.bin'), dick);
      fs.writeFileSync(s.pfad(zwei, 'data', 'b.bin'), dick);
      assert.match((await s.deploy({ zip: zip(SERVER_APP), slug: 'dicke-app' })).backup, /^sich_/);
      const u = await s.deploy({ zip: zip(SERVER_APP), slug: 'zweite-app' });
      assert.equal(u.status, 201);
      assert.equal(u.version, 2);
      assert.equal(u.backup, undefined);
      assert.match(u.hint, /nicht sichern.*höchstens 1 MB/);
      assert.equal((await s.api('GET', '/apps/dicke-app/backups')).backups.length, 1, 'die einzige einer anderen App bleibt');
      const l = await s.api('DELETE', '/apps/zweite-app/data');
      assert.equal(l.status, 409);
      assert.match(l.error, /nichts gelöscht/);
      assert.equal(fs.statSync(s.pfad(zwei, 'data', 'b.bin')).size, dick.length);
      await s.stoppe({ behalten: true });

      // Abbruch mitten im Tausch: Daten weg vom Platz, alter Stand liegt noch daneben, dazu eine halbe Kopie
      const tausch = s.pfad(zwei, 'sicherungen', '.tausch-abc123');
      fs.mkdirSync(tausch, { recursive: true });
      fs.renameSync(s.pfad(zwei, 'data'), path.join(tausch, 'data'));
      fs.mkdirSync(s.pfad(id, 'sicherungen', '.neu-abc123', 'data'), { recursive: true });
      // Hier war der Tausch schon fertig, nur die Sicherung des alten Stands fehlte noch
      const spaet = s.pfad(id, 'sicherungen', '.tausch-def456');
      fs.mkdirSync(path.join(spaet, 'data'), { recursive: true });
      fs.writeFileSync(path.join(spaet, 'data', 'alt.txt'), 'alter Stand');
      fs.writeFileSync(path.join(spaet, 'getauscht'), '');
      s = await starte({ docker, dataDir: s.dataDir });
      assert.equal(fs.statSync(s.pfad(zwei, 'data', 'b.bin')).size, dick.length, 'wieder an seinem Platz');
      const gerettet = await bis(async () => (await s.api('GET', '/apps/dicke-app/backups')).backups.find((b) => /gerettet/.test(b.reason)), 'gerettete Sicherung');
      assert.equal(fs.readFileSync(s.pfad(id, 'sicherungen', gerettet.id, 'data', 'alt.txt'), 'utf8'), 'alter Stand');
      assert.deepEqual(fs.readdirSync(s.pfad(id, 'sicherungen')).filter((n) => n.startsWith('.')), []);
    } finally {
      await s.stoppe();
      await docker.stoppe();
    }
  });

  test('SnapHost endet mitten im Zurückholen: die App läuft nach dem Start wieder', async () => {
    const docker = await falschesDocker();
    let s = await starte({ docker, env: { BACKUP_KEEP_FREE_MB: '1' } });
    try {
      const { id } = await s.deploy({ zip: zip(SERVER_APP), slug: 'halb-app' });
      const aus = (await s.deploy({ zip: zip(SERVER_APP), slug: 'aus-app' })).id;
      await s.api('POST', '/apps/aus-app/stop');
      fs.writeFileSync(s.pfad(id, 'data', 'a.txt'), 'stand');
      const { backup } = await s.api('POST', '/apps/halb-app/backups', {});
      docker.stopzeit = 4000; // der Container steht, die Antwort kommt nicht mehr
      docker.protokoll.length = 0;
      s.api('POST', `/apps/halb-app/backups/${backup.id}/restore`).catch(() => {});
      await bis(() => docker.protokoll.includes(`stop snaphost-app-${id}`), 'angehalten');
      const c = [...docker.container.values()].find((x) => x.name === `snaphost-app-${id}`);
      await bis(() => !c.server, 'Container steht');
      await s.stoppe({ behalten: true });
      docker.stopzeit = 0;
      s = await starte({ docker, dataDir: s.dataDir });
      await bis(async () => (await besuche('halb-app')).status === 200, 'läuft wieder');
      assert.equal(fs.readFileSync(s.pfad(id, 'data', 'a.txt'), 'utf8'), 'stand');
      await bis(() => fs.readdirSync(s.pfad(id, 'sicherungen')).every((n) => n.startsWith('sich_')), 'kein Merker mehr');
      assert.equal((await s.app('aus-app')).status, 'stopped');
      assert.ok(![...docker.container.values()].find((x) => x.name === `snaphost-app-${aus}`)?.server, 'von Hand angehalten bleibt aus');
    } finally {
      await s.stoppe();
      await docker.stoppe();
    }
  });

  test('viele kleine Dateien, Zeitgrenze und frühe Antwort', async () => {
    const docker = await falschesDocker();
    let s = await starte({ docker, env: { BACKUP_KEEP_FREE_MB: '1', BACKUP_AUTO_MAX_MS: '1', BUILD_WAIT_MS: '1' } });
    try {
      const { id } = await s.deploy({ zip: zip(SERVER_APP), slug: 'viele-app' });
      for (let i = 0; i < 400; i++) fs.writeFileSync(s.pfad(id, 'data', `${i}.txt`), `Nummer ${i}`);
      // Zu lange für eine automatische: das Update geht trotzdem und sagt es
      const u = await s.deploy({ zip: zip(SERVER_APP), slug: 'viele-app' });
      assert.equal(u.version, 2, u.error);
      assert.match(u.hint, /nicht sichern.*dauert zu lange \(400 Dateien/);
      assert.deepEqual(fs.readdirSync(s.pfad(id, 'sicherungen')), []);
      // Über MCP kommt die Antwort, bevor die Verbindung abreißt, die Arbeit läuft weiter
      const ruf = mcpFuer(s);
      assert.match((await ruf('backup_data', { app: 'viele-app' })).text, /werden noch gesichert.*list_backups/);
      const da = await bis(async () => (await s.api('GET', '/apps/viele-app/backups')).backups[0], 'Sicherung fertig', 30000);
      assert.equal(da.files, 400);
      assert.equal(fs.readFileSync(s.pfad(id, 'sicherungen', da.id, 'data', '399.txt'), 'utf8'), 'Nummer 399');
      assert.match((await ruf('reset_data', { app: 'viele-app' })).text, /werden noch gelöscht.*get_data/);
      await bis(() => !fs.readdirSync(s.pfad(id, 'data')).length, 'geleert');
      await bis(async () => (await s.api('GET', '/apps/viele-app/backups')).backups.length === 2, 'alter Stand gesichert');
      assert.match((await ruf('restore_backup', { app: 'viele-app', backup: da.id })).text, /noch zurückgeholt/);
      await bis(() => fs.readdirSync(s.pfad(id, 'data')).length === 400, 'zurückgeholt', 30000);
      // Wer nicht über MCP kommt, wartet wie bisher
      const r = await s.api('POST', '/apps/viele-app/backups', {});
      assert.equal(r.status, 201, r.error);
      assert.equal(r.backup.files, 400);
    } finally {
      await s.stoppe();
      await docker.stoppe();
    }
  });

  test('Werkzeuge: Beschreibungen, Pflichtfelder, Hinweise zum Lesen und Ändern', async () => {
    const { result } = await createMcpServer({ api: null }).handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const t = Object.fromEntries(result.tools.map((x) => [x.name, x]));
    for (const n of ['get_stats', 'server_status', 'list_backups']) assert.equal(t[n].annotations.readOnlyHint, true, n);
    assert.equal(t.restore_backup.annotations.destructiveHint, true);
    assert.equal(t.backup_data.annotations.destructiveHint, false);
    assert.deepEqual(t.restore_backup.inputSchema.required, ['app', 'backup']);
    for (const n of ['get_stats', 'server_status', 'list_backups', 'backup_data', 'restore_backup']) assert.doesNotMatch(t[n].description, /[–—]/);
    assert.ok(fs.existsSync(path.join(WURZEL, 'src', 'mcp-tools', 'betrieb.js')));
  });
});
