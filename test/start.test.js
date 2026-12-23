import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { BASIS, neuerOrdner, seite, starte } from './hilfe.js';
import { passendeRegel, trifft } from '../public/js/regeln.js';

const TAG = 864e5;

// ---------------------------------------------------------------------------
describe('Sortierregeln: Wörter erkennen', () => {
  test('kurze Wörter genau, längere am Anfang oder Ende eines Wortes, Schreibweise egal', () => {
    for (const [wort, text] of [['jam', 'Jam-Spiel'], ['jam', 'opengame-jam'], ['spiel', 'Meine Spiele'], ['Spiel', 'spielplatz'], ['Märchen', 'maerchen-buch'], ['maerchen', 'Das Märchen'], ['one bullet', 'one-bullet-2'], ['Übung', 'UEBUNG 3'], ['3d', 'welt-3d'], ['игра', 'Моя Игра'], ['spiel', 'Autorennspiel'], ['spiel', 'zwei-rennspiele'], ['test', 'Vokabeltests'], ['Bücher', 'Kinderbuecher'], ['beispiel', 'Fallbeispiel'], ['shop', 'Koi-Webshop']]) assert.equal(trifft(wort, text), true, `${wort} in ${text}`);
    for (const [wort, text] of [['jam', 'jamaika'], ['test', 'protest'], ['iss', 'issue'], ['spiel', 'Beispiel'], ['spiel', 'Rechenbeispiele'], ['test', 'contest'], ['shop', 'Workshop'], ['spiel', 'Verspielte'], ['iss', 'Kompromiss'], ['one bullet', 'zone bullet'], ['one bullet', 'one big bullet'], ['', 'alles'], ['---', 'a-b'], ['jam', '']]) assert.equal(trifft(wort, text), false, `${wort} nicht in ${text}`);
  });
  test('die oberste passende Regel zählt', () => {
    const regeln = [{ folder: 'Tests', words: ['test'] }, { folder: 'Spiele', words: ['jam', 'spiel'] }];
    assert.deepEqual(passendeRegel(regeln, ['Jam Test', 'x']), { folder: 'Tests', word: 'test' });
    assert.deepEqual(passendeRegel(regeln, ['', 'schnee-jam', null]), { folder: 'Spiele', word: 'jam' });
    assert.equal(passendeRegel(regeln, ['Rechnung']), null);
    assert.equal(passendeRegel(undefined, ['x']), null);
  });
});

