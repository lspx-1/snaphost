/** Funde der Prüfung vor dem Livegang: Absturz, verlorene Versionen, falsche App gelöscht, Rückweg zur alten Fassung. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
import { BASIS, PORT, besuche, bis, falschesDocker, neuerOrdner, seite, starte, warte } from './hilfe.js';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vorTagen = (n) => new Date(Date.now() - n * 86400000).toISOString();
const zip = (dateien) => {
  const z = new AdmZip();
  for (const [name, inhalt] of Object.entries(dateien)) z.addFile(name, Buffer.from(inhalt));
  return z.toBuffer();
};
const serverApp = (text) => zip({ 'package.json': '{"scripts":{"start":"node server.js"}}', 'server.js': `// ${text}` });
const lies = (...teile) => fs.readFileSync(path.join(...teile), 'utf8');

/** WebSocket-Anfrage als rohe Bytes, damit auch Umlaute in Kopfzeilen gehen. */
const upgrade = (slug, kopf = '', pfad = '/') => new Promise((ok) => {
  const s = net.connect(PORT, '127.0.0.1', () => s.write(Buffer.from(
    `GET ${pfad} HTTP/1.1\r\nHost: ${slug}.localhost:${PORT}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n${kopf}\r\n`, 'latin1'), () => ok(s)));
  s.on('error', () => ok(s));
});

