/**
 * Startet einen echten SnapHost-Server mit eigenem Datenordner und, wenn gewünscht,
 * einer nachgebauten Docker-Engine. So laufen die Tests ohne Docker und ohne Chrome.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

export const PORT = Number(process.env.TEST_PORT || 4351);
export const BASIS = `http://localhost:${PORT}`;
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const warte = (ms) => new Promise((r) => setTimeout(r, ms));

export async function bis(pruefe, text, ms = 8000) {
  const ende = Date.now() + ms;
  for (;;) {
    const wert = await pruefe();
    if (wert) return wert;
    if (Date.now() > ende) throw new Error(`Zeit abgelaufen: ${text}`);
    await warte(40);
  }
}

export const neuerOrdner = () => fs.mkdtempSync(path.join(os.tmpdir(), 'snaphost-test-'));

export const seite = (text) => `<!doctype html><html lang="de"><head><title>${text}</title></head><body><h1>${text}</h1>${'<p>Inhalt der Seite</p>'.repeat(12)}</body></html>`;

/** Anfrage über node:http, damit der Host-Header frei wählbar ist. */
export function besuche(slug, { pfad = '/', headers = {} } = {}) {
  return new Promise((ok, nein) => {
    http.get({ host: '127.0.0.1', port: PORT, path: pfad, headers: { host: `${slug}.localhost:${PORT}`, ...headers } }, (res) => {
      let text = '';
      res.setEncoding('utf8').on('data', (d) => { text += d; }).on('end', () => ok({ status: res.statusCode, text }));
    }).on('error', nein);
  });
}

