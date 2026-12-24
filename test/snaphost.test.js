import { isBuiltin } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import AdmZip from 'adm-zip';
import { createApiClient, createMcpServer } from '../src/mcp.js';
import { BASIS, besuche, bis, falschesDocker, neuerOrdner, seite, starte, warte } from './hilfe.js';

const vorTagen = (n) => new Date(Date.now() - n * 86400000).toISOString();
const zip = (dateien) => {
  const z = new AdmZip();
  for (const [name, inhalt] of Object.entries(dateien)) z.addFile(name, Buffer.from(inhalt));
  return z.toBuffer();
};

// ---------------------------------------------------------------------------
describe('Alte Datenbank', () => {
  test('läuft ohne Verlust weiter, auch nach mehreren Starts', async () => {
    const dataDir = neuerOrdner();
    const alt = new DatabaseSync(path.join(dataDir, 'snaphost.db'));
    alt.exec(`
      CREATE TABLE apps (id TEXT PRIMARY KEY, subdomain TEXT UNIQUE NOT NULL, type TEXT NOT NULL, status TEXT NOT NULL, title TEXT, container_id TEXT,
        internal_port INTEGER DEFAULT 3000, internal_host TEXT, created_at TEXT NOT NULL, expires_at TEXT, ttl TEXT, meta TEXT,
        version INTEGER DEFAULT 1, password TEXT, status_message TEXT, spa INTEGER DEFAULT 0, start_cmd TEXT, build_cmd TEXT, env_vars TEXT, last_hit_at TEXT);
      CREATE TABLE api_keys (id TEXT PRIMARY KEY, name TEXT NOT NULL, key TEXT UNIQUE NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE deployments (id TEXT PRIMARY KEY, app_id TEXT NOT NULL, version INTEGER NOT NULL, size_bytes INTEGER DEFAULT 0, created_at TEXT NOT NULL);
      INSERT INTO api_keys VALUES ('key_1', 'Alt', 'sh_live_alterschluessel', '2026-01-01T00:00:00.000Z', NULL);
    `);
    const rein = alt.prepare(`INSERT INTO apps (id, subdomain, type, status, title, created_at, expires_at, ttl, meta, version, password, last_hit_at) VALUES (?, ?, 'static', ?, ?, ?, ?, ?, '{}', 2, ?, ?)`);
    rein.run('app_a', 'alt-eins', 'running', 'Alt Eins', vorTagen(30), null, 'permanent', 'geheim', vorTagen(1));
    rein.run('app_b', 'alt-zwei', 'expired', 'Alt Zwei', vorTagen(20), vorTagen(19), '24h', null, null);
    rein.run('app_c', 'alt-drei', 'stopped', 'Alt Drei', vorTagen(10), null, 'permanent', null, null);
    alt.prepare(`INSERT INTO deployments VALUES ('dep_1', 'app_a', 1, 111, ?), ('dep_2', 'app_a', 2, 222, ?)`).run(vorTagen(30), vorTagen(29));
    const vorher = alt.prepare('SELECT * FROM apps ORDER BY id').all();
    alt.close();
    fs.mkdirSync(path.join(dataDir, 'apps', 'app_a', 'content'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'apps', 'app_a', 'content', 'index.html'), seite('Alt'));

    let s = await starte({ dataDir });
    const pruefe = () => {
      const jetzt = s.db.prepare('SELECT * FROM apps ORDER BY id').all();
      jetzt.forEach((a, i) => { for (const k of Object.keys(vorher[i])) assert.deepEqual(a[k], vorher[i][k], `${a.id}.${k}`); });
      assert.equal(jetzt.length, 3);
      assert.equal(s.db.prepare('SELECT COUNT(*) n FROM deployments').get().n, 2);
      return jetzt.map((a) => a.position);
    };
    const plaetze = pruefe();
    const heim = await s.api('GET', '/home');
    assert.deepEqual(heim.apps.map((a) => a.subdomain), ['alt-drei', 'alt-zwei', 'alt-eins'], 'neueste zuerst');
    assert.equal(heim.apps[2].password, 'geheim');
    const mitAltemSchluessel = await fetch(`${BASIS}/api/apps`, { headers: { Authorization: 'Bearer sh_live_alterschluessel' } });
    assert.equal(mitAltemSchluessel.status, 200);
    assert.equal((await besuche('alt-eins', { headers: { authorization: 'Basic ' + Buffer.from('x:geheim').toString('base64') } })).status, 200);
    // Alte abgelaufene App ohne Dateien: ehrliche Meldung statt einer leeren Seite
    assert.equal((await s.api('PATCH', '/apps/alt-zwei', { ttl: '7d' })).status, 409);
    vorher[0].last_hit_at = s.db.prepare("SELECT last_hit_at h FROM apps WHERE id = 'app_a'").get().h;
    await s.stoppe({ behalten: true });

    s = await starte({ dataDir });
    assert.deepEqual(pruefe(), plaetze, 'zweiter Start ändert nichts');
    await s.stoppe();
  });
});

