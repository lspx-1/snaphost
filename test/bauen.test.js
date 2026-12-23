import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import AdmZip from 'adm-zip';
import { fileURLToPath } from 'node:url';
import { BASIS, besuche, bis, falschesDocker, neuerOrdner, seite, starte } from './hilfe.js';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'snaphost.js');
const zip = (dateien) => {
  const z = new AdmZip();
  for (const [name, inhalt] of Object.entries(dateien)) z.addFile(name, Buffer.from(inhalt));
  return z.toBuffer();
};
/** tool(name, args) → Text der Antwort, Fehler werden geworfen */
const werkzeug = (s) => async (name, args = {}) => {
  const res = await fetch(`${BASIS}/mcp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  });
  const { result } = await res.json();
  if (result.isError) throw new Error(result.content[0].text);
  return result.content[0].text;
};
const lies = (s, id, name) => fs.readFileSync(s.pfad(id, 'content', name), 'utf8');

// ---------------------------------------------------------------------------
describe('Dateien ansehen und ändern', () => {
  let s;
  let tool;
  let id;
  const eigen = neuerOrdner();
  before(async () => {
    s = await starte();
    tool = werkzeug(s);
    ({ id } = await s.deploy({
      slug: 'quiz', title: 'Quiz', type: 'static',
      zip: zip({
        'index.html': seite('Quiz'), 'js/spiel.js': 'let punkte = 0;\nlet leben = 3;\nstart();\n', 'win.txt': 'eins\r\nzwei\r\ndrei\r\n',
        'bild.bin': Buffer.from([0, 1, 2, 255]), 'lang.js': `${'a'.repeat(9000)}NADEL${'b'.repeat(9000)}`,
        'deploy.json': '{\n  "name": "Quiz",\n  "ttl": "1h",\n  "password": "geheim-pw",\n  "env": { "API_KEY": "sk-streng-geheim" }\n}', '.env': 'TOKEN=abc-geheim\n# Hinweis\nLEER=\n'
      })
    }));
    await s.api('PATCH', '/apps/quiz', { password: '', ttl: 'permanent', title: 'Mein Quiz' });
  });
  after(async () => {
    await s.stoppe();
    (await import('../src/db.js')).db.close();
    fs.rmSync(eigen, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  test('auflisten, lesen und suchen, geheime Werte bleiben verdeckt', async () => {
    const liste = await tool('list_files', { app: 'quiz' });
    assert.match(liste, /^quiz, Version 1, Webseite, 7 Dateien/);
    assert.match(liste, /\njs\/spiel\.js {2}\d+ B/);
    assert.match(await tool('list_files', { app: 'quiz', folder: 'js/' }), /1 Dateien/);

    assert.equal(await tool('read_file', { app: 'quiz', path: 'js/spiel.js' }), '[js/spiel.js, Version 1, Zeilen 1 bis 3 von 3]\nlet punkte = 0;\nlet leben = 3;\nstart();');
    assert.match(await tool('read_file', { app: 'quiz', path: './js/spiel.js', from_line: 2, to_line: 2 }), /Zeilen 2 bis 2 von 3, weiter mit from_line: 3\]\nlet leben = 3;$/);
    await assert.rejects(tool('read_file', { app: 'quiz', path: 'js/spiel.js', from_line: 9 }), /nur 3 Zeilen/);
    await assert.rejects(tool('read_file', { app: 'quiz', path: 'bild.bin' }), /keine Textdatei/);
    await assert.rejects(tool('read_file', { app: 'quiz', path: 'js' }), /ist ein Ordner/);
    await assert.rejects(tool('read_file', { app: 'quiz', path: 'fehlt.js' }), /list_files/);
    await assert.rejects(tool('read_file', { app: 'quiz', path: 'index.html', version: 7 }), /Vorhanden: 1/);

    const manifest = await tool('read_file', { app: 'quiz', path: 'deploy.json' });
    assert.ok(!/geheim-pw|streng/.test(manifest), manifest);
    assert.match(manifest, /"API_KEY": "\(gesetzt\)"/);
    assert.match(manifest, /"name": "Quiz"/);
    assert.match(await tool('read_file', { app: 'quiz', path: '.env' }), /TOKEN=\(gesetzt\)\n# Hinweis\nLEER=$/);

    process.env.DATA_DIR = eigen; // der Dienst legt beim Laden seine Datenbank an
    const { withoutSecrets } = await import('../src/services/dateien.js');
    assert.equal(withoutSecrets('.env', 'A=1\n# ALT=geheim1\n#B = geheim2\nDB: geheim3\n# Nur ein Hinweis\n# frueher war KEY=geheim4\nMEHR="eins\nzwei"\nLEER=\n'), 'A=(gesetzt)\n# ALT=(gesetzt)\n#B = (gesetzt)\nDB: (gesetzt)\n# Nur ein Hinweis\n# frueher war KEY=(gesetzt)\nMEHR=(gesetzt)\nLEER=\n');
    assert.equal(withoutSecrets('deploy.json', '{"name": "X", "env": {"A": "geheim", "\\u0042": 12345, "a.b": "x\\"y"}, "password":"pw"}'), '{"name": "X", "env": {"A": "(gesetzt)", "\\u0042": "(gesetzt)", "a.b": "(gesetzt)"}, "password":"(gesetzt)"}');
    // Eine riesige deploy.json hält nicht den ganzen Server an
    const riesig = JSON.stringify({ name: 'Riesig', env: Object.fromEntries(Array.from({ length: 60000 }, (_, i) => [`NAME_${i}`, `geheim-${i}`])) });
    const start = performance.now();
    assert.doesNotMatch(withoutSecrets('deploy.json', riesig), /geheim/);
    assert.ok(performance.now() - start < 1500, `${Math.round(performance.now() - start)} ms`);

    assert.match(await tool('search_files', { app: 'quiz', text: 'LEBEN' }), /js\/spiel\.js:2: let leben = 3;/);
    assert.match(await tool('search_files', { app: 'quiz', text: 'LEBEN', exact_case: true }), /^Nichts gefunden/);
    const lang = await tool('search_files', { app: 'quiz', text: 'nadel' });
    assert.ok(lang.includes('NADEL') && lang.length < 600);
    assert.match(await tool('search_files', { app: 'quiz', text: 'abc-geheim' }), /^Nichts gefunden/);
    assert.match(await tool('search_files', { app: 'quiz', text: 'streng' }), /^Nichts gefunden/);
  });

  test('Pfadtricks werden abgewiesen', async () => {
    const boese = ['../../../snaphost.db', '..\\..\\x', '/etc/passwd', 'C:/Windows/win.ini', 'js/../../x', 'js//a', '', ' ', 'a\u0000b', './../x'];
    for (const p of boese) {
      assert.equal((await s.api('GET', `/apps/quiz/files/content?path=${encodeURIComponent(p)}`)).status, 400, p);
      assert.equal((await s.api('POST', '/apps/quiz/files/edit', { edits: [{ path: p, content: 'x' }] })).status, 400, p);
    }
    assert.equal((await s.api('GET', '/apps/quiz/files?version=../../x')).status, 404);
    // Verknüpfung aus der App hinaus: weder lesen noch hineinschreiben, auch nicht mitkopieren
    const draussen = path.join(s.dataDir, 'draussen');
    fs.mkdirSync(draussen);
    fs.writeFileSync(path.join(draussen, 'geheim.txt'), 'nicht zeigen');
    fs.symlinkSync(draussen, s.pfad(id, 'content', 'tuer'), 'junction');
    await assert.rejects(tool('read_file', { app: 'quiz', path: 'tuer/geheim.txt' }), /Verknüpfung/);
    await assert.rejects(tool('edit_files', { app: 'quiz', edits: [{ path: 'tuer/neu.txt', content: 'x' }] }), /Verknüpfung/);
    assert.match(await tool('search_files', { app: 'quiz', text: 'nicht zeigen' }), /^Nichts gefunden/);
    await assert.rejects(tool('deploy', { from_app: 'quiz' }), /aus der App hinaus/);
    assert.deepEqual(fs.readdirSync(draussen), ['geheim.txt']);
    // Wegnehmen geht: nur die Verknüpfung, nicht was dahinter liegt
    await assert.rejects(tool('edit_files', { app: 'quiz', edits: [{ path: 'tuer/geheim.txt', delete: true }] }), /Verknüpfung/);
    await tool('edit_files', { app: 'quiz', edits: [{ path: 'tuer', delete: true }] });
    assert.ok(!fs.existsSync(s.pfad(id, 'content', 'tuer')));
    assert.deepEqual(fs.readdirSync(draussen), ['geheim.txt']);
    await tool('rollback_app', { app: 'quiz' });
    fs.rmSync(s.pfad(id, 'content', 'tuer'), { recursive: true, force: true });
    fs.rmSync(s.pfad(id, 'versions', 'v2'), { recursive: true });
    s.db.prepare('DELETE FROM deployments WHERE app_id = ? AND version = 2').run(id);
    assert.deepEqual(fs.readdirSync(draussen), ['geheim.txt']);
  });

  test('falsche Eingaben sind ein klares Nein und kein Fehler des Servers', async () => {
    const boese = { toString: 1 };
    for (const [m, p, b] of [
      ['POST', '/apps/quiz/files/edit', { edits: [{ path: 'x.txt', content: 'x' }], expected_version: boese }], ['POST', '/apps/quiz/files/edit', { edits: [{ path: 'x.txt', content: 'x' }], expected_version: 'neu' }],
      ['POST', '/apps/quiz/copy', { expected_version: boese }], ['PATCH', '/apps/quiz/env', { remove: [boese] }], ['PATCH', '/apps/quiz/env', { remove: boese }],
      ['POST', '/apps/quiz/look', { device: boese }], ['PATCH', '/apps', { apps: ['quiz'], ttl: boese }], ['PATCH', '/apps', { apps: [boese], ttl: '7d' }], ['PATCH', '/apps/quiz', { ttl: boese }]
    ]) {
      const r = await s.api(m, p, b);
      assert.equal(r.status, 400, `${p} ${JSON.stringify(b)}: ${r.status} ${r.error}`);
    }
    assert.equal((await s.app('quiz')).version, 1);
  });

  test('Webseite oder Server-App? app.js neben index.html ist meist eine Webseite', async () => {
    const js = "document.querySelector('h1').textContent = 'Hallo';";
    const art = async (slug, dateien, mehr = {}) => { const r = await s.deploy({ slug, zip: zip(dateien), ...mehr }); return (await s.app(slug))?.type || r.error; };
    const html = seite('Seite');
    assert.equal(await art('mit-skript', { 'index.html': html, 'app.js': js }), 'static');
    assert.match((await besuche('mit-skript')).text, /Seite/);
    assert.equal(await art('mit-skript', { 'index.html': html, 'app.js': `${js}//2` }), 'static');
    // Code für Node bleibt eine Server-App, sonst läge er offen im Netz
    for (const [slug, code] of [['knoten-a', "const http = require('http');"], ['knoten-b', "import express from 'express';"], ['knoten-c', 'app.listen(process.env.PORT)']]) assert.equal(await art(slug, { 'index.html': html, 'app.js': code }), 'docker', slug);
    assert.equal(await art('nur-app', { 'app.js': js }), 'docker');
    assert.equal(await art('mit-paket', { 'index.html': html, 'app.js': js, 'package.json': '{}' }), 'docker');
    // Einmal von Hand gewählt, gilt es auch bei der nächsten Version ohne Angabe
    const paket = { 'index.html': html, 'app.js': js, 'package.json': '{}' };
    assert.equal(await art('gewaehlt', paket, { type: 'static' }), 'static');
    assert.equal(await art('gewaehlt', paket), 'static');
    assert.equal(await art('gewaehlt', paket, { type: 'auto' }), 'static');
    assert.equal(await art('gewaehlt', { ...paket, 'server.js': '1' }), 'docker', 'jetzt ist wirklich ein Server dabei');
    assert.equal(await art('gewaehlt', { 'index.html': html }), 'static', 'und jetzt nicht mehr');
    // Server-Apps von früher, die nach den neuen Regeln eine Seite wären, bleiben, was sie sind
    s.db.prepare("UPDATE apps SET type = 'docker' WHERE subdomain = 'mit-skript'").run();
    assert.equal(await art('mit-skript', { 'index.html': html, 'app.js': js }), 'docker');
    assert.equal(await art('mit-skript', { 'index.html': html, 'app.js': js }, { type: 'static' }), 'static');
    // Der Typ in deploy.json zählt auch bei einer neuen Version
    assert.equal(await art('mit-skript', { 'index.html': html, 'deploy.json': '{"type":"docker"}' }), 'docker');
  });

  test('mehrere Änderungen ergeben genau eine Version, Einstellungen bleiben', async () => {
    const edits = [
      { path: 'js/spiel.js', old_text: 'let leben = 3;', new_text: 'let leben = 5; // $& $1' },
      { path: 'js/spiel.js', old_text: 'start();', new_text: 'start(leben);' },
      { path: 'win.txt', old_text: 'eins\nzwei', new_text: 'eins\nzwei\nzweieinhalb' },
      { path: 'neu/tief/a.css', content: 'body{}' },
      { path: 'bild.bin', delete: true }
    ];
    const probe = await tool('edit_files', { app: 'quiz', edits, expected_version: 1, dry_run: true });
    assert.match(probe, /^Probelauf für Version 1/);
    assert.match(probe, /-let leben = 3;\n-start\(\);\n\+let leben = 5; \/\/ \$& \$1/);
    assert.equal((await s.app('quiz')).version, 1);
    assert.ok(!fs.existsSync(s.pfad(id, 'content', 'neu')));

    const alterStand = lies(s, id, 'js/spiel.js');
    const erg = await tool('edit_files', { app: 'quiz', edits, expected_version: 1 });
    assert.match(erg, /hat jetzt Version 2/);
    assert.match(erg, /js\/spiel\.js {2}geändert, \+2 -2 Zeilen/);
    assert.equal(lies(s, id, 'js/spiel.js'), 'let punkte = 0;\nlet leben = 5; // $& $1\nstart(leben);\n');
    assert.equal(lies(s, id, 'win.txt'), 'eins\r\nzwei\r\nzweieinhalb\r\ndrei\r\n');
    assert.equal(lies(s, id, 'neu/tief/a.css'), 'body{}');
    assert.ok(!fs.existsSync(s.pfad(id, 'content', 'bild.bin')));
    // Die alte Version ist unberührt, obwohl sich beide Versionen Dateien teilen
    assert.equal(fs.readFileSync(s.pfad(id, 'versions', 'v1', 'js', 'spiel.js'), 'utf8'), alterStand);
    assert.ok(fs.existsSync(s.pfad(id, 'versions', 'v1', 'bild.bin')));
    // deploy.json sagt noch 1h, Passwort und alten Namen: gilt nicht noch einmal
    const app = await s.app('quiz');
    assert.deepEqual([app.version, app.title, app.password, app.expires_at, app.type], [2, 'Mein Quiz', null, null, 'static']);
    assert.equal((await s.api('GET', '/apps/quiz/deployments')).deployments.length, 2);
    assert.equal((await besuche('quiz')).status, 200);

    await s.api('POST', '/apps/quiz/rollback', {});
    assert.equal(lies(s, id, 'js/spiel.js'), alterStand);
    await s.api('POST', '/apps/quiz/rollback', { version: 2 });
  });

  test('alles oder nichts, auch bei gleichzeitigen Änderungen', async () => {
    const vorher = lies(s, id, 'js/spiel.js');
    await assert.rejects(tool('edit_files', { app: 'quiz', edits: [{ path: 'js/spiel.js', content: 'kaputt' }, { path: 'win.txt', old_text: 'gibtsnicht', new_text: '' }, { path: 'fehlt', delete: true }] }), /Nichts geändert\. Änderung 2: .*Änderung 3: /);
    await assert.rejects(tool('edit_files', { app: 'quiz', edits: [{ path: 'js/spiel.js', old_text: 'let', new_text: 'var' }] }), /2 Mal vor/);
    await assert.rejects(tool('edit_files', { app: 'quiz', edits: [{ path: 'js/spiel.js', content: vorher }] }), /schon genau so/);
    await assert.rejects(tool('edit_files', { app: 'quiz', edits: [{ path: 'js/spiel.js', content: 'x', delete: true }] }), /genau eines/);
    await assert.rejects(tool('edit_files', { app: 'quiz', expected_version: 1, edits: [{ path: 'js/spiel.js', content: 'x' }] }), /inzwischen Version 2, nicht 1/);
    await assert.rejects(tool('edit_files', { app: 'quiz', edits: [{ path: 'index.html', delete: true }] }), /keine Startseite mehr/);
    await assert.rejects(tool('edit_files', { app: 'quiz', edits: [{ path: 'deploy.json', content: '{"env":{"API_KEY":"(gesetzt)"}}' }] }), /set_env/);
    assert.equal(lies(s, id, 'js/spiel.js'), vorher);
    assert.equal((await s.app('quiz')).version, 2);
    assert.deepEqual(fs.readdirSync(s.pfad(id)).filter((n) => n.startsWith('upload-')), []);

    // Zwei Agenten mit demselben Stand: genau einer gewinnt
    const beide = await Promise.allSettled(['A', 'B'].map((x) => tool('edit_files', { app: 'quiz', expected_version: 2, edits: [{ path: 'sieger.txt', content: x }] })));
    assert.deepEqual(beide.map((b) => b.status).sort(), ['fulfilled', 'rejected']);
    assert.equal((await s.app('quiz')).version, 3);
  });

  test('eine Seite bleibt eine Seite, auch mit app.js und package.json', async () => {
    await tool('edit_files', { app: 'quiz', edits: [{ path: 'app.js', content: '1' }, { path: 'package.json', content: '{}' }] });
    const app = await s.app('quiz');
    assert.deepEqual([app.type, app.status, app.version], ['static', 'running', 4]);
  });

  test('ZIP mit Unterordner: neue Dateien oben würden die Seite verstecken', async () => {
    await s.deploy({ slug: 'im-ordner', zip: zip({ 'projekt/index.html': seite('Tief') }) });
    assert.match(await tool('list_files', { app: 'im-ordner' }), /Besucher sehen den Ordner projekt\//);
    await assert.rejects(tool('edit_files', { app: 'im-ordner', edits: [{ path: 'stil.css', content: 'x' }] }), /fängt also mit "projekt\/" an/);
    await tool('edit_files', { app: 'im-ordner', edits: [{ path: 'projekt/stil.css', content: 'x' }] });
    assert.match((await besuche('im-ordner')).text, /Tief/);
  });

  test('geänderte deploy.json: nur das Neue darin gilt', async () => {
    await tool('edit_files', { app: 'quiz', edits: [{ path: 'deploy.json', old_text: '"ttl": "1h",', new_text: '"ttl": "1h", "spa": true,' }] });
    const app = await s.app('quiz');
    assert.deepEqual([app.spa, app.title, app.expires_at, app.password], [1, 'Mein Quiz', null, null]);
  });

  test('Versionen vergleichen', async () => {
    const d = await tool('diff_versions', { app: 'quiz', from: 1, to: 2 });
    assert.match(d, /^quiz, Version 1 gegen 2\. Gespeichert: 1, 2, 3, 4, 5/);
    assert.match(d, /bild\.bin {2}gelöscht/);
    assert.match(d, /neu\/tief\/a\.css {2}neu, \+1 -0/);
    assert.match(d, /-let leben = 3;/);
    const nurEine = await tool('diff_versions', { app: 'quiz', from: 1, to: 2, path: 'win.txt' });
    assert.match(nurEine, /1 Datei anders/);
    assert.match(nurEine, /Zeile 1:\n eins\n zwei\n\+zweieinhalb\n drei/);
    assert.match(await tool('diff_versions', { app: 'quiz' }), /Version 4 gegen 5/);
    const geheim = await tool('diff_versions', { app: 'quiz', from: 4, to: 5 });
    assert.ok(!/streng|geheim-pw/.test(geheim));
    await assert.rejects(tool('diff_versions', { app: 'quiz', from: 77 }), /nicht gespeichert/);
  });

  test('Testkopie und zurück', async () => {
    await s.api('PATCH', '/apps/quiz', { password: 'nur-wir' });
    const kopie = JSON.parse(await tool('deploy', { from_app: 'quiz' }));
    assert.equal(kopie.subdomain, 'quiz-test');
    assert.equal(kopie.passwordProtected, true);
    assert.ok(kopie.expiresAt, 'läuft von selbst ab');
    assert.ok(Date.parse(kopie.expiresAt) - Date.now() < 86500000);
    assert.equal((await besuche('quiz-test')).status, 401, 'nichts Geschütztes liegt offen');
    assert.equal((await s.app('quiz-test')).title, 'Mein Quiz (Test)');
    assert.equal(JSON.parse(await tool('get_app', { app: 'quiz-test' })).copyOf, 'quiz');
    assert.deepEqual(fs.readdirSync(path.join(s.dataDir, 'temp')).filter((n) => n.startsWith('kopie-')), []);

    await tool('edit_files', { app: 'quiz-test', edits: [{ path: 'js/spiel.js', content: 'probe\n' }] });
    assert.notEqual(lies(s, id, 'js/spiel.js'), 'probe\n', 'das Original bleibt, wie es ist');
    const gegen = await tool('diff_versions', { app: 'quiz', with_app: 'quiz-test' });
    assert.match(gegen, /1 Datei anders/);
    const vorher = await s.app('quiz');
    await tool('deploy', { from_app: 'quiz-test', slug: 'quiz' });
    const nachher = await s.app('quiz');
    assert.equal(lies(s, id, 'js/spiel.js'), 'probe\n');
    assert.equal(nachher.version, vorher.version + 1);
    for (const k of ['title', 'password', 'expires_at', 'type', 'folder_id', 'id']) assert.equal(nachher[k], vorher[k], k);

    // Das Original hat sich seither geändert: nicht still überschreiben
    await tool('edit_files', { app: 'quiz-test', edits: [{ path: 'js/spiel.js', content: 'zweite Probe\n' }] });
    await tool('edit_files', { app: 'quiz', edits: [{ path: 'wichtig.txt', content: 'x' }] });
    await assert.rejects(tool('deploy', { from_app: 'quiz-test', slug: 'quiz' }), /gingen verloren.*expected_version: 7/);
    await tool('deploy', { from_app: 'quiz-test', slug: 'quiz', expected_version: 7 });
    assert.equal(lies(s, id, 'js/spiel.js'), 'zweite Probe\n');

    // Fremde App als Ziel nur mit Absicht, und dann nicht offen
    await s.deploy({ slug: 'fremd', html: seite('Fremd') });
    await assert.rejects(tool('deploy', { from_app: 'quiz', slug: 'fremd' }), /keine Testkopie/);
    await tool('deploy', { from_app: 'quiz', slug: 'fremd', expected_version: 1 });
    assert.equal((await besuche('fremd')).status, 401);
    await assert.rejects(tool('deploy', { from_app: 'quiz', slug: 'quiz' }), /dieselbe App/);
    await assert.rejects(tool('deploy', { from_app: 'gibtsnicht' }), /nicht gefunden/);
    // Kopie auffrischen
    await tool('deploy', { from_app: 'quiz', slug: 'quiz-test' });
    assert.match(await tool('diff_versions', { app: 'quiz', with_app: 'quiz-test' }), /Kein Unterschied/);
  });

  test('Notiz und Ordner auf dem PC', async () => {
    const app = JSON.parse(await tool('update_app', { app: 'quiz', note: 'Quiz für die 9b.\r\nOffen: Töne', source: 'C:\\dev\\quiz' }));
    assert.equal(app.note, 'Quiz für die 9b.\nOffen: Töne');
    const g = JSON.parse(await tool('get_app', { app: 'quiz' }));
    assert.deepEqual([g.note, g.source, g.sourceOutdated], ['Quiz für die 9b.\nOffen: Töne', 'C:\\dev\\quiz', undefined]);
    assert.equal((await s.api('PATCH', '/apps/quiz', { note: 'x'.repeat(4001) })).status, 400);
    assert.equal((await s.api('PATCH', '/apps/quiz', { note: { a: 1 } })).status, 400);
    assert.equal((await s.api('PATCH', '/apps/quiz', { note: '' })).app.note, null);
    assert.equal((await s.app('fremd')).source, null);

    const hoch = await s.deploy({ slug: 'aus-ordner', html: seite('Eins'), source: 'D:\\projekte\\aus-ordner' });
    assert.equal(hoch.version, 1);
    assert.equal((await s.app('aus-ordner')).source, 'D:\\projekte\\aus-ordner');
    await tool('edit_files', { app: 'aus-ordner', edits: [{ path: 'index.html', content: seite('Unterwegs') }] });
    assert.equal(JSON.parse(await tool('get_app', { app: 'aus-ordner' })).sourceOutdated, true);
    const wieder = await s.deploy({ slug: 'aus-ordner', html: seite('Drei'), source: 'D:\\projekte\\aus-ordner' });
    assert.match(wieder.hint, /rollback_app holt Version 2/);
    assert.equal((await s.deploy({ slug: 'aus-ordner', html: seite('Vier'), source: 'D:\\projekte\\aus-ordner' })).hint, undefined);
  });

  test('ohne Anmeldung geht nichts', async () => {
    for (const [m, p] of [['GET', '/files'], ['GET', '/files/content?path=index.html'], ['GET', '/files/search?text=x'], ['POST', '/files/edit'], ['POST', '/copy'], ['GET', '/env'], ['PATCH', '/env'], ['GET', '/versions/diff']]) {
      assert.equal((await fetch(`${BASIS}/api/apps/quiz${p}`, { method: m })).status, 401, p);
    }
  });
});