// ---------------------------------------------------------------------------
describe('Absicherung ohne Docker', () => {
  let s;
  before(async () => { s = await starte(); });
  after(async () => { await s.stoppe(); });

  test('Umlaute in der internen Kopfzeile beenden den Server nicht', async () => {
    await s.deploy({ html: seite('Zu'), slug: 'abgeschlossen', password: 'geheim' });
    for (const wert of ['é'.repeat(64), 'é'.repeat(32), 'a'.repeat(64), '']) {
      (await upgrade('gibt-es-nicht', `x-snaphost-vorschau: ${wert}\r\n`)).resume();
      assert.equal((await besuche('abgeschlossen', { headers: { 'x-snaphost-vorschau': wert } })).status, 401);
    }
    await warte(200);
    assert.equal((await fetch(`${BASIS}/api/home`)).status, 401, s.ausgabe().slice(-400));
  });

  test('endgültig löschen: steht der Name online und im Papierkorb, braucht es die ID', async () => {
    const alt = await s.deploy({ html: seite('Alt'), slug: 'zweimal' });
    await s.api('DELETE', '/apps/zweimal');
    const neu = await s.deploy({ html: seite('Neu'), slug: 'zweimal' });
    for (const name of ['zweimal', 'Zweimal']) {
      const nein = await s.api('DELETE', `/apps/${name}?permanent=1`);
      assert.equal(nein.status, 409);
      assert.ok(nein.error.includes(alt.id) && nein.error.includes(neu.id), nein.error);
    }
    assert.match((await besuche('zweimal')).text, /Neu/);
    assert.equal((await s.api('GET', '/trash')).apps.length, 1);
    // Mit der ID geht beides, und ohne permanent ist der Name eindeutig
    assert.equal((await s.api('DELETE', `/apps/${alt.id}?permanent=1`)).status, 200);
    assert.match((await besuche('zweimal')).text, /Neu/);
    assert.equal((await s.api('DELETE', '/apps/zweimal?permanent=1')).status, 200);
    assert.ok(!fs.existsSync(s.pfad(neu.id)));
  });

  test('CLI nennt im Papierkorb die ID zum Löschen', async () => {
    const { id } = await s.deploy({ html: seite('CLI'), slug: 'cli-korb' });
    await s.api('DELETE', '/apps/cli-korb');
    const lauf = spawn(process.execPath, [path.join(WURZEL, 'bin', 'snaphost.js'), 'trash', '--server', BASIS, '--token', s.key], { cwd: s.dataDir });
    let text = '';
    lauf.stdout.on('data', (d) => { text += d; });
    await new Promise((r) => lauf.on('exit', r));
    assert.ok(text.includes(id), text);
    assert.match(text, /delete <ID> --permanent/);
    await s.api('DELETE', '/trash');
  });

  test('falsche Angaben beim Update ändern nichts', async () => {
    const { id } = await s.deploy({ html: seite('Echt 1'), slug: 'streng' });
    for (const falsch of [{ password: false }, { password: { a: 1 } }, { ttl: ['7d'] }, { title: { a: 1 } }, { port: 99999 }]) {
      const erg = await s.api('POST', '/apps/streng/deploy', { html: seite('Falsch'), ...falsch });
      assert.equal(erg.status, 400, JSON.stringify(falsch));
    }
    assert.match((await besuche('streng')).text, /Echt 1/);
    assert.equal((await s.app('streng')).version, 1);
    assert.deepEqual(fs.readdirSync(s.pfad(id)), ['content'], 'keine Reste');
    // Zahlen als Passwort gelten so, wie sie geschrieben sind
    assert.equal((await s.api('POST', '/apps/streng/deploy', { html: seite('Echt 2'), password: 1234 })).status, 200);
    assert.equal((await s.app('streng')).password, '1234');
    assert.match(lies(s.pfad(id), 'versions', 'v1', 'index.html'), /Echt 1/);
  });

  test('Datenbank voll: die alte Version bleibt online, keine Sicherung geht verloren', async () => {
    const { id } = await s.deploy({ html: seite('Voll 1'), slug: 'voll' });
    const sperre = (wann) => s.db.exec(`CREATE TRIGGER voll BEFORE ${wann} BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END`);
    for (const wann of ['INSERT ON deployments', 'UPDATE OF version ON apps']) {
      sperre(wann);
      const erg = await s.deploy({ html: seite('Voll 2'), slug: 'voll' });
      s.db.exec('DROP TRIGGER voll');
      assert.equal(erg.status, 400);
      assert.match(erg.error, /bisherige/);
      assert.match((await besuche('voll')).text, /Voll 1/);
      assert.equal((await s.app('voll')).version, 1);
    }
    assert.equal((await s.deploy({ html: seite('Voll 3'), slug: 'voll' })).version, 2);
    assert.match(lies(s.pfad(id), 'versions', 'v1', 'index.html'), /Voll 1/);
    // Beim Rollback genauso
    sperre('UPDATE OF version ON apps');
    assert.equal((await s.api('POST', '/apps/voll/rollback')).status, 400);
    s.db.exec('DROP TRIGGER voll');
    assert.match((await besuche('voll')).text, /Voll 3/);
    assert.equal((await s.api('POST', '/apps/voll/rollback')).version, 1);
    assert.match((await besuche('voll')).text, /Voll 1/);
    assert.match(lies(s.pfad(id), 'versions', 'v2', 'index.html'), /Voll 3/);
  });

  test('scheitert der Tausch der Dateien erst beim Festschreiben, kommen sie zurück', async () => {
    const { id } = await s.deploy({ html: seite('Fest 1'), slug: 'festschreiben' });
    // Eine aufgeschobene Prüfung schlägt erst beim COMMIT fehl, wie eine volle Platte
    s.db.exec(`PRAGMA foreign_keys = OFF; CREATE TABLE eltern (id INTEGER PRIMARY KEY);
      CREATE TABLE kind (e INTEGER REFERENCES eltern(id) DEFERRABLE INITIALLY DEFERRED);
      CREATE TRIGGER spaet AFTER INSERT ON deployments BEGIN INSERT INTO kind VALUES (99); END`);
    const erg = await s.deploy({ html: seite('Fest 2'), slug: 'festschreiben' });
    s.db.exec('DROP TRIGGER spaet; DROP TABLE kind; DROP TABLE eltern');
    assert.equal(erg.status, 400);
    assert.match((await besuche('festschreiben')).text, /Fest 1/);
    assert.equal((await s.app('festschreiben')).version, 1);
    await s.deploy({ html: seite('Fest 3'), slug: 'festschreiben' });
    assert.match(lies(s.pfad(id), 'versions', 'v1', 'index.html'), /Fest 1/);
  });

  test('der Platzhalter „(gesetzt)“ wird nie zum Passwort', async () => {
    await s.deploy({ html: seite('P1'), slug: 'platzhalter', password: 'echt-geheim' });
    const gelesen = (await s.api('GET', '/apps/platzhalter', undefined, { alsAgent: true })).app.password;
    assert.equal(gelesen, '(gesetzt)');
    await s.deploy({ html: seite('P2'), slug: 'platzhalter', password: gelesen });
    assert.equal((await s.api('POST', '/apps/platzhalter/deploy', { html: seite('P3'), password: gelesen }, { alsAgent: true })).status, 200);
    await s.deploy({ zip: zip({ 'index.html': seite('P4'), 'deploy.json': JSON.stringify({ password: gelesen }) }), slug: 'platzhalter' });
    assert.equal((await s.app('platzhalter')).password, 'echt-geheim');
    assert.equal((await s.app('platzhalter')).version, 4);
    // Eine neue App wäre damit nur scheinbar geschützt
    const vorher = fs.readdirSync(path.join(s.dataDir, 'apps')).length;
    assert.equal((await s.deploy({ html: seite('P5'), slug: 'platzhalter-neu', password: gelesen })).status, 400);
    assert.equal((await s.api('GET', '/apps/platzhalter-neu')).status, 404);
    assert.equal(fs.readdirSync(path.join(s.dataDir, 'apps')).length, vorher);
  });

  test('abgelaufene Apps sagen, bis wann ihre Dateien bleiben', async () => {
    const { id } = await s.deploy({ html: seite('Frist'), slug: 'mit-frist', ttl: '1h' });
    assert.equal((await s.app('mit-frist')).filesUntil, null);
    s.db.prepare('UPDATE apps SET expires_at = ? WHERE id = ?').run(vorTagen(1), id);
    const a = await bis(async () => { const x = await s.app('mit-frist'); return x.status === 'expired' && x; }, 'Ablauf');
    assert.equal(Math.round((Date.parse(a.filesUntil) - Date.now()) / 86400000), 14);
    s.db.prepare('UPDATE apps SET expired_at = ? WHERE id = ?').run(vorTagen(15), id);
    await bis(() => !fs.existsSync(s.pfad(id)), 'Dateien weg');
    assert.equal((await bis(async () => { const x = await s.app('mit-frist'); return x.filesUntil === null && x; }, 'Frist vorbei')).status, 'expired');
  });
});

