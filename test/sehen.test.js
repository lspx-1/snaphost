import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { after, before, describe, test } from 'node:test';
import { BASIS, neuerOrdner, seite, starte, warte } from './hilfe.js';
import { Plaetze } from '../src/utils/plaetze.js';
import sehen from '../src/mcp-tools/sehen.js';

const jetzt = () => new Date().toISOString();

// ---------------------------------------------------------------------------
describe('Plätze für Aufnahmen', () => {
  test('höchstens so viele gleichzeitig, Vorrang und „allein“', async () => {
    const p = new Plaetze(2), folge = [];
    const auftrag = async (name, opt) => { const frei = await p.nimm(opt); folge.push(name); return frei; };
    const a = await auftrag('a'), b = await auftrag('b');
    const c = auftrag('c'), allein = auftrag('allein', { allein: true }), blick = auftrag('blick', { vor: true });
    await warte(5);
    assert.deepEqual(folge, ['a', 'b']);
    a(); a(); // zweimal freigeben zählt nur einmal
    const freiBlick = await blick;
    assert.deepEqual(folge, ['a', 'b', 'blick'], 'der Blick kommt vor den Wartenden dran');
    b();
    const freiC = await c;
    freiBlick();
    await warte(5);
    assert.equal(folge.at(-1), 'c', 'allein wartet, bis gar nichts mehr läuft');
    freiC();
    const freiAllein = await allein;
    const d = auftrag('d');
    await warte(5);
    assert.equal(folge.at(-1), 'allein', 'daneben läuft nichts');
    await assert.rejects(p.nimm({ vor: true, frist: 20 }), /Kein Platz/);
    freiAllein();
    (await d)();
    assert.equal(folge.at(-1), 'd');
  });
});