// ---------------------------------------------------------------------------
describe('Server-Apps bauen (nachgebautes Docker)', () => {
  let s;
  let docker;
  let tool;
  let id;
  const von = (appId) => [...docker.container.values()].find((c) => c.name === `snaphost-app-${appId}`);
  const umgebung = (appId) => von(appId).auftrag.Env;
  before(async () => {
    docker = await falschesDocker();
    s = await starte({ docker, env: { BUILD_WAIT_MS: '1500', BACKUP_MAX_MB: '2' } });
    tool = werkzeug(s);
    ({ id } = await s.deploy({ slug: 'dienst', zip: zip({ 'package.json': '{"scripts":{"start":"node server.js"}}', 'server.js': '//1', 'deploy.json': '{"port":8080,"start":"node server.js","env":{"A":"1","B":"2"}}' }) }));
  });
  after(async () => { await s.stoppe(); await docker.stoppe(); });

  test('Umgebung: setzen, löschen, Werte bleiben geheim', async () => {
    const details = await tool('get_app', { app: 'dienst' });
    assert.deepEqual(JSON.parse(details).env, ['A', 'B']);
    const erg = await tool('set_env', { app: 'dienst', set: { API_KEY: 'sk-ganz-geheim' }, remove: ['B'] });
    assert.match(erg, /neu gestartet.*A, API_KEY\./);
    assert.ok(!erg.includes('sk-ganz'));
    assert.ok(umgebung(id).includes('API_KEY=sk-ganz-geheim') && umgebung(id).includes('A=1') && !umgebung(id).includes('B=2'));
    assert.match((await besuche('dienst')).text, /^Container/);
    await assert.rejects(tool('set_env', { app: 'dienst', remove: ['GIBTS_NICHT'] }), /Nichts geändert.*GIBTS_NICHT/);
    await assert.rejects(tool('set_env', { app: 'dienst', set: { PORT: '1' } }), /PORT vergibt/);
    await assert.rejects(tool('set_env', { app: 'dienst', set: { 'a b': '1' } }), /als Name/);
    await assert.rejects(tool('set_env', { app: 'dienst' }), /set oder remove/);
    // Angehalten: bleibt aus und nimmt die Werte beim nächsten Start
    await s.api('POST', '/apps/dienst/stop');
    assert.match(await tool('set_env', { app: 'dienst', set: { C: 'neu' } }), /nächsten Start/);
    assert.equal((await s.app('dienst')).status, 'stopped');
    await s.api('POST', '/apps/dienst/restart');
    assert.ok(umgebung(id).includes('C=neu'));
    assert.match((await besuche('dienst')).text, /^Container/);
  });

  test('edit_files baut neu und behält Port, Umgebung und Art', async () => {
    const auto = () => fs.readFileSync(s.pfad(id, 'content', 'Dockerfile'), 'utf8');
    assert.match(auto(), /node server\.js/);
    const bauten = docker.protokoll.filter((p) => p.startsWith('build')).length;
    await tool('edit_files', { app: 'dienst', edits: [{ path: 'deploy.json', old_text: '"start":"node server.js"', new_text: '"start":"node los.js"' }, { path: 'los.js', content: '//' }] });
    assert.equal(docker.protokoll.filter((p) => p.startsWith('build')).length, bauten + 1);
    assert.match(auto(), /node los\.js/, 'der neue Startbefehl wirkt');
    assert.ok(umgebung(id).includes('PORT=8080') && umgebung(id).includes('API_KEY=sk-ganz-geheim') && !umgebung(id).includes('B=2'));
    // Neue Werte in deploy.json kommen dazu, die gesetzten bleiben
    await tool('edit_files', { app: 'dienst', edits: [{ path: 'deploy.json', old_text: '"B":"2"', new_text: '"B":"2","D":"4"' }] });
    assert.ok(umgebung(id).includes('D=4') && umgebung(id).includes('API_KEY=sk-ganz-geheim') && !umgebung(id).includes('B=2'));
    // Ohne package.json bliebe sonst der Quellcode als Webseite offen
    await tool('edit_files', { app: 'dienst', edits: [{ path: 'package.json', delete: true }] });
    assert.equal((await s.app('dienst')).type, 'docker');
    assert.match((await besuche('dienst')).text, /^Container/);
    // Eigenes Dockerfile bleibt
    await tool('edit_files', { app: 'dienst', edits: [{ path: 'Dockerfile', content: 'FROM eigenes\n' }] });
    await tool('edit_files', { app: 'dienst', edits: [{ path: 'los.js', content: '//2' }] });
    assert.equal(auto(), 'FROM eigenes\n');
  });

  test('Testkopie einer Server-App: Umgebung kommt mit, Daten nur auf Wunsch', async () => {
    const db = new DatabaseSync(s.pfad(id, 'data', 'app.db'));
    db.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (x TEXT); INSERT INTO t VALUES ('wichtig')");
    fs.writeFileSync(s.pfad(id, 'data', 'bild.txt'), 'hochgeladen');
    const leer = JSON.parse(await tool('deploy', { from_app: 'dienst' }));
    const leerId = (await s.app(leer.subdomain)).id;
    assert.deepEqual(fs.readdirSync(s.pfad(leerId, 'data')), []);
    assert.ok(umgebung(leerId).includes('API_KEY=sk-ganz-geheim') && umgebung(leerId).includes('PORT=8080'));

    const voll = JSON.parse(await tool('deploy', { from_app: 'dienst', slug: 'dienst-voll', with_data: true, ttl: '6h' }));
    const vollId = (await s.app(voll.subdomain)).id;
    const kopie = new DatabaseSync(s.pfad(vollId, 'data', 'app.db'));
    assert.equal(kopie.prepare('SELECT x FROM t').get().x, 'wichtig', 'auch was nur im WAL steht');
    kopie.prepare("INSERT INTO t VALUES ('nur Test')").run();
    kopie.close();
    assert.equal(fs.readFileSync(s.pfad(vollId, 'data', 'bild.txt'), 'utf8'), 'hochgeladen');
    await assert.rejects(tool('deploy', { from_app: 'dienst', slug: 'dienst-voll', with_data: true }), /neuen Kopie/);
    // Zu groß zum Mitkopieren: nichts wird angelegt, und die Meldung sagt, wie es geht
    fs.writeFileSync(s.pfad(id, 'data', 'dick.bin'), Buffer.alloc(3 * 1024 * 1024, 1));
    await assert.rejects(tool('deploy', { from_app: 'dienst', slug: 'dienst-dick', with_data: true }), /zu groß zum Mitkopieren \(höchstens 2 MB\).*Ohne with_data/);
    assert.equal(await s.app('dienst-dick'), undefined);
    fs.rmSync(s.pfad(id, 'data', 'dick.bin'));

    // Zurück: Code ja, Daten und Umgebung der echten App nein
    await tool('set_env', { app: 'dienst-voll', set: { API_KEY: 'nur-test' } });
    await tool('edit_files', { app: 'dienst-voll', edits: [{ path: 'los.js', content: '// getestet' }] });
    await tool('deploy', { from_app: 'dienst-voll', slug: 'dienst' });
    assert.equal(lies(s, id, 'los.js'), '// getestet');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM t').get().n, 1);
    assert.ok(umgebung(id).includes('API_KEY=sk-ganz-geheim'));
    db.close();
  });

  test('langer Bau: Antwort kommt rechtzeitig, die Arbeit läuft weiter', async () => {
    docker.bauzeit = 2500;
    const erg = await tool('edit_files', { app: 'dienst', edits: [{ path: 'los.js', content: '// langsam' }] });
    assert.match(erg, /wird noch gebaut/);
    assert.equal((await s.app('dienst')).status, 'building');
    await bis(async () => (await s.app('dienst')).status === 'running', 'fertig gebaut');
    docker.bauzeit = 0;
  });

  test('Bau schlägt fehl: klare Meldung und Weg zurück', async () => {
    const vorher = (await s.app('dienst')).version;
    await assert.rejects(tool('edit_files', { app: 'dienst', edits: ['Dockerfile', 'server.js', 'package.json'].filter((p) => fs.existsSync(s.pfad(id, 'content', p))).map((p) => ({ path: p, delete: true })) }), /gespeichert, startet aber nicht.*\nget_logs.*rollback_app/);
    assert.equal((await s.app('dienst')).status, 'error');
    assert.equal((await s.app('dienst')).type, 'docker');
    await tool('rollback_app', { app: 'dienst' });
    const jetzt = await s.app('dienst');
    assert.deepEqual([jetzt.status, jetzt.version], ['running', vorher]);
  });
});