// ---------------------------------------------------------------------------
describe('Absicherung mit Containern (nachgebautes Docker)', () => {
  let s;
  let docker;
  /** Startet die Arbeit und wartet, bis Docker wirklich baut. Antwort: das Versprechen der Arbeit. */
  const mitBau = async (arbeit) => {
    const baut = () => docker.protokoll.filter((p) => p.startsWith('build')).length;
    const vorher = baut();
    const lauf = arbeit();
    await bis(() => baut() > vorher, 'Bau läuft');
    return { lauf };
  };
  before(async () => { docker = await falschesDocker(); s = await starte({ docker }); });
  after(async () => { await s.stoppe(); await docker.stoppe(); });

  test('„Dauerhaft“ während eines Updates bleibt dauerhaft', async () => {
    await s.deploy({ zip: serverApp('L1'), slug: 'laufzeit', ttl: '1h' });
    docker.bauzeit = 500;
    const arbeiten = [
      () => s.deploy({ zip: serverApp('L2'), slug: 'laufzeit' }), () => s.api('POST', '/apps/laufzeit/rebuild'),
      () => s.api('POST', '/apps/laufzeit/rollback'), () => s.deploy({ zip: serverApp('L3'), slug: 'laufzeit', ttl: '7d' })
    ];
    for (const arbeit of arbeiten) {
      await s.api('PATCH', '/apps/laufzeit', { ttl: '1h' });
      const { lauf } = await mitBau(arbeit);
      assert.equal((await s.api('PATCH', '/apps/laufzeit', { ttl: 'permanent', title: 'Umbenannt' })).app.expires_at, null);
      assert.equal((await lauf).status < 300, true);
      const a = await s.app('laufzeit');
      assert.deepEqual([a.status, a.ttl, a.expires_at, a.title], ['running', 'permanent', null, 'Umbenannt']);
    }
    docker.bauzeit = 0;
    // Eine mitgegebene Laufzeit gilt weiterhin
    const mit = await s.deploy({ zip: serverApp('L4'), slug: 'laufzeit', ttl: '7d' });
    assert.ok(Date.parse(mit.expiresAt) > Date.now() + 6 * 86400000);
    assert.equal((await s.app('laufzeit')).expires_at, mit.expiresAt);
  });

  test('Ende mitten im Bauen: Version und Inhalt passen zusammen, keine Sicherung geht verloren', async () => {
    const { id } = await s.deploy({ zip: serverApp('B1'), slug: 'abbruch' });
    fs.writeFileSync(s.pfad(id, 'data', 'app.db'), 'spielstände');
    const mittendrin = async (arbeit) => {
      docker.bauzeit = 3000;
      const { lauf } = await mitBau(() => arbeit().catch(() => {}));
      await s.stoppe({ behalten: true });
      await lauf;
      docker.bauzeit = 0;
      s = await starte({ docker, dataDir: s.dataDir });
      return s.app('abbruch');
    };

    let a = await mittendrin(() => s.deploy({ zip: serverApp('B2'), slug: 'abbruch' }));
    assert.deepEqual([a.version, a.status], [2, 'error']);
    assert.match(a.status_message, /neu bauen/);
    assert.match(lies(s.pfad(id), 'content', 'server.js'), /B2/);
    assert.equal((await s.deploy({ zip: serverApp('B3'), slug: 'abbruch' })).version, 3);
    assert.match(lies(s.pfad(id), 'versions', 'v1', 'server.js'), /B1/);
    assert.match(lies(s.pfad(id), 'versions', 'v2', 'server.js'), /B2/);
    assert.match((await besuche('abbruch')).text, /^Container/);

    a = await mittendrin(() => s.api('POST', '/apps/abbruch/rollback', { version: 1 }));
    assert.deepEqual([a.version, a.status], [1, 'error']);
    assert.equal((await s.api('POST', '/apps/abbruch/rebuild')).status, 200);
    assert.match((await besuche('abbruch')).text, /^Container/);
    assert.equal((await s.api('POST', '/apps/abbruch/rollback', { version: 3 })).version, 3);
    assert.match(lies(s.pfad(id), 'content', 'server.js'), /B3/);

    a = await mittendrin(() => s.api('POST', '/apps/abbruch/rebuild'));
    assert.deepEqual([a.version, a.status], [3, 'error']);
    assert.equal((await s.api('POST', '/apps/abbruch/restart')).status, 200);
    assert.match((await besuche('abbruch')).text, /^Container/);
    assert.equal(lies(s.pfad(id), 'data', 'app.db'), 'spielstände');
  });

  test('Rollback zwischen Webseite und Server-App stellt auch die Art zurück', async () => {
    const { id } = await s.deploy({ zip: serverApp('GEHEIMER QUELLCODE'), slug: 'wechsel' });
    await s.deploy({ html: seite('Nur HTML'), slug: 'wechsel' });
    assert.equal((await s.app('wechsel')).type, 'static');
    assert.ok(![...docker.container.values()].some((c) => c.name.endsWith(id)), 'Container der alten Fassung ist weg');
    await s.api('POST', '/apps/wechsel/rollback');
    assert.equal((await s.app('wechsel')).type, 'docker');
    assert.match((await besuche('wechsel', { pfad: '/server.js' })).text, /^Container/, 'kein Quellcode');
    await s.api('POST', '/apps/wechsel/rollback', { version: 2 });
    const a = await s.app('wechsel');
    assert.deepEqual([a.type, a.status, a.container_id], ['static', 'running', null]);
    assert.match((await besuche('wechsel')).text, /Nur HTML/);

    // Versionen aus der Zeit vor der Spalte: die Art ergibt sich aus den Dateien
    s.db.prepare('UPDATE deployments SET type = NULL WHERE app_id = ?').run(id);
    await s.api('POST', '/apps/wechsel/rollback', { version: 1 });
    assert.equal((await s.app('wechsel')).type, 'docker');
  });

  test('eine von Hand gewählte Art überlebt den Rollback', async () => {
    const vite = (t) => zip({ 'package.json': '{}', 'index.html': seite(t) });
    const { id } = await s.deploy({ zip: vite('Seite 1'), slug: 'von-hand', type: 'static' });
    await s.deploy({ zip: vite('Seite 2'), slug: 'von-hand', type: 'static' });
    for (const alt of [false, true]) {
      if (alt) s.db.prepare('UPDATE deployments SET type = NULL WHERE app_id = ?').run(id);
      for (const v of [1, 2]) {
        await s.api('POST', '/apps/von-hand/rollback', { version: v });
        assert.equal((await s.app('von-hand')).type, 'static');
        assert.match((await besuche('von-hand')).text, new RegExp(`Seite ${v}`));
      }
    }
  });

  test('eine WebSocket-Verbindung, die hart abbricht, beendet den Server nicht', async () => {
    const { id } = await s.deploy({ zip: serverApp('WS'), slug: 'ws-app', password: 'x' });
    const c = [...docker.container.values()].find((k) => k.name.endsWith(id));
    const offen = []; // Verbindungen im Container, der nie antwortet
    c.server.on('upgrade', (req, socket) => { offen.push(socket.on('error', () => {})); });
    const auth = `Authorization: Basic ${Buffer.from('x:x').toString('base64')}\r\n`;
    for (const kopf of [auth, '']) {
      for (let i = 0; i < 20; i++) {
        const v = await upgrade('ws-app', kopf);
        if (i % 2) await warte(15);
        v.resetAndDestroy();
      }
    }
    await warte(300);
    assert.ok(offen.length, 'Anfragen kommen im Container an');
    offen.forEach((o) => o.destroy());
    assert.equal((await fetch(`${BASIS}/api/home`).catch(() => ({}))).status, 401, s.ausgabe().slice(-600));
  });
});