// ---------------------------------------------------------------------------
describe('Startseite dauerhaft sortiert', () => {
  let s;
  let tool;
  const agent = { alsAgent: true };
  const ordnerVon = async (slug) => (await s.app(slug)).folder;
  const neu = (slug, mehr = {}) => s.deploy({ slug, type: 'static', html: seite(slug), ...mehr });

  before(async () => {
    s = await starte();
    tool = async (name, args = {}) => {
      const res = await fetch(`${BASIS}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
      const { result } = await res.json();
      const text = result.content[0].text;
      if (result.isError) throw new Error(text);
      try { return JSON.parse(text); } catch { return text; }
    };
  });
  after(() => s.stoppe());

  test('Regeln: ergänzen, ersetzen, ordnen, löschen, falsche Eingaben', async () => {
    const leer = await s.api('GET', '/sort-rules');
    assert.deepEqual([leer.rules, leer.wishes, leer.lastSortedAt], [[], '', null]);
    await s.api('PATCH', '/sort-rules', { rules: [{ folder: ' Spiele ', words: ['jam', 'Game', 'JAM', ''] }, { folder: 'Tests', words: 'test, probe;versuch' }], wishes: 'Tests nicht ins Dock' });
    const r = await s.api('PATCH', '/sort-rules', { rules: [{ folder: 'spiele', words: ['jam', 'spiel'] }], order: ['tests'] });
    assert.deepEqual(r.rules, [{ folder: 'Tests', words: ['test', 'probe', 'versuch'] }, { folder: 'Spiele', words: ['jam', 'spiel'] }]);
    assert.equal(r.wishes, 'Tests nicht ins Dock');
    for (const [b, status] of [[{}, 400], [{ rules: 'x' }, 400], [{ rules: [{ words: ['a'] }] }, 400], [{ rules: [{ folder: 'A' }] }, 400], [{ rules: [{ folder: 'Startseite', words: ['a'] }] }, 400], [{ rules: [{ folder: 'A', words: ['!!!'] }] }, 400], [{ rules: [{ folder: 'A', words: [5] }] }, 400], [{ order: ['Fehlt'] }, 404], [{ wishes: 5 }, 400], [{ wishes: 'x'.repeat(2001) }, 400], [{ rules: [{ folder: 'Neu', words: ['neu'] }], order: ['Fehlt'] }, 404]]) assert.equal((await s.api('PATCH', '/sort-rules', b)).status, status, JSON.stringify(b).slice(0, 80));
    assert.equal((await s.api('GET', '/sort-rules')).rules.length, 2, 'bei einem Fehler ändert sich nichts');
    assert.equal((await fetch(`${BASIS}/api/sort-rules`)).status, 401);
    await s.api('PATCH', '/sort-rules', { order: ['Spiele'] });
  });

  test('Neue Apps landen nach den Regeln, auch nach dem Seitentitel; angegebener Ordner und Updates gehen vor', async () => {
    assert.equal((await neu('schnee-jam')).folder, 'Spiele', 'der Ordner wird angelegt');
    assert.equal((await neu('rodeln', { html: seite('Das beste Spiel im Schnee') })).folder, 'Spiele');
    assert.equal((await neu('jam-planer', { folder: 'Arbeit' })).folder, 'Arbeit');
    assert.equal((await neu('jam-zuhause', { folder: 'Startseite' })).folder, null);
    assert.equal((await neu('rechnung')).folder, null);
    await s.api('POST', '/organize', { moves: [{ app: 'schnee-jam', folder: 'Arbeit' }] });
    assert.equal((await neu('schnee-jam')).folder, 'Arbeit', 'ein Update verschiebt nie');
    // Regel vor der Automatik für verwandte Apps
    assert.equal((await neu('rechnung-spiel')).folder, 'Spiele');
    assert.equal('hand_placed' in (await s.app('rodeln')), false);
  });

  test('sort_home: nur lose Apps, Selbstgezogenes bleibt, umkehrbar, neue gekennzeichnet', async () => {
    await s.api('PATCH', '/sort-rules', { rules: [{ folder: 'Spiele', words: [] }, { folder: 'Tests', words: [] }] });
    for (const n of ['eis-jam', 'feuer-jam', 'wasser-jam', 'dock-jam', 'notizen']) await neu(n);
    await s.api('POST', '/organize', { moves: [{ app: 'dock-jam', dock: true }] }, agent);
    // Der Nutzer legt eine App in einen Ordner und holt sie wieder heraus, eine andere schiebt er nur zurecht
    await s.api('POST', '/organize', { moves: [{ app: 'eis-jam', folder: 'Arbeit' }] });
    await s.api('POST', '/organize', { moves: [{ app: 'eis-jam', folder: null, position: -50, dock: false }] });
    await s.api('PATCH', '/sort-rules', { rules: [{ folder: 'Spiele', words: ['jam'] }] });

    const probe = await tool('sort_home', { dry_run: true });
    assert.deepEqual(probe.moved.map((m) => [m.app, m.folder, m.word]), [['wasser-jam', 'Spiele', 'jam'], ['feuer-jam', 'Spiele', 'jam']]);
    assert.equal((await s.api('GET', '/sort-rules')).lastSortedAt, null, 'eine Probe ändert nichts');
    assert.equal(await ordnerVon('feuer-jam'), null);

    const erg = await tool('sort_home');
    assert.deepEqual(erg.moved.map((m) => m.app).sort(), ['feuer-jam', 'wasser-jam']);
    assert.deepEqual(erg.keptInPlace.sort(), ['eis-jam', 'jam-zuhause']);
    assert.deepEqual(erg.left.map((a) => a.app).sort(), ['notizen', 'rechnung']);
    assert.match(erg.nextStep, /organize_apps/);
    assert.equal(await ordnerVon('dock-jam'), null, 'das Dock bleibt');
    assert.equal(await ordnerVon('schnee-jam'), 'Arbeit', 'Ordner bleiben');
    assert.equal((await tool('sort_home')).undoId, undefined);

    await neu('frisch-dabei');
    const nochmal = await tool('sort_home', { dry_run: true });
    assert.deepEqual(nochmal.left.filter((a) => a.new).map((a) => a.app), ['frisch-dabei']);
    const start = await tool('list_folders');
    assert.deepEqual(start.newApps, ['frisch-dabei']);
    assert.deepEqual(start.rules, ['Spiele: jam']);
    assert.equal(start.wishes, 'Tests nicht ins Dock');
    assert.ok(start.keepInPlace.includes('eis-jam') && !start.keepInPlace.includes('feuer-jam'));

    await tool('undo_organize', { id: erg.undoId });
    assert.equal(await ordnerVon('feuer-jam'), null);
    assert.equal((await tool('sort_home')).moved.length, 2, 'nach dem Zurücknehmen geht es wieder');
  });

  test('Vom Nutzer zurückgezogen heißt endgültig, Rückgängig hebt es auf', async () => {
    const raus = await s.api('PATCH', '/apps/feuer-jam', { folder: '' });
    assert.deepEqual((await tool('sort_home')).keptInPlace.sort(), ['eis-jam', 'feuer-jam', 'jam-zuhause']);
    assert.equal(await ordnerVon('feuer-jam'), null);
    await s.api('POST', '/organize/undo', { id: raus.undoId });
    assert.equal(await ordnerVon('feuer-jam'), 'Spiele');
    assert.ok(!(await s.api('GET', '/sort-rules')).keepInPlace.includes('feuer-jam'));
    // Auf der Startseite zurechtrücken (folder unverändert null) zählt auch als hingelegt
    await s.api('POST', '/organize', { moves: [{ app: 'notizen', folder: null, position: 3, dock: false }] });
    assert.ok((await s.api('GET', '/sort-rules')).keepInPlace.includes('notizen'));
    // Ein Agent darf auf Wunsch weiter alles verschieben
    await s.api('POST', '/organize', { moves: [{ app: 'notizen', folder: 'Arbeit' }] }, agent);
    assert.ok(!(await s.api('GET', '/sort-rules')).keepInPlace.includes('notizen'));
  });

  test('Regel folgt dem umbenannten Ordner und ruht, wenn der Nutzer ihn löscht', async () => {
    const { folders } = await s.api('GET', '/folders');
    const spiele = folders.find((f) => f.name === 'Spiele');
    const um = await s.api('PATCH', `/folders/${spiele.id}`, { name: 'Games' });
    assert.deepEqual((await s.api('GET', '/sort-rules')).rules, [{ folder: 'Games', words: ['jam'] }]);
    assert.equal((await neu('neon-jam')).folder, 'Games');
    await s.api('POST', '/organize/undo', { id: um.undoId });
    assert.equal((await s.api('GET', '/sort-rules')).rules[0].folder, 'Spiele');

    const weg = await s.api('DELETE', `/folders/${spiele.id}`);
    assert.equal((await s.api('GET', '/sort-rules')).rules[0].paused, true);
    assert.equal((await neu('lila-jam')).folder, null, 'der Ordner kommt nicht von selbst wieder');
    assert.equal((await tool('sort_home')).moved.length, 0);
    await s.api('POST', '/organize/undo', { id: weg.undoId });
    assert.equal((await s.api('GET', '/sort-rules')).rules[0].paused, undefined);
    assert.equal((await neu('gelb-jam')).folder, 'Spiele');
  });

  test('set_sort_rules zeigt gleich, was es träfe', async () => {
    const r = await tool('set_sort_rules', { rules: [{ folder: 'Büro', words: ['rechnung'] }] });
    assert.deepEqual(r.wouldMove.map((m) => m.app).sort(), ['lila-jam', 'rechnung']);
    assert.equal((await tool('list_folders')).rules.length, 2);
    await assert.rejects(tool('set_sort_rules', { rules: [{ folder: 'Papierkorb', words: ['x'] }] }), /Papierkorb/);
  });

  test('customize_home: Hintergrund, Kacheln, Dock und Reihenfolge, alles oder nichts', async () => {
    const vorher = await tool('get_home_settings');
    assert.deepEqual(vorher.tiles, { recent: true, expiring: true });
    assert.ok(vorher.backgroundsLight.includes('Schnee hell') && vorher.backgroundsDark.includes('Schwarz'));

    const r = await tool('customize_home', { mode: 'dunkel', background_dark: 'schwarz', show_recent: false, dock: ['rechnung', 'dock-jam'], folder_order: ['Spiele'], home_order: ['jam-zuhause', 'lila-jam'] });
    assert.deepEqual(r.settings.background.dunkel, { id: 'schwarz', name: 'Schwarz', dim: 0 });
    assert.deepEqual([r.settings.mode, r.settings.tiles], ['dunkel', { recent: false, expiring: true }]);
    assert.deepEqual(r.settings.dock, ['rechnung', 'dock-jam']);
    assert.deepEqual(r.settings.home.slice(0, 2), ['jam-zuhause', 'lila-jam']);
    assert.equal(r.settings.folders[0], 'Spiele');
    assert.equal(r.previous.background.dunkel.id, 'schnee-dunkel');
    const heim = await s.api('GET', '/home');
    assert.deepEqual([heim.tiles, heim.wallpaper.mode], [{ recent: false, expiring: true }, 'dunkel']);
    assert.ok(Array.isArray(heim.sortRules));

    // Gleiche Seite noch einmal: Geräte, die inzwischen umgeschaltet haben, wechseln trotzdem
    const rev = heim.wallpaper.rev;
    await tool('customize_home', { mode: 'dunkel' });
    const danach = (await s.api('GET', '/home')).wallpaper;
    assert.ok(danach.rev > rev);
    assert.equal(danach.dunkel.id, 'schwarz');

    await tool('customize_home', { dock: ['dock-jam', 'rechnung'] });
    assert.deepEqual((await tool('get_home_settings')).dock, ['dock-jam', 'rechnung']);
    await tool('undo_organize');
    assert.deepEqual((await tool('get_home_settings')).dock, ['rechnung', 'dock-jam']);

    const stand = JSON.stringify(await tool('get_home_settings'));
    for (const [args, text] of [[{}, /Nichts zu ändern/], [{ show_recent: true, dock: ['fehlt'] }, /gibt es nicht: fehlt/], [{ show_recent: true, background_light: 'Schwarz' }, /passt nur/], [{ background_dark: 'Mond' }, /Zur Wahl stehen: .*Schwarz/], [{ show_recent: true, home_order: ['neon-jam'] }, /liegt nicht lose/], [{ show_recent: true, folder_order: ['Fehlt'] }, /Fehlt/], [{ dim: 20 }, /nur zusammen/]]) await assert.rejects(tool('customize_home', args), text);
    assert.equal(JSON.stringify(await tool('get_home_settings')), stand);
    assert.equal((await s.api('PATCH', '/home-settings', { tiles: { recent: 'ja' } })).status, 400);
    assert.equal((await fetch(`${BASIS}/api/home-settings`, { method: 'PATCH' })).status, 401);
  });

  test('update_apps: Laufzeit nie kürzer, Ergebnis je App, Abgelaufene kommen zurück', async () => {
    await neu('kurz-eins', { ttl: '24h' });
    await neu('kurz-zwei', { ttl: '60d' });
    await neu('kurz-alt', { ttl: '1h' });
    s.db.prepare("UPDATE apps SET status = 'expired', expires_at = ? WHERE subdomain = 'kurz-alt'").run(new Date(Date.now() - TAG).toISOString());
    const { results, failed } = await tool('update_apps', { apps: ['kurz-eins', 'kurz-zwei', 'kurz-alt', 'rechnung', 'fehlt', 'kurz-eins'], ttl: '30d' });
    const je = Object.fromEntries(results.map((r) => [r.app, r]));
    assert.equal(results.length, 5, 'doppelt genannt zählt einmal');
    assert.equal(failed, 1);
    assert.equal(je.fehlt.ok, false);
    assert.ok(Math.abs(Date.parse(je['kurz-eins'].expiresAt) - Date.now() - 30 * TAG) < 60000);
    assert.equal(je['kurz-zwei'].unchanged, true);
    assert.equal(je.rechnung.unchanged, true);
    assert.equal((await s.app('rechnung')).expires_at, null, 'dauerhaft bleibt dauerhaft');
    assert.equal((await s.app('kurz-alt')).status, 'running');
    assert.match(je['kurz-alt'].message, /wieder online/);

    await tool('update_apps', { apps: 'kurz-zwei', ttl: '7d', shorten: true });
    assert.ok(Date.parse((await s.app('kurz-zwei')).expires_at) < Date.now() + 8 * TAG);
    const o = await tool('update_apps', { apps: ['kurz-eins', 'kurz-zwei'], folder: 'Kurzes', password: 'streng geheim' });
    assert.equal(await ordnerVon('kurz-zwei'), 'Kurzes');
    assert.doesNotMatch(JSON.stringify(o), /streng/);
    await tool('undo_organize', { id: o.undoId });
    assert.equal(await ordnerVon('kurz-eins'), null);
    for (const b of [{ apps: ['rechnung'] }, { apps: [], ttl: '7d' }, { apps: ['rechnung'], ttl: '14 Tage' }, { apps: ['rechnung'], ttl: '0d' }, { apps: ['rechnung'], folder: 5 }, { apps: ['rechnung'], password: '(gesetzt)' }]) assert.equal((await s.api('PATCH', '/apps', b)).status, 400, JSON.stringify(b));
    await assert.rejects(tool('update_apps', { apps: ['fehlt'], ttl: '7d' }), /gibt es nicht/);
  });

  test('Alles übersteht einen Neustart, die Werkzeuge sind richtig gekennzeichnet', async () => {
    const vorher = await s.api('GET', '/sort-rules');
    await s.stoppe({ behalten: true });
    s = await starte({ dataDir: s.dataDir });
    const nachher = await s.api('GET', '/sort-rules');
    assert.deepEqual(nachher, vorher);
    const res = await fetch(`${BASIS}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
    const { tools } = (await res.json()).result;
    const lesend = (n) => tools.find((t) => t.name === n).annotations.readOnlyHint === true;
    assert.deepEqual(['list_folders', 'get_home_settings', 'set_sort_rules', 'sort_home', 'customize_home', 'update_apps'].map(lesend), [true, true, false, false, false, false]);
  });
});

// ---------------------------------------------------------------------------
test('Früher aus einem Ordner Geholtes gilt nach dem Umstieg als selbst hingelegt', async () => {
  const dataDir = neuerOrdner();
  let s = await starte({ dataDir });
  for (const n of ['alt-jam', 'frei-jam', 'zurueck-jam']) await s.deploy({ slug: n, type: 'static', html: seite(n) });
  await s.api('POST', '/organize', { moves: [{ app: 'alt-jam', folder: 'A' }, { app: 'zurueck-jam', folder: 'A' }] });
  await s.api('POST', '/organize', { moves: [{ app: 'alt-jam', folder: null }] });
  await s.stoppe({ behalten: true });
  // Stand vor dieser Fassung: keine Spalte, keine Regeln
  const db = new DatabaseSync(path.join(dataDir, 'snaphost.db'));
  db.exec("ALTER TABLE apps DROP COLUMN hand_placed; DELETE FROM settings WHERE key IN ('hand_placed_filled', 'sort_rules', 'home_sorted_at')");
  db.close();
  s = await starte({ dataDir });
  try {
    await s.api('PATCH', '/sort-rules', { rules: [{ folder: 'Spiele', words: ['jam'] }] });
    const r = await s.api('POST', '/sort-home', {});
    assert.deepEqual([r.moved.map((m) => m.app), r.keptInPlace], [['frei-jam'], ['alt-jam']]);
  } finally {
    await s.stoppe();
  }
});