// ---------------------------------------------------------------------------
describe('Lokaler MCP holt die Werkzeuge vom Server', () => {
  let s;
  const zuhause = neuerOrdner();
  /** Startet `snaphost mcp`, schickt Nachrichten, liefert die Antworten nach id */
  async function mcp(nachrichten, { server = BASIS, token = s.key } = {}) {
    const kind = spawn(process.execPath, [CLI, 'mcp'], { cwd: zuhause, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, HOME: zuhause, USERPROFILE: zuhause, SNAPHOST_SERVER: server, SNAPHOST_TOKEN: token } });
    const antworten = {};
    let puffer = '';
    kind.stdout.on('data', (d) => {
      puffer += d;
      for (let n = puffer.indexOf('\n'); n >= 0; n = puffer.indexOf('\n')) {
        const m = JSON.parse(puffer.slice(0, n));
        antworten[m.id] = m.result;
        puffer = puffer.slice(n + 1);
      }
    });
    const start = Date.now();
    nachrichten.forEach((m, i) => kind.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: i + 1, ...m })}\n`));
    await bis(() => Object.keys(antworten).length === nachrichten.length, 'Antworten von snaphost mcp', 15000);
    antworten.ms = Date.now() - start;
    kind.kill();
    await new Promise((r) => (kind.exitCode !== null || kind.signalCode ? r() : kind.once('exit', r)));
    return antworten;
  }
  const ruf = (name, args) => ({ method: 'tools/call', params: { name, arguments: args } });
  /** Ein Server, der mehr kann als diese CLI */
  async function neuerServer(antwort) {
    const rufe = [];
    const server = http.createServer(async (req, res) => {
      let text = '';
      for await (const t of req) text += t;
      if (req.url !== '/mcp') { rufe.push(`${req.method} ${req.url}`); return void res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true,"url":"http://x","subdomain":"x"}'); }
      const body = JSON.parse(text);
      rufe.push(body);
      antwort(body, res);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    return { rufe, url: `http://127.0.0.1:${server.address().port}`, zu: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
  }
  before(async () => { s = await starte(); });
  after(async () => { await s.stoppe(); fs.rmSync(zuhause, { recursive: true, force: true }); });

  test('neue Werkzeuge kommen an, path und pull_source bleiben lokal', async () => {
    const schema = { type: 'object', properties: {} };
    const neu = await neuerServer((b, res) => {
      const je = (m) => (m.method === 'initialize' ? { instructions: 'Neue Anleitung' } : m.method === 'tools/list'
        ? { tools: [{ name: 'deploy', description: 'Neu.', inputSchema: { type: 'object', properties: { zauber: { type: 'string' } } } }, { name: 'zukunft', description: 'Z', inputSchema: schema }] }
        : { content: [{ type: 'text', text: `Server: ${m.params.name}` }] });
      const aus = (m) => ({ jsonrpc: '2.0', id: m.id, result: je(m) });
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(Array.isArray(b) ? b.map(aus) : aus(b)));
    });
    try {
      fs.writeFileSync(path.join(zuhause, 'seite.html'), seite('Lokal'));
      const r = await mcp([{ method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { method: 'tools/list' }, ruf('zukunft', { a: 1 }), ruf('deploy', { html: 'x' }), ruf('deploy', { path: 'seite.html', zauber: 'ja' })], { server: neu.url });
      assert.equal(r[1].instructions, 'Neue Anleitung');
      assert.equal(r[1].protocolVersion, '2025-06-18');
      assert.deepEqual(r[2].tools.map((t) => t.name), ['deploy', 'zukunft', 'pull_source']);
      assert.deepEqual(Object.keys(r[2].tools[0].inputSchema.properties), ['path', 'zauber']);
      assert.equal(r[3].content[0].text, 'Server: zukunft');
      assert.equal(r[4].content[0].text, 'Server: deploy');
      assert.match(r[5].content[0].text, /"url": "http:\/\/x"/);
      assert.ok(neu.rufe.includes('POST /api/deploy'), 'mit path lädt der PC selbst hoch');
    } finally { await neu.zu(); }
  });

  test('am echten Server: hochladen mit path, der Ordner wird gemerkt', async () => {
    const projekt = path.join(zuhause, 'mein-projekt');
    fs.mkdirSync(projekt, { recursive: true });
    fs.writeFileSync(path.join(projekt, 'index.html'), seite('Vom PC'));
    const r = await mcp([ruf('deploy', { path: projekt, title: 'Vom PC' })]);
    assert.ok(!r[1].isError, r[1].content[0].text);
    const app = await s.app('mein-projekt');
    assert.equal(app.source, projekt);
    assert.equal(app.source_version, 1);
    const ziel = path.join(zuhause, 'geholt');
    const mehr = await mcp([ruf('list_files', { app: 'mein-projekt' }), ruf('pull_source', { app: 'mein-projekt', directory: ziel }), { method: 'tools/list' }]);
    assert.match(mehr[1].content[0].text, /index\.html/);
    assert.ok(fs.existsSync(path.join(ziel, 'index.html')));
    assert.equal(new Set(mehr[3].tools.map((t) => t.name)).size, mehr[3].tools.length, 'keine doppelten Namen');
    assert.ok(mehr[3].tools.find((t) => t.name === 'deploy').inputSchema.properties.path);
  });

  test('kein Netz, falscher Schlüssel oder hängender Server: die eingebauten Werkzeuge', async () => {
    const stumm = await neuerServer(() => {});
    const alt = await neuerServer((b, res) => res.writeHead(404, { 'Content-Type': 'text/html' }).end('<h1>404</h1>'));
    try {
      for (const ziel of [{ server: 'http://127.0.0.1:9' }, { token: 'sh_live_falsch' }, { server: stumm.url }, { server: alt.url }, { token: '' }]) {
        const r = await mcp([{ method: 'initialize', params: {} }, { method: 'tools/list' }], ziel);
        assert.match(r[1].instructions, /SORTIER DAS MAL/);
        for (const n of ['deploy', 'pull_source', 'edit_files', 'organize_apps']) assert.ok(r[2].tools.some((t) => t.name === n), `${n} bei ${JSON.stringify(ziel)}`);
        assert.ok(r.ms < 6000, `${r.ms} ms`);
      }
    } finally { await stumm.zu(); await alt.zu(); }
  });
});