// ---------------------------------------------------------------------------
describe('Server ohne Docker', () => {
  let s;
  const slugs = async (ordner) => (await s.api('GET', '/home')).apps.filter((a) => a.folder === ordner).map((a) => a.subdomain);
  before(async () => { s = await starte(); });
  after(async () => { await s.stoppe(); });

  test('neue Apps finden ihren Ordner selbst', async () => {
    const a = await s.deploy({ html: seite('Halfkey'), slug: 'halfkey', folder: 'Krypto', title: 'Halfkey' });
    assert.equal(a.status, 201);
    assert.equal(a.folder, 'Krypto');
    assert.equal((await s.deploy({ html: seite('Stellar'), slug: 'halfkey-stellar' })).folder, 'Krypto');
    assert.equal((await s.deploy({ html: seite('Teich'), slug: 'teich-planer' })).folder, null);
    assert.equal((await s.deploy({ html: seite('Quiz'), slug: 'mathe-quiz' })).folder, null);
    assert.equal((await s.api('GET', '/home')).apps[0].subdomain, 'mathe-quiz', 'die neueste liegt vorne');
    // Zufallsnamen haben nichts miteinander zu tun
    await s.deploy({ html: seite('Z1'), slug: 'swift-falcon-42', folder: 'Zufall' });
    assert.equal((await s.deploy({ html: seite('Z2'), slug: 'swift-fox-11' })).folder, null);
    // Update lässt den Ordner in Ruhe, auch mit Ordnerangabe
    const update = await s.deploy({ html: seite('Halfkey 2'), slug: 'halfkey', folder: 'Woanders' });
    assert.equal(update.version, 2);
    assert.equal(update.folder, 'Krypto');
    assert.ok(!(await s.api('GET', '/folders')).folders.some((f) => f.name === 'Woanders'));
    // Ungültiger Ordner: keine halbe App, keine Dateien
    const vorher = fs.readdirSync(path.join(s.dataDir, 'apps')).length;
    assert.equal((await s.deploy({ html: seite('X'), slug: 'kaputter-ordner', folder: 'Papierkorb' })).status, 400);
    assert.equal(fs.readdirSync(path.join(s.dataDir, 'apps')).length, vorher);
    assert.equal((await s.api('GET', '/apps/kaputter-ordner')).status, 404);
  });

  test('home: alles in einer Antwort, 304 wenn sich nichts ändert', async () => {
    const heim = await s.api('GET', '/home');
    for (const k of ['ok', 'now', 'apps', 'folders', 'trashCount', 'canUndo', 'info']) assert.ok(k in heim, k);
    const a = heim.apps.find((x) => x.subdomain === 'halfkey');
    assert.equal(a.folderId, heim.folders.find((f) => f.name === 'Krypto').id);
    assert.equal(a.dock, false);
    assert.equal(a.icon, null);
    assert.deepEqual(Object.keys(a.preview).filter((k) => k !== 'pending').sort(), ['color', 'large', 'phone', 'small', 'state']);
    assert.ok(a.sizeBytes > 0);
    assert.equal(heim.folders.find((f) => f.name === 'Krypto').count, 2);
    await bis(async () => {
      const etag = (await s.api('GET', '/home')).kopf.get('etag');
      return (await s.api('GET', '/home', undefined, { headers: { 'If-None-Match': etag } })).status === 304;
    }, '304');
    assert.equal((await fetch(`${BASIS}/api/home`)).status, 401);
  });

  test('organize und undo', async () => {
    const vorher = (await s.api('GET', '/home')).apps.map((a) => [a.id, a.folder, a.position, a.title, a.dock]);
    const plan = {
      reason: 'Nach Themen sortiert',
      moves: [
        { app: 'mathe-quiz', folder: 'Schule', title: 'Mathe Quiz', icon: { glyph: 'geist', bg: '#112233' } },
        { app: 'teich-planer', folder: 'Teich', dock: true },
        { app: 'swift-falcon-42', folder: null },
        { app: 'halfkey', position: 99 }
      ],
      folders: [{ name: 'krypto', rename: 'Krypto und Geld' }],
      removeEmptyFolders: true
    };
    const probe = await s.api('POST', '/organize', { ...plan, dryRun: true });
    assert.equal(probe.undoId, null);
    assert.ok(probe.changes.length >= 7);
    assert.ok(!(await s.api('GET', '/folders')).folders.some((f) => f.name === 'Schule'), 'Probelauf ändert nichts');

    const erg = await s.api('POST', '/organize', plan);
    assert.equal(erg.status, 200);
    assert.deepEqual(erg.changes, probe.changes);
    assert.ok(erg.changes.includes('Ordner „Krypto“ heißt jetzt „Krypto und Geld“'));
    assert.ok(erg.changes.some((c) => c.startsWith('mathe-quiz: Startseite → Ordner „Schule“')));
    assert.deepEqual((await s.api('GET', '/folders')).folders.map((f) => f.name).sort(), ['Krypto und Geld', 'Schule', 'Teich'], 'Zufall war leer und ist weg');
    assert.deepEqual(await slugs('Krypto und Geld'), ['halfkey-stellar', 'halfkey']);
    assert.deepEqual((await s.app('mathe-quiz')).icon, { kind: 'glyph', glyph: 'geist', bg: '#112233' });

    // Nochmal dasselbe ist keine Änderung und kein neuer Rückgängig-Schritt
    const nochmal = await s.api('POST', '/organize', { moves: [{ app: 'mathe-quiz', folder: 'schule' }] });
    assert.deepEqual([nochmal.changes, nochmal.undoId], [[], null]);

    const zurueck = await s.api('POST', '/organize/undo', { id: erg.undoId });
    assert.equal(zurueck.status, 200);
    assert.deepEqual((await s.api('GET', '/home')).apps.map((a) => [a.id, a.folder, a.position, a.title, a.dock]), vorher);
    assert.deepEqual((await s.api('GET', '/folders')).folders.map((f) => f.name).sort(), ['Krypto', 'Zufall']);
    assert.equal((await s.api('POST', '/organize/undo', { id: erg.undoId })).status, 409);

    // Rückgängig vom Rückgängig stellt die Sortierung wieder her
    await s.api('POST', '/organize/undo', { id: zurueck.undoId });
    assert.deepEqual(await slugs('Schule'), ['mathe-quiz']);
    const verlauf = (await s.api('GET', '/organize/history')).history;
    assert.equal(verlauf[0].kind, 'undo');
    assert.ok(verlauf.some((h) => h.reason === 'Nach Themen sortiert' && !h.undone));
  });

  test('organize ist alles oder nichts und nennt alle Fehler', async () => {
    const vorher = JSON.stringify((await s.api('GET', '/home')).apps.map((a) => [a.id, a.folder, a.position]));
    const erg = await s.api('POST', '/organize', { moves: [{ app: 'mathe-quiz', folder: 'Neu hier' }, { app: 'gibtsnicht', folder: 'A' }, { app: 'auch-nicht' }, { app: 'halfkey', icon: { glyph: 'gibtsnicht' } }] });
    assert.equal(erg.status, 400);
    for (const wort of ['gibtsnicht', 'auch-nicht', 'Zeichen']) assert.ok(erg.error.includes(wort), wort);
    assert.equal(JSON.stringify((await s.api('GET', '/home')).apps.map((a) => [a.id, a.folder, a.position])), vorher);
    assert.ok(!(await s.api('GET', '/folders')).folders.some((f) => f.name === 'Neu hier'));

    const falsch = [
      { moves: 'x' }, {}, { moves: [{ app: 'halfkey', folder: 'x'.repeat(41) }] }, { moves: [{ app: 'halfkey', folder: 'Abgelaufen' }] },
      { moves: [{ app: 'halfkey', position: 'vorne' }] }, { moves: [{ app: 'halfkey', position: null, folder: 5 }] },
      { moves: [{ app: 'halfkey', icon: { kind: 'image', url: 'https://fremd.example/x.png', bg: 'rot' } }] },
      { moves: Array.from({ length: 1001 }, () => ({ app: 'halfkey' })) }, { moves: [null] }, { folders: [{ name: '  ' }] }
    ];
    for (const f of falsch) assert.equal((await s.api('POST', '/organize', f)).status, 400, JSON.stringify(f).slice(0, 80));
    // Eine fremde Bildadresse kommt nie durch
    await s.api('POST', '/organize', { moves: [{ app: 'halfkey', icon: { kind: 'image', url: 'https://fremd.example/x.png' } }] });
    assert.ok(!JSON.stringify(await s.app('halfkey')).includes('fremd.example'));
  });

  test('undo fasst nur an, was die Änderung gemacht hat', async () => {
    const a = await s.api('POST', '/organize', { moves: [{ app: 'mathe-quiz', folder: 'Eins' }, { app: 'teich-planer', folder: 'Eins' }] });
    await s.api('POST', '/organize', { moves: [{ app: 'mathe-quiz', folder: 'Zwei' }] });
    await s.deploy({ html: seite('Nachzügler'), slug: 'nachzuegler', folder: 'Eins' });
    await s.api('POST', '/organize/undo', { id: a.undoId });
    assert.equal((await s.app('mathe-quiz')).folder, 'Zwei', 'spätere Änderung bleibt');
    assert.equal((await s.app('teich-planer')).folder, 'Teich');
    assert.equal((await s.app('nachzuegler')).folder, 'Eins', 'neue App behält ihren Ordner');
  });

  test('Dock: höchstens 6 Apps, tauschen geht', async () => {
    const dock = async () => (await s.api('GET', '/home')).apps.filter((a) => a.dock).map((a) => a.subdomain);
    const alle = (await s.api('GET', '/home')).apps.map((a) => a.subdomain);
    for (let i = alle.length; i < 7; i++) { await s.deploy({ html: seite(`Dock ${i}`), slug: `fuell-${i}` }); alle.push(`fuell-${i}`); }
    const vorher = await dock();
    assert.equal((await s.api('POST', '/organize', { moves: alle.slice(0, 7).map((app) => ({ app, dock: true })) })).status, 400);
    assert.deepEqual(await dock(), vorher);
    const voll = await s.api('POST', '/organize', { moves: alle.map((app, i) => ({ app, dock: i < 6 })) });
    assert.equal(voll.status, 200);
    assert.equal((await s.api('POST', '/organize', { moves: [{ app: alle[6], dock: true }, { app: alle[0], dock: false }] })).status, 200);
    assert.equal((await dock()).length, 6);
    await s.api('POST', '/organize/undo');
    await s.api('POST', '/organize/undo');
    assert.deepEqual(await dock(), vorher);
  });

  test('Ordner anlegen, umbenennen, auflösen', async () => {
    const neu = await s.api('POST', '/folders', { name: '  Übungen ' });
    assert.equal(neu.status, 201);
    assert.equal(neu.folder.name, 'Übungen');
    assert.equal((await s.api('POST', '/folders', { name: 'übungen' })).status, 409, 'Umlaute ohne Groß und Klein');
    assert.equal((await s.api('POST', '/folders', {})).status, 400);
    await s.api('PATCH', '/apps/halfkey', { folder: 'Übungen', title: 'Halfkey!' });
    assert.equal((await s.app('halfkey')).title, 'Halfkey!');
    assert.equal((await s.api('PATCH', `/folders/${neu.folder.id}`, { name: 'Training', position: -5 })).folder.name, 'Training');
    assert.equal((await s.api('GET', '/folders')).folders[0].name, 'Training');
    const weg = await s.api('DELETE', `/folders/${neu.folder.id}`);
    assert.equal(weg.moved, 1);
    assert.equal((await s.app('halfkey')).folder, null, 'App lebt weiter');
    await s.api('POST', '/organize/undo', { id: weg.undoId });
    assert.equal((await s.app('halfkey')).folder, 'Training');
    assert.equal((await s.api('DELETE', '/folders/ord_nix')).status, 404);
  });

  test('Papierkorb: hin und zurück samt Dateien, Daten und Versionen', async () => {
    const app = await s.app('halfkey');
    fs.mkdirSync(s.pfad(app.id, 'data'), { recursive: true });
    fs.writeFileSync(s.pfad(app.id, 'data', 'app.db'), 'wertvoll');
    const erg = await s.api('DELETE', '/apps/halfkey');
    assert.equal(erg.permanent, false);
    assert.equal((await besuche('halfkey')).status, 404);
    assert.equal((await besuche(`~${app.id}`)).status, 404);
    for (const p of [`/apps/${app.id}`, '/apps/halfkey', `/apps/~${app.id}`, `/apps/${app.id}/download`]) assert.equal((await s.api('GET', p)).status, 404, p);
    assert.equal((await s.api('POST', `/apps/${app.id}/restart`)).status, 404);
    const heim = await s.api('GET', '/home');
    assert.ok(!heim.apps.some((a) => a.id === app.id));
    assert.equal(heim.trashCount, 1);
    const korb = (await s.api('GET', '/trash')).apps[0];
    assert.equal(korb.subdomain, 'halfkey');
    assert.equal(korb.daysLeft, 14);
    assert.equal((await s.api('POST', '/organize', { moves: [{ app: 'halfkey', folder: 'X' }] })).status, 400);

    // Adresse ist frei und wird neu vergeben
    const neu = await s.deploy({ html: seite('Neue Halfkey'), slug: 'halfkey' });
    assert.equal(neu.action, 'created');
    assert.notEqual(neu.id, app.id);
    const zurueck = await s.api('POST', '/trash/halfkey/restore');
    assert.equal(zurueck.renamed, true);
    assert.equal(zurueck.app.subdomain, 'halfkey-2');
    assert.equal(zurueck.app.folder, 'Training');
    assert.equal(zurueck.app.title, 'Halfkey!');
    assert.match((await besuche('halfkey-2')).text, /Halfkey 2/);
    assert.match((await besuche('halfkey')).text, /Neue Halfkey/);
    assert.equal(fs.readFileSync(s.pfad(app.id, 'data', 'app.db'), 'utf8'), 'wertvoll');
    assert.equal((await s.api('POST', '/apps/halfkey-2/rollback')).version, 1);
    assert.equal((await s.api('POST', '/trash/halfkey-2/restore')).status, 404);

    // Ohne Konflikt kommt die alte Adresse zurück
    await s.api('DELETE', '/apps/halfkey-2');
    assert.equal((await s.api('POST', `/trash/${app.id}/restore`)).app.subdomain, 'halfkey-2');
  });

  test('mehrere in den Papierkorb: ein falscher Name verschiebt nichts', async () => {
    await s.deploy({ html: seite('W1'), slug: 'weg-eins' });
    await s.deploy({ html: seite('W2'), slug: 'weg-zwei' });
    const falsch = await s.api('POST', '/trash', { apps: ['weg-eins', 'gibtsnicht'] });
    assert.equal(falsch.status, 404);
    assert.equal((await besuche('weg-eins')).status, 200);
    assert.equal((await s.api('POST', '/trash', { apps: [] })).status, 400);
    assert.equal((await s.api('POST', '/trash')).status, 400);
    const gut = await s.api('POST', '/trash', { apps: ['weg-eins', 'weg-zwei', 'weg-eins'] });
    assert.equal(gut.trashed.length, 2);
  });

  test('endgültig löschen', async () => {
    const korb = (await s.api('GET', '/trash')).apps;
    const eins = korb.find((a) => a.subdomain === 'weg-eins');
    assert.equal((await s.api('DELETE', '/trash/')).status, 400, 'fehlende ID leert nicht alles');
    assert.equal((await s.api('GET', '/trash')).apps.length, 2);
    assert.equal((await s.api('DELETE', `/trash/${eins.id}`)).status, 200);
    assert.ok(!fs.existsSync(s.pfad(eins.id)));
    assert.equal((await s.api('POST', `/trash/${eins.id}/restore`)).status, 404);
    assert.equal((await s.api('DELETE', '/trash/halfkey-2')).status, 404, 'lebende App nie über den Papierkorb');

    const direkt = await s.deploy({ html: seite('D'), slug: 'direkt-weg' });
    assert.equal((await s.api('DELETE', '/apps/direkt-weg?permanent=1')).permanent, true);
    assert.ok(!fs.existsSync(s.pfad(direkt.id)));
    assert.equal(s.db.prepare('SELECT COUNT(*) n FROM deployments WHERE app_id = ?').get(direkt.id).n, 0);

    // Zwei mit derselben früheren Adresse: Name reicht nicht zum Löschen
    for (let i = 0; i < 2; i++) { await s.deploy({ html: seite('Doppelt'), slug: 'doppelt' }); await s.api('DELETE', '/apps/doppelt'); }
    assert.equal((await s.api('DELETE', '/trash/doppelt')).status, 409);
    assert.equal((await s.api('DELETE', '/apps/doppelt?permanent=1')).status, 409);
    const leer = await s.api('DELETE', '/trash');
    assert.equal(leer.deleted, 3);
    assert.equal(leer.trashCount, 0);
  });

  test('gleichzeitig: löschen, wiederherstellen, neu vergeben, hochladen', async () => {
    const { id } = await s.deploy({ html: seite('Rennen'), slug: 'rennen' });
    await s.api('DELETE', '/apps/rennen');
    const erg = await Promise.all([
      s.api('POST', `/trash/${id}/restore`), s.api('POST', `/trash/${id}/restore`), s.deploy({ html: seite('Andere'), slug: 'rennen' }), s.api('DELETE', `/trash/${id}`)
    ]);
    assert.ok(erg.every((e) => e.status < 500), JSON.stringify(erg));
    // Entweder ganz da oder ganz weg, nie dazwischen
    const zeile = s.db.prepare('SELECT * FROM apps WHERE id = ?').get(id);
    if (zeile) assert.ok(!zeile.deleted_at && fs.existsSync(s.pfad(id, 'content', 'index.html')));
    else assert.ok(!fs.existsSync(s.pfad(id)));

    await s.deploy({ html: seite('U0'), slug: 'viele-updates' });
    const updates = await Promise.all(Array.from({ length: 6 }, (_, i) => s.deploy({ html: seite(`U${i + 1}`), slug: 'viele-updates' })));
    assert.deepEqual(updates.map((u) => u.version).sort(), [2, 3, 4, 5, 6, 7]);
    const { deployments } = await s.api('GET', '/apps/viele-updates/deployments');
    assert.equal(new Set(deployments.map((d) => d.version)).size, 7);

    // 20 gleichzeitige Sortierungen: jede ganz, der Verlauf stimmt
    const sortiert = await Promise.all(Array.from({ length: 20 }, (_, i) => s.api('POST', '/organize', { moves: [{ app: 'viele-updates', folder: `Gleich ${i % 4}` }] })));
    assert.ok(sortiert.every((x) => x.status === 200));
    assert.equal((await s.api('GET', '/folders')).folders.filter((f) => f.name.startsWith('Gleich')).length, 4);
  });

  test('kaputte ZIP lässt die alte Version online, Rollback geht vor und zurück', async () => {
    await s.deploy({ zip: zip({ 'index.html': seite('Fassung 1') }), slug: 'fassungen' });
    const kaputt = await s.deploy({ zip: Buffer.from('keine zip'), slug: 'fassungen' });
    assert.equal(kaputt.status, 400);
    assert.match((await besuche('fassungen')).text, /Fassung 1/);
    assert.equal((await s.app('fassungen')).version, 1);
    await s.deploy({ zip: zip({ 'index.html': seite('Fassung 2') }), slug: 'fassungen' });
    await s.api('POST', '/apps/fassungen/rollback', { version: 1 });
    assert.match((await besuche('fassungen')).text, /Fassung 1/);
    await s.api('POST', '/apps/fassungen/rollback', { version: 2 });
    assert.match((await besuche('fassungen')).text, /Fassung 2/);
    await s.api('POST', '/apps/fassungen/rollback', { version: 1 });
    assert.equal((await s.deploy({ html: seite('Fassung 3'), slug: 'fassungen' })).version, 3, 'Nummer 2 wird nicht überschrieben');
    assert.match(fs.readFileSync(s.pfad((await s.app('fassungen')).id, 'versions', 'v2', 'index.html'), 'utf8'), /Fassung 2/);
  });

  test('Ablauf: offline, aber rettbar, und der Papierkorb bleibt unberührt', async () => {
    const lebt = await s.deploy({ html: seite('Kurz'), slug: 'kurzlebig', ttl: '1h' });
    const korb = await s.deploy({ html: seite('Kurz im Korb'), slug: 'kurz-im-korb', ttl: '1h' });
    await s.api('DELETE', '/apps/kurz-im-korb');
    s.db.prepare('UPDATE apps SET expires_at = ? WHERE id IN (?, ?)').run(vorTagen(1), lebt.id, korb.id);
    await bis(async () => (await s.app('kurzlebig')).status === 'expired', 'Ablauf');
    assert.equal((await besuche('kurzlebig')).status, 410);
    assert.ok(fs.existsSync(s.pfad(lebt.id, 'content')), 'Dateien bleiben vorerst');
    assert.ok(fs.existsSync(s.pfad(korb.id, 'content')));

    // Neue Laufzeit holt sie zurück
    const wieder = await s.api('PATCH', '/apps/kurzlebig', { ttl: '7d' });
    assert.equal(wieder.app.status, 'running');
    assert.equal((await besuche('kurzlebig')).status, 200);

    // Aus dem Papierkorb: neue Frist, sonst liefe sie sofort wieder ab
    const erg = await s.api('POST', `/trash/${korb.id}/restore`);
    assert.equal(erg.app.status, 'running');
    assert.ok(Date.parse(erg.app.expires_at) > Date.now() + 3000000);

    // Update einer abgelaufenen App ohne neue Laufzeit
    s.db.prepare('UPDATE apps SET expires_at = ? WHERE id = ?').run(vorTagen(1), lebt.id);
    await bis(async () => (await s.app('kurzlebig')).status === 'expired', 'Ablauf 2');
    await s.deploy({ html: seite('Frisch'), slug: 'kurzlebig' });
    await warte(700);
    assert.match((await besuche('kurzlebig')).text, /Frisch/);

    // Erst nach der Frist sind die Dateien weg
    s.db.prepare('UPDATE apps SET expires_at = ? WHERE id = ?').run(vorTagen(16), lebt.id);
    await bis(async () => (await s.app('kurzlebig')).status === 'expired', 'Ablauf 3');
    s.db.prepare('UPDATE apps SET expired_at = ? WHERE id = ?').run(vorTagen(15), lebt.id);
    await bis(() => !fs.existsSync(s.pfad(lebt.id)), 'Dateien nach Frist weg');
  });

  test('Janitor leert den Papierkorb erst nach 14 Tagen', async () => {
    const alt = await s.deploy({ html: seite('Alt'), slug: 'korb-alt' });
    const jung = await s.deploy({ html: seite('Jung'), slug: 'korb-jung' });
    await s.api('POST', '/trash', { apps: ['korb-alt', 'korb-jung'] });
    const setze = s.db.prepare('UPDATE apps SET deleted_at = ? WHERE id = ?');
    setze.run(vorTagen(13.9), jung.id);
    setze.run(vorTagen(14.1), alt.id);
    await bis(() => !s.db.prepare('SELECT 1 FROM apps WHERE id = ?').get(alt.id), 'alte App weg');
    assert.ok(!fs.existsSync(s.pfad(alt.id)));
    await warte(600);
    assert.ok(fs.existsSync(s.pfad(jung.id, 'content', 'index.html')));
    assert.equal((await s.api('POST', '/trash/korb-jung/restore')).status, 200);
  });

  test('cleanup: Gründe und Sicherheit', async () => {
    const lege = async (slug, html, aenderung = {}) => {
      const { id } = await s.deploy({ html, slug });
      s.db.prepare('UPDATE deployments SET created_at = ? WHERE app_id = ?').run(aenderung.created_at || vorTagen(40), id);
      const felder = { created_at: vorTagen(40), last_hit_at: vorTagen(20), ...aenderung };
      s.db.prepare(`UPDATE apps SET ${Object.keys(felder).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(felder), id);
      return id;
    };
    await lege('gut-besucht', seite('Gut'));
    await lege('nie-da', seite('Nie'), { last_hit_at: null });
    await lege('lange-her', seite('Lange'), { last_hit_at: vorTagen(80) });
    await lege('kaputt-gebaut', seite('Kaputt'), { status: 'error' });
    await lege('mein-test', seite('Test'), { last_hit_at: null });
    await lege('zwilling-a', seite('Zwilling'), { last_hit_at: vorTagen(8) });
    await lege('zwilling-b', seite('Zwilling'), { last_hit_at: vorTagen(30) });
    await lege('test-im-dock', seite('Dock'), { last_hit_at: null, dock: 1 });
    const daten = await lege('test-mit-daten', seite('Daten'), { last_hit_at: null });
    fs.mkdirSync(s.pfad(daten, 'data'), { recursive: true });
    fs.writeFileSync(s.pfad(daten, 'data', 'x.json'), '{}');
    await lege('test-brandneu', seite('Brandneu'), { created_at: vorTagen(0), last_hit_at: null });

    const { candidates } = await s.api('GET', '/cleanup');
    const k = Object.fromEntries(candidates.map((c) => [c.subdomain, c]));
    assert.ok(!k['gut-besucht']);
    assert.ok(!k['test-brandneu'], 'ganz neue Apps in Ruhe lassen');
    assert.equal(k['nie-da'].confidence, 'mittel');
    assert.match(k['nie-da'].reasons[0], /^Nie besucht/);
    assert.match(k['lange-her'].reasons[0], /80 Tagen/);
    assert.equal(k['kaputt-gebaut'].confidence, 'hoch');
    assert.equal(k['mein-test'].confidence, 'hoch');
    assert.ok(!k['zwilling-a'], 'die zuletzt besuchte bleibt');
    assert.ok(k['zwilling-b'].reasons.includes('Gleiche Startseite wie zwilling-a'));
    assert.equal(k['test-im-dock'].confidence, 'mittel');
    assert.equal(k['test-mit-daten'].confidence, 'mittel');
    assert.equal(k['kurzlebig'].confidence, 'hoch', 'abgelaufen');
    const stufen = candidates.map((c) => ['hoch', 'mittel', 'niedrig'].indexOf(c.confidence));
    assert.deepEqual(stufen, [...stufen].sort());
    for (const c of candidates) assert.ok(c.app && 'sizeBytes' in c && 'lastHitAt' in c);
  });

  test('Sicherheit: Passwörter, fremde Herkunft, kaputte Anfragen', async () => {
    await s.deploy({ html: seite('Geheim'), slug: 'geheim-seite', password: 'streng-geheim' });
    assert.equal((await s.app('geheim-seite')).password, 'streng-geheim', 'die eigene Oberfläche zeigt es');
    for (const p of ['/apps', '/home', '/apps/geheim-seite']) {
      assert.ok(!JSON.stringify(await s.api('GET', p, undefined, { alsAgent: true })).includes('streng-geheim'), p);
    }
    const patch = await s.api('PATCH', '/apps/geheim-seite', { password: '(gesetzt)', ttl: '7d' }, { alsAgent: true });
    assert.ok(!JSON.stringify(patch).includes('streng-geheim'));
    assert.equal((await s.app('geheim-seite')).password, 'streng-geheim', 'Platzhalter überschreibt nichts');
    await s.api('DELETE', '/apps/geheim-seite', undefined, { alsAgent: true });
    assert.ok(!JSON.stringify(await s.api('GET', '/trash', undefined, { alsAgent: true })).includes('streng-geheim'));
    await s.api('POST', '/trash/geheim-seite/restore');
    assert.equal((await besuche('geheim-seite')).status, 401);
    assert.equal((await besuche('geheim-seite', { headers: { 'x-snaphost-vorschau': 'geraten' } })).status, 401);

    const fremd = { headers: { Origin: 'http://boese.localhost:4351' } };
    for (const [m, p] of [['POST', '/organize'], ['POST', '/trash'], ['DELETE', '/trash'], ['POST', '/folders'], ['POST', '/organize/undo']]) {
      assert.equal((await s.api(m, p, {}, fremd)).status, 403, `${m} ${p}`);
      assert.equal((await fetch(`${BASIS}/api${p}`, { method: m })).status, 401, `${m} ${p}`);
    }
    const kaputt = await fetch(`${BASIS}/api/organize`, { method: 'POST', headers: { Cookie: s.cookie, 'Content-Type': 'application/json' }, body: '{kaputt' });
    assert.equal(kaputt.status, 400);
    assert.match((await kaputt.json()).error, /JSON/);
    for (const p of ['/apps/..%2f..%2fsnaphost.db', '/apps/%2e%2e', '/trash/..%2f']) assert.ok((await s.api('DELETE', p)).status >= 400, p);
    assert.equal((await s.api('PATCH', '/apps/geheim-seite', { title: { a: 1 } })).status, 400);
    assert.ok(fs.existsSync(path.join(s.dataDir, 'snaphost.db')));
  });

  test('Symbolnamen', async () => {
    const { icons } = await s.api('GET', '/icons');
    assert.ok(icons.length > 10 && icons.includes('geist'));
  });
});

// ---------------------------------------------------------------------------
describe('MCP über HTTP', () => {
  let s;
  let nr = 0;
  const rpc = async (method, params) => (await (await fetch(`${BASIS}/mcp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: ++nr, method, params })
  })).json()).result;
  const tool = async (name, args = {}) => {
    const r = await rpc('tools/call', { name, arguments: args });
    const text = r.content[0].text;
    if (r.isError) throw new Error(text);
    try { return JSON.parse(text); } catch { return text; }
  };
  before(async () => { s = await starte(); });
  after(async () => { await s.stoppe(); });

  test('Anleitung ist kurz genug, alle Werkzeuge sind da', async () => {
    const { instructions } = await rpc('initialize', { protocolVersion: '2025-06-18' });
    assert.ok(instructions.length <= 2000, `${instructions.length} Zeichen`);
    assert.match(instructions, /auf ein Ja warten/);
    const { tools } = await rpc('tools/list');
    for (const n of ['list_folders', 'organize_apps', 'undo_organize', 'find_cleanup_candidates', 'trash_apps', 'list_trash', 'restore_apps', 'list_icons', 'refresh_preview', 'delete_app', 'deploy', 'update_app']) {
      assert.ok(tools.some((t) => t.name === n), n);
    }
    for (const t of tools) assert.ok(t.description.length <= 2000, t.name);
    assert.ok(tools.find((t) => t.name === 'deploy').inputSchema.properties.folder);
    // Läuft auch in der CLI: nur Node-Builtins, sonst nur die eigenen Werkzeugdateien
    const importe = (datei) => [...fs.readFileSync(new URL(`../src/${datei}`, import.meta.url), 'utf8').matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
    const dateien = fs.readdirSync(new URL('../src/mcp-tools/', import.meta.url));
    assert.deepEqual(importe('mcp.js').sort(), [...dateien.map((d) => `./mcp-tools/${d}`), './utils/stuecke.js', 'path', 'readline'].sort());
    assert.deepEqual(importe('utils/stuecke.js'), []);
    for (const d of dateien) for (const i of importe(`mcp-tools/${d}`)) assert.ok(isBuiltin(i), `${d}: ${i}`);
  });

  test('„sortier das mal und lösch das unnötige Zeug“ von Anfang bis Ende', async () => {
    for (const [slug, title] of [['schneeball', 'Schneeball Arena'], ['katzen-quiz', 'Katzenquiz'], ['bio-lernen', 'Bio lernen'], ['alter-test', 'Alter Test']]) {
      await tool('deploy', { html: seite(title), slug, title, password: slug === 'bio-lernen' ? 'nur-ich' : undefined });
    }
    s.db.prepare("UPDATE deployments SET created_at = ?").run(vorTagen(50));
    s.db.prepare("UPDATE apps SET created_at = ?, last_hit_at = CASE subdomain WHEN 'alter-test' THEN NULL ELSE ? END").run(vorTagen(50), vorTagen(1));

    const start = await tool('list_folders');
    assert.deepEqual(start.folders, []);
    assert.equal(start.home.length, 4);
    const apps = await tool('list_apps');
    assert.ok(!JSON.stringify(apps).includes('nur-ich'));
    for (const k of ['folder', 'lastHitAt', 'sizeBytes']) assert.ok(k in apps[0], k);

    const erg = await tool('organize_apps', { reason: 'Nach Themen', moves: [{ app: 'schneeball', folder: 'Spiele' }, { app: 'katzen-quiz', folder: 'Spiele' }, { app: 'bio-lernen', folder: 'Schule', icon: {} }] });
    assert.equal(erg.changes.length, 5);
    assert.deepEqual(erg.folders, ['Spiele (2)', 'Schule (1)']);
    await assert.rejects(tool('organize_apps', { moves: [{ app: 'gibtsnicht', folder: 'X' }] }), /Nichts geändert.*gibtsnicht/);

    const { candidates, nextStep } = await tool('find_cleanup_candidates');
    assert.deepEqual(candidates.map((c) => c.subdomain), ['alter-test']);
    assert.match(nextStep, /Ja warten/);
    await tool('trash_apps', { apps: ['alter-test'] });
    assert.equal((await tool('list_trash'))[0].subdomain, 'alter-test');
    assert.equal((await tool('restore_apps', { apps: ['alter-test'] }))[0].ok, true);
    await assert.rejects(tool('restore_apps', { apps: ['nie-gewesen'] }));

    assert.match(await tool('delete_app', { app: 'alter-test' }), /Papierkorb/);
    assert.equal((await tool('list_trash')).length, 1);
    assert.match(await tool('delete_app', { app: 'alter-test', permanent: true }), /endgültig/);
    assert.equal((await tool('list_trash')).length, 0);
    await assert.rejects(tool('delete_app', { app: '..', permanent: true }), /Ungültige App/);

    await tool('undo_organize');
    assert.deepEqual((await tool('list_folders')).folders, []);
    assert.equal((await tool('update_app', { app: 'schneeball', folder: 'Winter' })).folder, 'Winter');
    assert.equal((await tool('update_app', { app: 'schneeball', folder: '' })).folder, null);
    assert.ok((await tool('list_icons')).includes('geist'));
    await assert.rejects(tool('refresh_preview', { app: 'schneeball' }), /Browser/); // Bilder sind im Test aus
    assert.equal((await tool('deploy', { files: [{ path: 'index.html', content: seite('Neu') }], slug: 'neu-hier', folder: 'Winter' })).folder, 'Winter');
  });

  test('stdio nutzt dieselben Werkzeuge', async () => {
    const server = createMcpServer({ api: createApiClient(BASIS, { Authorization: `Bearer ${s.key}` }), local: { pack() {}, extract() {} } });
    const { result } = await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_folders', arguments: {} } });
    assert.ok(JSON.parse(result.content[0].text).home.includes('schneeball'));
  });
});