export async function starte({ dataDir = neuerOrdner(), docker = null, env = {} } = {}) {
  const kind = spawn(process.execPath, [path.join(WURZEL, 'src', 'server.js')], {
    cwd: dataDir, // keine fremde .env
    env: {
      ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dataDir, ROOT_DOMAIN: 'localhost', ADMIN_PASSWORD: 'test-passwort',
      JWT_SECRET: 'nur-fuer-tests', PREVIEWS: 'off', DEFAULT_TTL: 'permanent', CLEANUP_INTERVAL_MS: '250', TRASH_DAYS: '14',
      DOCKER_SOCKET: docker ? docker.socket : path.join(dataDir, 'kein-docker.sock'), ...env
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let ausgabe = '';
  kind.stdout.on('data', (d) => { ausgabe += d; });
  kind.stderr.on('data', (d) => { ausgabe += d; });
  try {
    await bis(() => {
      if (kind.exitCode !== null) throw new Error(`Server beendet:\n${ausgabe}`);
      return /läuft auf Port/.test(ausgabe) && (!docker || /Erfolgreich verbunden/.test(ausgabe));
    }, 'Serverstart', 30000);
  } catch (err) {
    kind.kill(); // sonst belegt er den Port für alle folgenden Tests
    throw err;
  }

  const db = new DatabaseSync(path.join(dataDir, 'snaphost.db'));
  db.exec('PRAGMA busy_timeout = 5000');
  let key = /sh_live_[0-9a-f]+/.exec(ausgabe)?.[0] || null;

  const anmeldung = await fetch(`${BASIS}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-passwort' }) });
  const cookie = anmeldung.headers.get('set-cookie').split(';')[0];

  /** api('POST', '/organize', {...}) → Antwort mit .status; alsAgent nimmt den API-Schlüssel */
  async function api(method, pfad, json, { alsAgent = false, headers = {} } = {}) {
    const res = await fetch(`${BASIS}/api${pfad}`, {
      method,
      headers: {
        ...(alsAgent ? { Authorization: `Bearer ${key}` } : { Cookie: cookie }),
        ...(json !== undefined && !(json instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...headers
      },
      body: json === undefined ? undefined : json instanceof FormData ? json : JSON.stringify(json)
    });
    const text = await res.text();
    let daten = {};
    try { daten = text ? JSON.parse(text) : {}; } catch { daten = { roh: text }; }
    return Object.defineProperties(daten, { status: { value: res.status }, kopf: { value: res.headers } });
  }

  if (!key) key = (await api('POST', '/keys', { name: 'Test' })).key.rawToken;

  async function deploy(felder) {
    const form = new FormData();
    for (const [k, v] of Object.entries(felder)) {
      if (k === 'zip') form.append('file', new Blob([v]), felder.dateiname || 'projekt.zip');
      else if (k !== 'dateiname') form.append(k, v);
    }
    return api('POST', '/deploy', form);
  }

  return {
    api, deploy, db, dataDir, cookie, key,
    ausgabe: () => ausgabe,
    app: async (slug) => (await api('GET', `/apps/${slug}`)).app,
    pfad: (id, ...rest) => path.join(dataDir, 'apps', id, ...rest),
    async stoppe({ behalten = false } = {}) {
      db.close();
      if (kind.exitCode === null) {
        const ende = new Promise((r) => kind.once('exit', r));
        kind.kill();
        await ende;
      }
      if (!behalten) fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  };
}

/** Nachgebaute Docker-Engine: baut und startet nichts, führt aber Buch und liefert echte Ports. */
export async function falschesDocker() {
  const container = new Map();
  const protokoll = [];
  // beimStart(c) → false: der Container stürzt gleich nach dem Start ab. c.stumm: läuft, antwortet aber nie. c.code: Antwortstatus
  const docker = { container, protokoll, bauzeit: 0, stopzeit: 0, beimStart: null, stopKaputt: false };

  const finde = (ref) => [...container.values()].find((c) => c.id === ref || c.name === ref);
  const start = async (c) => {
    if (c.server) await halt(c);
    c.state = {};
    if (docker.beimStart?.(c) === false) { c.state = { ExitCode: 1, ...c.state }; return; }
    c.server = http.createServer((q, r) => { if (c.stumm) return; r.statusCode = c.code || 200; r.setHeader('Content-Type', 'text/html'); r.end(`Container ${c.name}`); });
    await new Promise((r) => c.server.listen(0, '127.0.0.1', r)); // wie Docker: jedes Mal ein neuer Port
    c.port = c.server.address().port;
  };
  const halt = async (c) => {
    const s = c.server;
    c.server = null;
    if (s) {
      s.closeAllConnections();
      await new Promise((r) => s.close(r));
    }
  };

  const server = http.createServer(async (req, res) => {
    const teile = [];
    for await (const t of req) teile.push(t);
    const url = new URL(req.url, 'http://docker');
    const pfad = url.pathname.replace(/^\/v[\d.]+/, '');
    const json = (status, daten) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(daten === undefined ? undefined : JSON.stringify(daten)); };
    if (pfad === '/_ping') return res.end('OK');
    if (pfad === '/networks') return json(200, [{ Name: 'snaphost-net' }]);
    if (pfad === '/build') {
      protokoll.push(`build ${url.searchParams.get('t')}`);
      await warte(docker.bauzeit);
      return json(200, { stream: 'Fertig\n' });
    }
    if (pfad === '/containers/json') return json(200, [...container.values()].map((c) => ({ Id: c.id, Names: [`/${c.name}`], State: c.server ? 'running' : 'exited' })));
    if (pfad === '/containers/create') {
      const c = { id: crypto.randomBytes(32).toString('hex'), name: url.searchParams.get('name'), auftrag: JSON.parse(Buffer.concat(teile)) };
      container.set(c.id, c);
      return json(201, { Id: c.id });
    }
    const [, ref, aktion] = /^\/containers\/([^/]+)(?:\/(\w+))?$/.exec(pfad) || [];
    const c = finde(ref);
    if (!c) return json(404, { message: 'No such container' });
    if (req.method !== 'GET') protokoll.push(`${aktion || 'remove'} ${c.name}`);
    if (aktion === 'json') return json(200, { Id: c.id, State: { Running: !!c.server, ...c.state }, NetworkSettings: { Ports: c.server ? { [Object.keys(c.auftrag.ExposedPorts)[0]]: [{ HostIp: '127.0.0.1', HostPort: String(c.port) }] } : {}, Networks: {} } });
    if (aktion === 'start' || aktion === 'restart') { await start(c); return json(204); }
    if (aktion === 'stop') { if (docker.stopKaputt) return json(500, { message: 'klemmt' }); await halt(c); await warte(docker.stopzeit); return json(204); }
    if (req.method === 'DELETE') { await halt(c); container.delete(c.id); return json(204); }
    json(404, { message: 'unbekannt' });
  });

  const name = `snaphost-test-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  docker.socket = process.platform === 'win32' ? `//./pipe/${name}` : path.join(os.tmpdir(), `${name}.sock`);
  await new Promise((r) => server.listen(docker.socket, r));
  server.unref(); // scheitert ein before(), soll der Lauf nicht für immer hängen
  docker.stoppe = async () => {
    for (const c of container.values()) await halt(c);
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  };
  return docker;
}