// ---------------------------------------------------------------------------
describe('Aufnahme ohne Browser', () => {
  let m;
  let dataDir;
  before(async () => {
    dataDir = process.env.DATA_DIR = neuerOrdner();
    process.env.ROOT_DOMAIN = 'beispiel.test';
    m = { ...await import('../src/services/aufnahme.js'), ...await import('../src/services/blick.js'), ...await import('../src/services/previews.js'), ...await import('../src/db.js') };
  });
  after(() => { m.db.close(); fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

  test('Die Bremse lässt schnelle Seiten in Ruhe, bremst langsame und hält zum Foto an', () => {
    const lauf = (msJeBild) => {
      let zeit = 0, nr = 0;
      const raf = new Map(), uhren = [], bewegung = { playState: 'running', timeline: 1, currentTime: 0, effect: { getComputedTiming: () => ({ endTime: Infinity }) }, pause() { this.playState = 'paused'; }, play() { this.playState = 'running'; } };
      const w = { performance: { now: () => zeit }, document: { timeline: 1, getAnimations: () => [bewegung] }, setTimeout: (f, ms) => { uhren.push([zeit + ms, f]); } };
      w.window = w;
      w.requestAnimationFrame = (f) => { raf.set(++nr, f); return nr; };
      w.cancelAnimationFrame = (n) => raf.delete(n);
      vm.runInNewContext(m.BREMSE, w);
      let bilder = 0;
      const zeichne = () => { bilder++; zeit += msJeBild; w.requestAnimationFrame(zeichne); };
      w.requestAnimationFrame(zeichne);
      const laufe = (bis) => { while (zeit < bis) { zeit += 1; for (const u of uhren.splice(0)) if (u[0] <= zeit) u[1](); else uhren.push(u); if (zeit % 16 === 0 || msJeBild > 16) for (const [n, f] of [...raf]) { raf.delete(n); f(zeit); } } };
      laufe(10000);
      return { w, laufe, bewegung, bilder: () => bilder, zeit: () => zeit };
    };
    const schnell = lauf(0);
    assert.ok(schnell.bilder() > 600, `${schnell.bilder()} Bilder`);
    const langsam = lauf(400);
    assert.ok(langsam.bilder() <= 8, `${langsam.bilder()} Bilder in 10 s, ohne Bremse wären es 25`);
    assert.equal(langsam.bewegung.playState, 'paused');

    const stand = langsam.w.__snaphostTakt.halte(), vorher = langsam.bilder();
    assert.equal(stand.schwer, true);
    assert.equal(schnell.w.__snaphostTakt.halte().schwer, false);
    langsam.laufe(langsam.zeit() + 8000);
    assert.ok(langsam.bilder() <= vorher + 1);
    langsam.w.__snaphostTakt.weiter();
    langsam.laufe(langsam.zeit() + 5000);
    assert.ok(langsam.bilder() > vorher + 1, 'danach geht es weiter');
  });

  test('Abbestellte Bilder kommen nicht, auch nicht nach der Pause', () => {
    const raf = new Map();
    let nr = 0, gerufen = 0;
    const w = { performance: { now: () => 0 }, document: {}, setTimeout, requestAnimationFrame: (f) => { raf.set(++nr, f); return nr; }, cancelAnimationFrame: (n) => raf.delete(n) };
    w.window = w;
    vm.runInNewContext(m.BREMSE, w);
    const eins = w.requestAnimationFrame(() => { gerufen++; });
    w.cancelAnimationFrame(eins);
    w.__snaphostTakt.halte();
    const zwei = w.requestAnimationFrame(() => { gerufen++; });
    w.cancelAnimationFrame(zwei);
    w.__snaphostTakt.weiter();
    for (const f of raf.values()) f(0);
    assert.equal(gerufen, 0);
  });

  test('WebSockets ins eigene Netz sind auch ohne Chrome gesperrt', () => {
    class Element {}
    class Dose { constructor(u) { this.url = u; } }
    Dose.OPEN = 1;
    const w = { Element, DOMException, URL, navigator: {}, location: { hostname: 'quiz.beispiel.test', href: 'https://quiz.beispiel.test/' }, WebSocket: Dose };
    w.window = w;
    vm.runInNewContext(m.SPERREN, w);
    for (const u of ['wss://quiz.beispiel.test/live', 'wss://echo.example.com/x', 'ws://8.8.8.8/']) assert.equal(new w.WebSocket(u).url, u);
    assert.ok(new w.WebSocket('wss://echo.example.com') instanceof w.WebSocket && w.WebSocket.OPEN === 1);
    for (const u of ['ws://192.168.1.1/', 'ws://10.0.0.5:81', 'ws://127.0.0.1:9222/', 'ws://0x7f000001/', 'ws://2130706433/', 'ws://localhost:3000', 'ws://router/', 'ws://nas.local/', 'ws://[::1]/', 'ws://169.254.169.254/', 'ws://100.100.1.1']) assert.throws(() => new w.WebSocket(u), /gesperrt/, u);
  });

  test('Gründe sind verständlich und verraten keine Technik', () => {
    const paare = { 'Antwort 502': /Fehler 502/, 'App antwortet nicht': /nicht geantwortet/, 'Adresse gesperrt': /gesperrt/, 'Runtime.evaluate antwortet nicht': /zu lange gedauert.*Server.*ausgelastet/, 'dauert zu lange': /zu lange gedauert.*Server.*ausgelastet/, 'Seite abgestürzt': /abgestürzt/, 'net::ERR_FAILED': /nicht laden/, irgendwas: /unerwartet/ };
    for (const [technik, text] of Object.entries(paare)) { assert.match(m.grundText(technik), text, technik); assert.doesNotMatch(m.grundText(technik), /Runtime|net::/); }
  });

  test('Der Auftrag bleibt in der App und nimmt nur feste Schritte', () => {
    const app = { subdomain: 'quiz' }, pruefe = (w) => m.pruefeAuftrag(app, w);
    assert.equal(pruefe({}).url, 'https://quiz.beispiel.test/');
    assert.equal(pruefe({ path: 'a/b.html?x=1#oben' }).url, 'https://quiz.beispiel.test/a/b.html?x=1#oben');
    assert.equal(pruefe({ path: 'https://quiz.beispiel.test/x' }).url, 'https://quiz.beispiel.test/x');
    for (const p of ['//boese.test/', 'https://boese.test/', 'https://run.beispiel.test/', 'javascript:alert(1)', 'file:///etc/passwd', '\\\\boese.test\\x', 'https://a:b@quiz.beispiel.test/', 5]) assert.throws(() => pruefe({ path: p }), /innerhalb der App/, String(p));
    assert.deepEqual(pruefe({ device: 'beide' }).geraete, ['pc', 'handy']);
    for (const w of [{ device: 'uhr' }, { device: 'constructor' }, { wait_ms: 60000 }, { wait_ms: '5' }, { full_page: 'ja' }, { steps: 'tap' }, { steps: Array(11).fill({ tap: 'x' }) }]) assert.throws(() => pruefe(w), m.BlickFehler, JSON.stringify(w));
    assert.deepEqual(pruefe({ steps: [{ tap: ' Start ' }, { tap_at: [50, 80] }, { scroll: -300 }, { wait_ms: 100 }, { fill: 'Name', value: '' }] }).schritte.map((s) => s.art), ['tap', 'tap_at', 'scroll', 'wait', 'fill']);
    assert.deepEqual(pruefe({ steps: [{ key: 'arrowleft', hold_ms: 500 }, { key: 'w' }, { key: ' ' }] }).schritte.map((s) => s.taste[1]), ['ArrowLeft', 'KeyW', 'Space']);
    for (const s of [{}, null, 'tap', { js: 'alert(1)' }, { tap: 'a', key: 'b' }, { tap: '' }, { tap_at: [120, 5] }, { tap_at: 5 }, { key: 'F5' }, { key: 'w', hold_ms: 99999 }, { fill: 'Name' }, { scroll: 'unten' }]) assert.throws(() => pruefe({ steps: [s] }), /Schritt 1/, JSON.stringify(s));
  });

  test('Nach einer neuen Fassung werden misslungene Bilder genau einmal neu versucht', () => {
    const lege = (id, stand, fassung) => {
      m.appDb.createApp({ id, subdomain: id.replace('_', '-'), type: 'static' });
      m.db.prepare('UPDATE apps SET preview_state = ?, preview_at = ?, preview_build = ? WHERE id = ?').run(stand, jetzt(), fassung, id);
    };
    lege('app_alt', 'fehler', null);
    lege('app_davor', 'fehler', m.FASSUNG - 1);
    lege('app_schon', 'fehler', m.FASSUNG);
    lege('app_leer', 'leer', null);
    assert.deepEqual(m.previews.missing().sort(), ['app_alt', 'app_davor']);
  });
});

// ---------------------------------------------------------------------------
describe('Ansehen über API und MCP', () => {
  let s;
  let tool;
  let app;
  before(async () => {
    s = await starte();
    app = await s.deploy({ slug: 'seite', type: 'static', html: seite('Meine Seite') });
    tool = async (name, args) => {
      const res = await fetch(`${BASIS}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
      return (await res.json()).result;
    };
  });
  after(() => s.stoppe());

  test('Der Grund einer misslungenen Aufnahme steht im App-Objekt und in get_app', async () => {
    assert.equal((await s.app('seite')).preview.error, undefined);
    s.db.prepare("UPDATE apps SET preview_state = 'fehler', preview_error = 'Die Seite rechnet so viel.', preview_build = 1 WHERE subdomain = 'seite'").run();
    const a = await s.app('seite');
    assert.equal(a.preview.state, 'fehler');
    assert.equal(a.preview.error, 'Die Seite rechnet so viel.');
    assert.equal('preview_error' in a || 'preview_build' in a, false);
    assert.match((await tool('get_app', { app: 'seite' })).content[0].text, /"previewError": "Die Seite rechnet so viel\."/);
    s.db.prepare("UPDATE apps SET preview_error = NULL WHERE subdomain = 'seite'").run();
    assert.ok((await s.app('seite')).preview.error, 'auch Einträge von früher ohne Grund bekommen einen Satz');
  });

  test('Ein älteres Bild bleibt sichtbar, wenn die neue Aufnahme misslingt', async () => {
    const { id } = await s.deploy({ slug: 'mit-bild', type: 'static', html: seite('Bild') });
    fs.mkdirSync(path.join(s.dataDir, 'previews', id), { recursive: true });
    fs.writeFileSync(path.join(s.dataDir, 'previews', id, 'small.webp'), 'bild');
    s.db.prepare("UPDATE apps SET preview_state = 'fehler', preview_error = 'Weg.' WHERE id = ?").run(id);
    await s.stoppe({ behalten: true });
    s = await starte({ dataDir: s.dataDir });
    const { preview } = await s.app('mit-bild');
    assert.equal(preview.state, 'ok');
    assert.equal(preview.error, 'Weg.');
    assert.ok(preview.small);
  });

  test('look: klare Meldungen ohne Browser, bei falschen Eingaben und bei angehaltenen Apps', async () => {
    const { status, error } = await s.api('POST', '/apps/seite/look', {});
    assert.equal(status, 503);
    assert.match(error, /keinen Browser/);
    assert.equal((await s.api('POST', '/apps/seite/look', { path: '//boese.test' })).status, 400);
    assert.equal((await s.api('POST', '/apps/fehlt/look', {})).status, 404);
    assert.equal((await fetch(`${BASIS}/api/apps/seite/look`, { method: 'POST' })).status, 401);
    await s.api('POST', '/apps/seite/stop');
    const r = await tool('look_at_app', { app: 'seite' });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /offline.*restart_app/);
    assert.ok(app.id);
  });

  test('Eine Unterseite, die es nicht gibt, fällt auf', async () => {
    const { staticService } = await import('../src/services/static.js');
    const { id } = await s.deploy({ slug: 'unter', type: 'static', html: seite('Start') });
    fs.mkdirSync(s.pfad(id, 'content', 'preise'));
    fs.writeFileSync(s.pfad(id, 'content', 'preise', 'index.html'), seite('Preise'));
    const wurzel = staticService.getContentRoot;
    staticService.getContentRoot = () => s.pfad(id, 'content');
    try {
      for (const p of ['/', '/index.html', '/preise', '/preise/']) assert.equal(staticService.hasPage(id, p), true, p);
      for (const p of ['/fehlt.html', '/preise/x', '/../../snaphost.db', '/%']) assert.equal(staticService.hasPage(id, p), false, p);
    } finally { staticService.getContentRoot = wurzel; }
    const [t] = sehen({ id: (a) => `/apps/${a}`, appParam: {} });
    const { content } = await t.handler({ app: 'unter', path: '/fehlt.html' }, { api: async () => ({ subdomain: 'unter', hinweis: 'Unter „/fehlt.html“ liegt keine Datei.', ansichten: [{ geraet: 'pc', status: 200, geladenMs: 5, titel: 'Start', konsole: [], anfragen: [], bilder: [] }] }) });
    assert.match(content[0].text, /liegt keine Datei/);
    assert.match(content[1].text, /Status 200/);
  });

  test('look_at_app gibt Text und echte Bilder zurück', async () => {
    const [t] = sehen({ id: (a) => `/apps/${a}`, appParam: {} });
    let gerufen;
    const api = async (...a) => { gerufen = a; return { subdomain: 'quiz', ansichten: [
      { geraet: 'pc', status: 200, geladenMs: 1234, titel: 'Quiz', konsole: ['Kaputt'], anfragen: ['404 GET https://quiz/x.png'], bilder: [{ daten: 'QUJD' }, { daten: 'REVG' }] },
      { geraet: 'handy', status: 200, geladenMs: null, titel: '', konsole: [], anfragen: [], ueberlauf: { inhaltPx: 700, bildschirmPx: 390, elemente: ['div.tab (700 px)'] }, bilder: [] },
      { geraet: 'handy', fehler: 'Zu lange.' }] }; };
    const { content } = await t.handler({ app: 'quiz', device: 'beide' }, { api });
    assert.deepEqual(gerufen, ['POST', '/apps/quiz/look', { json: { device: 'beide' } }]);
    assert.deepEqual(content.map((c) => c.type), ['text', 'image', 'image', 'text', 'text']);
    assert.deepEqual(content[1], { type: 'image', data: 'QUJD', mimeType: 'image/webp' });
    assert.match(content[0].text, /Status 200, geladen in 1\.2 s[\s\S]*- Kaputt[\s\S]*- 404 GET/);
    assert.match(content[3].text, /mehr als 15 s[\s\S]*Inhalt 700 px, Bildschirm 390 px[\s\S]*div\.tab/);
    assert.match(content[4].text, /Zu lange/);
  });
});