// ---------------------------------------------------------------------------
describe('Rückweg zur alten Fassung', () => {
  test('der Befehl aus ARCHITECTURE.md nimmt Papierkorb-Apps den Ablauf, sonst nichts', async () => {
    const s = await starte();
    const korb = await s.deploy({ html: seite('Korb'), slug: 'rueck-korb', ttl: '1h' });
    const live = await s.deploy({ html: seite('Live'), slug: 'rueck-live', ttl: '1h' });
    await s.api('DELETE', '/apps/rueck-korb');
    await s.stoppe({ behalten: true });

    const code = /node -e '([^']+)'/.exec(lies(WURZEL, 'ARCHITECTURE.md'))?.[1];
    assert.ok(code, 'Befehl steht in der Doku');
    fs.mkdirSync(path.join(s.dataDir, 'data'));
    fs.renameSync(path.join(s.dataDir, 'snaphost.db'), path.join(s.dataDir, 'data', 'snaphost.db'));
    const lauf = spawn(process.execPath, ['-e', code], { cwd: s.dataDir });
    assert.equal(await new Promise((r) => lauf.on('exit', r)), 0);

    const db = new DatabaseSync(path.join(s.dataDir, 'data', 'snaphost.db'));
    // Abfrage des alten Janitors, einen Tag später
    const faellig = db.prepare("SELECT id FROM apps WHERE expires_at IS NOT NULL AND expires_at <= ? AND status != 'expired'").all(vorTagen(-1)).map((a) => a.id);
    db.close();
    assert.deepEqual(faellig, [live.id]);
    assert.ok(korb.id);
    fs.rmSync(s.dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
});

// ---------------------------------------------------------------------------
describe('Vorschau und Heimnetz', () => {
  test('Namen, die ins eigene Netz zeigen, sind gesperrt', async (t) => {
    const dataDir = process.env.DATA_DIR = neuerOrdner();
    const { bereiteVor } = await import('../src/services/aufnahme.js');
    const { db } = await import('../src/db.js');
    t.after(() => { db.close(); fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
    const ziele = {
      'router.example': ['192.168.178.43'], 'gemischt.example': ['93.184.216.34', '10.0.0.5'], 'lokal6.example': ['fd00::1'], 'verpackt.example': ['::ffff:192.168.0.1'],
      'schleife.example': ['::1'], 'offen.example': ['93.184.216.34', '2606:2800:220:1::1']
    };
    let fragen = 0;
    t.mock.method(dns.promises, 'lookup', async (name) => {
      fragen++;
      if (!ziele[name]) throw Object.assign(new Error('unbekannt'), { code: 'ENOTFOUND' });
      return ziele[name].map((address) => ({ address, family: net.isIP(address) }));
    });

    // Ein Browser zum Nachbauen: nur die Anfragen, die er stellen würde
    let hoerer;
    const antworten = new Map();
    const v = {
      hoere: (fn) => { hoerer = fn; },
      ruf: async (method, p = {}) => {
        if (p.requestId) antworten.set(p.requestId, method);
        return { targetInfos: [], targetId: 'seite', sessionId: 'sitzung', browserContextId: 'kontext' };
      }
    };
    const browser = { v };
    await bereiteVor(browser);
    const frage = async (url, resourceType = 'Document', frameId = 'seite') => {
      browser.lauf ??= { app: { subdomain: 'meine' }, seite: { targetId: 'seite' }, bytes: 0 };
      const requestId = `${url} ${resourceType} ${frameId}`;
      hoerer({ method: 'Fetch.requestPaused', params: { requestId, resourceType, frameId, request: { url, method: 'GET', headers: {} } } });
      return bis(() => antworten.get(requestId), requestId, 2000);
    };
    for (const name of ['router', 'gemischt', 'lokal6', 'verpackt', 'schleife', 'gibtsnicht']) {
      assert.equal(await frage(`http://${name}.example/`), 'Fetch.failRequest', name);
      assert.ok(browser.lauf.dokument.fehler, name);
    }
    assert.equal(await frage('http://router.example/bild.png', 'Image'), 'Fetch.failRequest');
    assert.equal(await frage('http://router.example/', 'Document', 'eingebettet'), 'Fetch.failRequest');
    const bisher = fragen;
    assert.equal(await frage('https://offen.example/'), 'Fetch.continueRequest');
    assert.equal(await frage('https://offen.example/schrift.woff2', 'Font'), 'Fetch.continueRequest');
    assert.equal(fragen, bisher + 1, 'jeder Name wird je Aufnahme nur einmal gefragt');
    assert.equal(await frage('https://93.184.216.34/'), 'Fetch.continueRequest');
    assert.equal(await frage('https://192.168.178.43/'), 'Fetch.failRequest');
  });
});