// ---------------------------------------------------------------------------
describe('Container (nachgebautes Docker)', () => {
  let s;
  let docker;
  const projekt = () => zip({ 'package.json': '{"scripts":{"start":"node server.js"}}', 'server.js': '//' });
  const von = (id) => [...docker.container.values()].find((c) => c.name === `snaphost-app-${id}`);
  before(async () => { docker = await falschesDocker(); s = await starte({ docker }); });
  after(async () => { await s.stoppe(); await docker.stoppe(); });

  test('Papierkorb stoppt den Container, Wiederherstellen startet ihn wieder', async () => {
    const { id } = await s.deploy({ zip: projekt(), slug: 'server-app' });
    assert.equal((await s.app('server-app')).status, 'running');
    assert.match((await besuche('server-app')).text, /^Container/);
    fs.writeFileSync(s.pfad(id, 'data', 'app.db'), 'spielstände');
    await s.api('DELETE', '/apps/server-app');
    await bis(() => !von(id).server, 'Container gestoppt');
    const erg = await s.api('POST', '/trash/server-app/restore');
    assert.equal(erg.app.status, 'running');
    assert.match((await besuche('server-app')).text, /^Container/, 'neuer Port ist bekannt');
    assert.equal(docker.protokoll.filter((p) => p.startsWith('build')).length, 1, 'kein Neubau nötig');
    assert.equal(fs.readFileSync(s.pfad(id, 'data', 'app.db'), 'utf8'), 'spielstände');
    assert.equal((await s.api('POST', '/apps/server-app/restart')).status, 200);
    assert.match((await besuche('server-app')).text, /^Container/);
    assert.equal((await s.api('GET', '/home')).apps[0].liveStatus, 'running');
  });

  test('ist der Container weg, wird neu gebaut', async () => {
    const { id } = await s.app('server-app');
    await s.api('DELETE', '/apps/server-app');
    await bis(() => !von(id).server, 'Container gestoppt');
    docker.container.clear();
    docker.bauzeit = 400;
    const erg = await s.api('POST', '/trash/server-app/restore');
    assert.equal(erg.app.status, 'building', 'Antwort wartet nicht auf den Bau');
    await bis(async () => (await s.app('server-app')).status === 'running', 'Neubau');
    assert.match((await besuche('server-app')).text, /^Container/);
  });

  test('Neubau, Update und Rollback behalten den Port im Container', async () => {
    const port = (id) => von(id).auftrag.Env.find((e) => e.startsWith('PORT='));
    const { id } = await s.deploy({ zip: zip({ 'package.json': '{}', 'server.js': '//', 'deploy.json': '{"port":8080}' }), slug: 'port-app' });
    assert.equal(port(id), 'PORT=8080');
    const schritte = [
      () => s.api('POST', '/apps/port-app/rebuild'),
      () => s.deploy({ zip: projekt(), slug: 'port-app' }),
      () => s.api('POST', '/apps/port-app/rollback', { version: 1 })
    ];
    for (const schritt of schritte) {
      await schritt();
      assert.equal(port(id), 'PORT=8080');
      assert.match((await besuche('port-app')).text, /^Container/);
    }
    // App aus der Zeit vor der Spalte: der alte Container verrät den Port
    s.db.prepare('UPDATE apps SET container_port = NULL WHERE id = ?').run(id);
    await s.api('POST', '/apps/port-app/rebuild');
    assert.equal(port(id), 'PORT=8080');
    // Neuer Port zählt ab dem nächsten Bau, bis dahin bleibt die App erreichbar
    await s.api('PATCH', '/apps/port-app', { port: 9090 });
    assert.match((await besuche('port-app')).text, /^Container/);
    await s.api('POST', '/apps/port-app/rebuild');
    assert.equal(port(id), 'PORT=9090');
    await s.api('DELETE', '/apps/port-app?permanent=1');
  });

  test('Löschen während des Bauens lässt nichts weiterlaufen', async () => {
    docker.bauzeit = 700;
    const bau = s.deploy({ zip: projekt(), slug: 'im-bau' });
    const app = await bis(async () => (await s.app('im-bau')), 'App angelegt');
    await s.api('DELETE', '/apps/im-bau');
    await bau;
    await bis(() => von(app.id) && !von(app.id).server, 'Container nach dem Bau gestoppt');
    assert.equal((await s.api('GET', '/trash')).apps.length, 1);

    // Endgültig löschen, während ein Update baut
    await s.api('POST', '/trash/im-bau/restore');
    const update = s.deploy({ zip: projekt(), slug: 'im-bau' });
    await warte(200);
    const weg = await s.api('DELETE', '/apps/im-bau?permanent=1');
    await update;
    assert.equal(weg.status, 200);
    assert.equal(von(app.id), undefined);
    assert.ok(!fs.existsSync(s.pfad(app.id)));
    docker.bauzeit = 0;
  });

  test('Ablauf entfernt den Container, neue Laufzeit baut ihn wieder', async () => {
    const { id } = await s.app('server-app');
    s.db.prepare('UPDATE apps SET expires_at = ?, ttl = ? WHERE id = ?').run(vorTagen(1), '24h', id);
    await bis(async () => (await s.app('server-app')).status === 'expired' && !von(id), 'Ablauf');
    assert.equal(fs.readFileSync(s.pfad(id, 'data', 'app.db'), 'utf8'), 'spielstände');
    await s.api('PATCH', '/apps/server-app', { ttl: 'permanent' });
    await bis(async () => (await s.app('server-app')).status === 'running', 'wieder da');
    assert.match((await besuche('server-app')).text, /^Container/);
  });
});
