#!/usr/bin/env node

/**
 * SnapHost CLI
 * Official command-line interface for deploying, managing, and debugging
 * applications on your private SnapHost cloud.
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import { execSync } from 'child_process';
import readline from 'readline';

const CONFIG_DIR = path.join(os.homedir(), '.snaphost');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
const DEFAULT_SERVER = 'https://run.lspx.org';

// -------------------------------------------------------------
// Config Store (Persists token securely on developer's machine)
// -------------------------------------------------------------
function getSavedConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    }
  } catch (_) {}
  return {};
}

function saveConfig(cfg) {
  try {
    if (!fs.existsSync(CONFIG_DIR)) {
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
    }
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf-8');
  } catch (err) {
    console.error(`Fehler beim Speichern der Konfiguration: ${err.message}`);
  }
}

function resolveCredentials(flags = {}) {
  const saved = getSavedConfig();
  const server = flags.server || process.env.SNAPHOST_SERVER || process.env.DEPLOY_SERVER || saved.server || DEFAULT_SERVER;
  const token = flags.token || process.env.SNAPHOST_TOKEN || process.env.DEPLOY_TOKEN || saved.token || '';
  return {
    server: server.replace(/\/+$/, ''),
    token: token.trim()
  };
}

// Mask token for secure display
function maskToken(tok) {
  if (!tok) return '(nicht konfiguriert)';
  if (tok.length <= 16) return '****';
  return `${tok.slice(0, 10)}...${tok.slice(-6)}`;
}

// -------------------------------------------------------------
// Helper: Pack files into ZIP buffer (excludes node_modules etc.)
// -------------------------------------------------------------
async function createZipBuffer(targetPath) {
  // If already a zip file, return as buffer directly
  if (fs.statSync(targetPath).isFile()) {
    return fs.readFileSync(targetPath);
  }

  const ignoreList = new Set([
    'node_modules', '.git', '.env', '.DS_Store', 'Thumbs.db',
    '.next', '.nuxt', '.cache', 'dist.zip', 'bundle.zip', 'deploy.zip'
  ]);

  try {
    const AdmZip = (await import('adm-zip')).default;
    const zip = new AdmZip();

    function addDirRecursive(currentDir, zipPrefix = '') {
      const entries = fs.readdirSync(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        if (ignoreList.has(entry.name)) continue;
        const fullPath = path.join(currentDir, entry.name);
        const entryZipPath = zipPrefix ? `${zipPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          addDirRecursive(fullPath, entryZipPath);
        } else if (entry.isFile()) {
          zip.addLocalFile(fullPath, zipPrefix);
        }
      }
    }

    addDirRecursive(targetPath);
    return zip.toBuffer();
  } catch (_) {
    // OS-level fallback
    const tempZip = path.join(os.tmpdir(), `snaphost-${Date.now()}.zip`);
    if (process.platform === 'win32') {
      execSync(`powershell -NoProfile -Command "Compress-Archive -Path '${targetPath}\\*' -DestinationPath '${tempZip}' -Force"`);
    } else {
      execSync(`cd "${targetPath}" && zip -r "${tempZip}" . -x "node_modules/*" ".git/*" ".env"`);
    }
    const buf = fs.readFileSync(tempZip);
    try { fs.unlinkSync(tempZip); } catch (_) {}
    return buf;
  }
}

// -------------------------------------------------------------
// Helper: Extract ZIP buffer to target directory
// -------------------------------------------------------------
async function extractZipBuffer(buffer, destinationDir) {
  try {
    const AdmZip = (await import('adm-zip')).default;
    const zip = new AdmZip(buffer);
    zip.extractAllTo(destinationDir, true);
    return;
  } catch (_) {
    // OS-level fallback
    const tempZip = path.join(os.tmpdir(), `snaphost-pull-${Date.now()}.zip`);
    fs.writeFileSync(tempZip, buffer);
    try {
      if (process.platform === 'win32') {
        execSync(`powershell -NoProfile -Command "Expand-Archive -Path '${tempZip}' -DestinationPath '${destinationDir}' -Force"`);
      } else {
        execSync(`unzip -q -o "${tempZip}" -d "${destinationDir}"`);
      }
    } finally {
      try { fs.unlinkSync(tempZip); } catch (_) {}
    }
  }
}

// -------------------------------------------------------------
// Helper: Resolve deploy target (auto-detect dist/build/out) and pack it
// Shared by "deploy" and the MCP server, so it must not print to stdout.
// -------------------------------------------------------------
async function packTarget(inputPath = '.') {
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Pfad "${inputPath}" existiert nicht.`);
  }

  let target = inputPath;
  let detected = null;
  if (fs.statSync(target).isDirectory()) {
    for (const dir of ['dist', 'build', 'out']) {
      if (fs.existsSync(path.join(target, dir, 'index.html'))) {
        detected = dir;
        target = path.join(target, dir);
        break;
      }
    }
  }

  const isHtml = fs.statSync(target).isFile() && target.toLowerCase().endsWith('.html');
  const buffer = isHtml ? fs.readFileSync(target) : await createZipBuffer(target);
  // Name the upload after the project folder (not "dist"), so the subdomain is derived from it
  const filename = isHtml ? path.basename(target) : `${path.basename(path.resolve(inputPath)) || 'bundle'}.zip`;
  return { buffer, filename, target: path.resolve(target), detected };
}

// -------------------------------------------------------------
// CLI Commands
// -------------------------------------------------------------
async function cmdLogin(args, flags) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const question = (query) => new Promise(res => rl.question(query, res));

  const saved = getSavedConfig();
  const server = flags.server || (await question(`SnapHost Server [${saved.server || DEFAULT_SERVER}]: `)) || saved.server || DEFAULT_SERVER;
  const token = flags.token || (await question('API-Token (z. B. sh_live_...): '));
  rl.close();

  if (!token.trim()) {
    console.error('❌ Fehler: Kein API-Token angegeben.');
    process.exit(1);
  }

  saveConfig({
    server: server.trim().replace(/\/+$/, ''),
    token: token.trim(),
    savedAt: new Date().toISOString()
  });

  console.log('\n✓ Zugangsdaten erfolgreich in ~/.snaphost/config.json gespeichert!');
  console.log(`• Server: ${server}`);
  console.log(`• Token:  ${maskToken(token)}`);
  console.log('\nDu (und deine KI-Assistenten) können SnapHost jetzt ohne Eingabe des Tokens nutzen.');
}

async function cmdLogout() {
  if (fs.existsSync(CONFIG_FILE)) {
    fs.unlinkSync(CONFIG_FILE);
  }
  console.log('✓ Lokale SnapHost Zugangsdaten erfolgreich gelöscht.');
}

async function cmdWhoami(args, flags) {
  const { server, token } = resolveCredentials(flags);
  console.log('⚡ SnapHost CLI Status:');
  console.log(`• Server: ${server}`);
  console.log(`• Token:  ${maskToken(token)}`);

  if (!token) {
    console.log('\n⚠️  Kein Token gefunden. Bitte führe "snaphost login" aus.');
    return;
  }

  try {
    const res = await fetch(`${server}/api/apps`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (data.ok || data.success) {
      console.log(`✓ Verbindung erfolgreich! (${data.apps?.length || 0} aktive Apps auf dem Server)`);
    } else {
      console.log(`❌ Authentifizierung fehlgeschlagen: ${data.error || 'Ungültiger Token'}`);
    }
  } catch (err) {
    console.log(`❌ Verbindungsfehler zu ${server}: ${err.message}`);
  }
}

async function cmdDeploy(args, flags) {
  const { server, token } = resolveCredentials(flags);
  if (!token) {
    console.error('❌ Kein API-Token hinterlegt. Führe zuerst "snaphost login" aus oder setze SNAPHOST_TOKEN.');
    process.exit(1);
  }

  let packed;
  try {
    packed = await packTarget(args[0] || '.');
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  }
  const { buffer, filename, target, detected } = packed;

  if (detected) console.log(`💡 Build-Ordner "${detected}/" automatisch erkannt.`);
  console.log(`⚡ Packe Projekt aus: ${target}...`);
  const sizeMb = (buffer.length / 1024 / 1024).toFixed(2);
  console.log(`📦 Archiv-Größe: ${sizeMb} MB. Lade hoch zu ${server}/api/deploy...`);

  const formData = new FormData();
  formData.append('file', new Blob([buffer]), filename);
  formData.append('source', path.resolve(args[0] || '.'));

  if (flags.slug) formData.append('slug', flags.slug);
  if (flags.ttl) formData.append('ttl', flags.ttl);
  if (flags.type) formData.append('type', flags.type);
  if (flags.spa) formData.append('spa', 'true');
  if (flags.password) formData.append('password', flags.password);
  if (flags.port) formData.append('port', flags.port);
  if (flags.title) formData.append('title', flags.title);
  if (flags.folder) formData.append('folder', flags.folder);

  try {
    const { createApiClient } = await import('../src/mcp.js');
    let data;
    try {
      data = await createApiClient(server, { Authorization: `Bearer ${token}` })('POST', '/deploy', { form: formData });
    } catch (err) {
      if (err.cause) throw err; // Netzwerk
      console.error(`\n❌ Deployment fehlgeschlagen: ${err.message}`);
      process.exit(1);
    }

    console.log('\n======================================================');
    console.log('🚀 DEPLOYMENT ERFOLGREICH BEREITGESTELLT!');
    console.log('======================================================');
    console.log(`🌐 URL:          ${data.url}`);
    console.log(`🏷️  Subdomain:    ${data.subdomain}`);
    console.log(`⚙️  Typ:          ${data.type}`);
    console.log(`🔢 Version:      v${data.version}`);
    if (data.folder) console.log(`📁 Ordner:       ${data.folder}`);
    console.log(`⏱️  Gültig bis:   ${data.expiresAt ? new Date(data.expiresAt).toLocaleString() : 'Dauerhaft (Permanent)'}`);
    console.log('======================================================\n');
    console.log(`Live-Logs ansehen:   snaphost logs ${data.subdomain}`);
    console.log(`Im Browser öffnen:   snaphost open ${data.subdomain}\n`);
  } catch (err) {
    console.error(`\n❌ Netzwerkfehler beim Upload: ${err.message}`);
    process.exit(1);
  }
}

async function cmdPull(args, flags) {
  const { server, token } = resolveCredentials(flags);
  const identifier = args[0];
  if (!identifier) {
    console.error('❌ Bitte Subdomain oder App-ID angeben: snaphost pull <slug> [zielordner]');
    process.exit(1);
  }

  const destDir = args[1] || flags.out || flags.dir || path.join(process.cwd(), identifier);
  console.log(`⚡ Lade Quellcode für '${identifier}' von ${server} herunter...`);

  try {
    const headers = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${server}/api/apps/${identifier}/download`, { headers });
    if (res.status === 401 || res.status === 403) {
      console.error('❌ Nicht autorisiert. Bitte führe "snaphost login" aus oder gib ein gültiges Token an.');
      process.exit(1);
    }
    if (res.status === 404) {
      console.error(`❌ Bereitstellung oder Quellcode für '${identifier}' nicht gefunden.`);
      process.exit(1);
    }
    if (!res.ok) {
      const errText = await res.text();
      console.error(`❌ Download fehlgeschlagen (${res.status}): ${errText}`);
      process.exit(1);
    }

    const arrayBuffer = await res.arrayBuffer();
    const zipBuffer = Buffer.from(arrayBuffer);

    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }

    await extractZipBuffer(zipBuffer, destDir);

    console.log(`\n✓ Quellcode für '${identifier}' erfolgreich heruntergeladen und entpackt!`);
    console.log(`• Zielverzeichnis: ${path.resolve(destDir)}`);
    console.log(`\nNächste Schritte:`);
    console.log(`  cd ${path.relative(process.cwd(), destDir) || '.'}`);
    console.log(`  # Quellcode anpassen / entwickeln`);
    console.log(`  npx snaphost deploy\n`);
  } catch (err) {
    console.error(`❌ Fehler beim Herunterladen: ${err.message}`);
    process.exit(1);
  }
}

async function cmdLogs(args, flags) {
  const { server, token } = resolveCredentials(flags);
  const identifier = args[0];
  if (!identifier) {
    console.error('❌ Bitte Subdomain oder App-ID angeben: snaphost logs <slug>');
    process.exit(1);
  }

  const tail = flags.tail || 100;
  try {
    const res = await fetch(`${server}/api/apps/${identifier}/logs?tail=${tail}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    console.log(`\n📋 Logs für '${identifier}' (letzte ${tail} Zeilen):\n`);
    console.log(data.logs || data.error || '(Keine Logs vorhanden)');
  } catch (err) {
    console.error(`❌ Fehler beim Abrufen der Logs: ${err.message}`);
  }
}

async function cmdStatus(args, flags) {
  const { server, token } = resolveCredentials(flags);
  const identifier = args[0];
  if (!identifier) {
    console.error('❌ Bitte Subdomain oder App-ID angeben: snaphost status <slug>');
    process.exit(1);
  }

  try {
    const res = await fetch(`${server}/api/apps/${identifier}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (!data.success && !data.ok) {
      console.error(`❌ ${data.error || 'App nicht gefunden'}`);
      return;
    }
    const app = data.app || data;
    console.log('\n📊 App-Status:');
    console.log('───────────────────────────────────────');
    console.log(`• Subdomain:    ${app.subdomain}`);
    console.log(`• Titel:        ${app.title || app.subdomain}`);
    console.log(`• Status:       ${app.status} (Live: ${app.liveStatus || app.status})`);
    console.log(`• Ordner:       ${app.folder || 'Startseite'}`);
    console.log(`• Typ:          ${app.type}`);
    console.log(`• Version:      v${app.version || 1}`);
    console.log(`• URL:          ${app.url}`);
    console.log(`• Erstellt am:  ${new Date(app.created_at).toLocaleString()}`);
    console.log(`• Läuft ab:     ${app.expires_at ? new Date(app.expires_at).toLocaleString() : 'Dauerhaft'}`);
    console.log(`• Passwort:     ${app.password ? 'Aktiv (geschützt)' : 'Öffentlich'}`);
    console.log('───────────────────────────────────────\n');
  } catch (err) {
    console.error(`❌ Fehler beim Abrufen des Status: ${err.message}`);
  }
}

async function cmdList(args, flags) {
  const { server, token } = resolveCredentials(flags);
  try {
    const res = await fetch(`${server}/api/apps`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    const apps = data.apps || [];
    if (apps.length === 0) {
      console.log('📭 Keine aktiven Bereitstellungen vorhanden.');
      return;
    }

    console.log(`\n📋 Aktive Bereitstellungen auf ${server} (${apps.length}):\n`);
    const rows = apps.map(a => ({
      Slug: a.subdomain,
      Ordner: a.folder || '',
      Typ: a.type,
      Status: a.status,
      Ver: `v${a.version || 1}`,
      URL: a.url
    }));
    console.table(rows);
    console.log('');
  } catch (err) {
    console.error(`❌ Fehler beim Laden der Liste: ${err.message}`);
  }
}

async function cmdRestart(args, flags) {
  const { server, token } = resolveCredentials(flags);
  const identifier = args[0];
  if (!identifier) {
    console.error('❌ Bitte Subdomain oder App-ID angeben: snaphost restart <slug>');
    process.exit(1);
  }

  try {
    const res = await fetch(`${server}/api/apps/${identifier}/restart`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (data.success || data.ok) {
      console.log(`✓ App '${identifier}' erfolgreich neu gestartet!`);
    } else {
      console.error(`❌ ${data.error || 'Fehler beim Neustart'}`);
    }
  } catch (err) {
    console.error(`❌ Fehler: ${err.message}`);
  }
}

async function cmdRebuild(args, flags) {
  const { server, token } = resolveCredentials(flags);
  const identifier = args[0];
  if (!identifier) {
    console.error('❌ Bitte Subdomain oder App-ID angeben: snaphost rebuild <slug>');
    process.exit(1);
  }

  console.log(`⚡ Starte Rebuild für '${identifier}'...`);
  try {
    const res = await fetch(`${server}/api/apps/${identifier}/rebuild`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (data.success || data.ok) {
      console.log(`✓ Rebuild für '${identifier}' erfolgreich abgeschlossen!`);
      console.log(`🌐 URL: ${data.url}`);
    } else {
      console.error(`❌ Rebuild fehlgeschlagen: ${data.error}`);
    }
  } catch (err) {
    console.error(`❌ Fehler: ${err.message}`);
  }
}

async function cmdRollback(args, flags) {
  const { server, token } = resolveCredentials(flags);
  const identifier = args[0];
  if (!identifier) {
    console.error('❌ Bitte Subdomain oder App-ID angeben: snaphost rollback <slug>');
    process.exit(1);
  }

  try {
    const res = await fetch(`${server}/api/apps/${identifier}/rollback`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ version: flags.version ? parseInt(flags.version, 10) : undefined })
    });
    const data = await res.json();
    if (data.success || data.ok) {
      console.log(`✓ Rollback erfolgreich auf Version v${data.version}!`);
    } else {
      console.error(`❌ Rollback fehlgeschlagen: ${data.error}`);
    }
  } catch (err) {
    console.error(`❌ Fehler: ${err.message}`);
  }
}

async function cmdStop(args, flags) {
  const { server, token } = resolveCredentials(flags);
  const identifier = args[0];
  if (!identifier) {
    console.error('❌ Bitte Subdomain oder App-ID angeben: snaphost stop <slug>');
    process.exit(1);
  }

  try {
    const res = await fetch(`${server}/api/apps/${identifier}/stop`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    });
    const data = await res.json();
    if (data.success || data.ok) {
      console.log(`✓ App '${identifier}' angehalten (offline genommen).`);
    } else {
      console.error(`❌ Fehler beim Anhalten: ${data.error || 'Aktion fehlgeschlagen'}`);
    }
  } catch (err) {
    console.error(`❌ Fehler: ${err.message}`);
  }
}

async function cmdDelete(args, flags) {
  const { server, token } = resolveCredentials(flags);
  const identifier = args[0];
  if (!identifier) {
    console.error('❌ Bitte Subdomain oder App-ID angeben: snaphost delete <slug> [--permanent]');
    process.exit(1);
  }

  try {
    const res = await fetch(`${server}/api/apps/${encodeURIComponent(identifier)}${flags.permanent ? '?permanent=1' : ''}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (data.success || data.ok) {
      console.log(`✓ ${data.message}`);
      if (!data.permanent) console.log(`  Zurückholen: snaphost restore ${identifier}`);
    } else {
      console.error(`❌ ${data.error || 'Fehler beim Löschen'}`);
    }
  } catch (err) {
    console.error(`❌ Fehler: ${err.message}`);
  }
}

async function cmdTrash(args, flags) {
  const { server, token } = resolveCredentials(flags);
  try {
    const res = await fetch(`${server}/api/trash`, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Papierkorb nicht lesbar');
    if (!data.apps.length) {
      console.log('Der Papierkorb ist leer.');
      return;
    }
    console.table(data.apps.map(a => ({ Slug: a.subdomain, ID: a.id, Titel: a.title, 'Tage übrig': a.daysLeft })));
    console.log('Zurückholen:         snaphost restore <slug>');
    console.log('Endgültig löschen:   snaphost delete <ID> --permanent');
  } catch (err) {
    console.error(`❌ Fehler: ${err.message}`);
    process.exit(1);
  }
}

async function cmdRestore(args, flags) {
  const { server, token } = resolveCredentials(flags);
  const identifier = args[0];
  if (!identifier) {
    console.error('❌ Bitte Subdomain oder App-ID angeben: snaphost restore <slug>');
    process.exit(1);
  }
  try {
    const res = await fetch(`${server}/api/trash/${encodeURIComponent(identifier)}/restore`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Wiederherstellen fehlgeschlagen');
    console.log(`✓ ${data.message}`);
    console.log(`🌐 URL: ${data.app.url}`);
  } catch (err) {
    console.error(`❌ Fehler: ${err.message}`);
    process.exit(1);
  }
}

async function cmdOpen(args, flags) {
  const { server, token } = resolveCredentials(flags);
  const identifier = args[0];
  if (!identifier) {
    console.error('❌ Bitte Subdomain angeben: snaphost open <slug>');
    process.exit(1);
  }

  try {
    const res = await fetch(`${server}/api/apps/${identifier}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    const url = data.app?.url || data.url || `https://${identifier}.lspx.org`;
    console.log(`Öffne im Browser: ${url}`);
    const startCmd = process.platform === 'win32' ? 'start' : (process.platform === 'darwin' ? 'open' : 'xdg-open');
    execSync(`${startCmd} ${url}`);
  } catch (_) {
    execSync(`${process.platform === 'win32' ? 'start' : 'open'} https://${identifier}.lspx.org`);
  }
}

async function cmdData(args, flags) {
  const { server, token } = resolveCredentials(flags);
  const subAction = (args[0] === 'pull' || args[0] === 'download' || args[0] === 'reset') ? args[0] : null;
  const identifier = subAction ? args[1] : args[0];

  if (!identifier) {
    console.error('❌ Bitte Subdomain angeben:');
    console.error('  snaphost data <slug>                # Status & SQLite-Tabellen anzeigen');
    console.error('  snaphost data pull <slug> [ordner]  # Datenbank & Dateien herunterladen');
    console.error('  snaphost data reset <slug>          # Speicher leeren');
    process.exit(1);
  }

  // 1. Data pull / download
  if (subAction === 'pull' || subAction === 'download') {
    const destDir = args[2] || flags.out || path.join(process.cwd(), `${identifier}-data`);
    console.log(`⚡ Lade persistenten Speicher für '${identifier}' herunter...`);
    try {
      const res = await fetch(`${server}/api/apps/${identifier}/data/download`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        console.error(`❌ Download fehlgeschlagen: ${data.error || res.statusText}`);
        process.exit(1);
      }
      const arrayBuffer = await res.arrayBuffer();
      const zipBuffer = Buffer.from(arrayBuffer);
      if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
      await extractZipBuffer(zipBuffer, destDir);
      console.log(`\n✓ Daten für '${identifier}' erfolgreich heruntergeladen & entpackt!`);
      console.log(`• Zielverzeichnis: ${path.resolve(destDir)}`);
    } catch (err) {
      console.error(`❌ Fehler: ${err.message}`);
      process.exit(1);
    }
    return;
  }

  // 2. Data reset
  if (subAction === 'reset') {
    console.log(`⚡ Setze Speicher für '${identifier}' zurück...`);
    try {
      const res = await fetch(`${server}/api/apps/${identifier}/data`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.ok || data.success) {
        console.log(`✓ ${data.message || 'Speicher erfolgreich geleert.'}`);
      } else {
        console.error(`❌ Fehler: ${data.error || 'Aktion fehlgeschlagen'}`);
      }
    } catch (err) {
      console.error(`❌ Fehler: ${err.message}`);
    }
    return;
  }

  // 3. Default: Show status, files & tables
  try {
    const res = await fetch(`${server}/api/apps/${identifier}/data`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (!data.ok && !data.success) {
      console.error(`❌ Fehler: ${data.error || 'App nicht gefunden'}`);
      return;
    }

    const st = data.storage;
    const kb = (st.totalSizeBytes / 1024).toFixed(1);
    console.log(`\n📁 Persistenter Speicher für '${identifier}':`);
    console.log(`• Container-Pfade:  /data und /app/data (process.env.DATA_DIR)`);
    console.log(`• Status:            ${st.fileCount > 0 ? `Aktiv (${st.fileCount} Dateien, ${kb} KB)` : 'Bereit (noch keine Dateien angelegt)'}`);

    if (st.files && st.files.length > 0) {
      console.log('\n📄 Gespeicherte Dateien:');
      for (const f of st.files) {
        const fSize = f.sizeBytes < 1024 ? `${f.sizeBytes} B` : `${(f.sizeBytes / 1024).toFixed(1)} KB`;
        const dateStr = new Date(f.mtime).toLocaleString('de-DE');
        console.log(`  - ${f.path.padEnd(24)} (${fSize}, geändert: ${dateStr})`);
      }
    }

    if (st.sqlite && st.sqlite.tables && st.sqlite.tables.length > 0) {
      console.log(`\n🗄️  SQLite-Datenbank (${st.sqlite.file}):`);
      for (const tbl of st.sqlite.tables) {
        const colStr = tbl.columns && tbl.columns.length > 0 ? ` [${tbl.columns.map(c => c.name || c).join(', ')}]` : '';
        console.log(`  • ${tbl.name}: ${tbl.rowCount} Einträge${colStr}`);
      }
    } else {
      console.log('\n💡 Hinweis für Node.js/SQLite:');
      console.log('  Dateien im Ordner ./data oder /data bleiben dauerhaft über alle Deploys erhalten.');
      console.log('  Umgebungsvariable: process.env.DATA_DIR oder process.env.DATABASE_PATH');
    }
    console.log('');
  } catch (err) {
    console.error(`❌ Fehler beim Abrufen der Speicherdaten: ${err.message}`);
  }
}

async function cmdMcp(args, flags) {
  // stdout gehört ab hier dem MCP-Protokoll – Hinweise nur nach stderr.
  const { server, token } = resolveCredentials(flags);
  const { createApiClient, createMcpServer, createRemote, runStdio } = await import('../src/mcp.js');
  if (!token) {
    console.error('[snaphost mcp] Warnung: Kein API-Token gefunden ("snaphost login" oder SNAPHOST_TOKEN). Tools werden mit 401 antworten.');
  }
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  runStdio(createMcpServer({
    api: createApiClient(server, headers),
    remote: token ? createRemote(server, headers) : null,
    local: {
      pack: packTarget,
      extract: async (buffer, dir) => {
        fs.mkdirSync(dir, { recursive: true });
        await extractZipBuffer(buffer, dir);
      }
    }
  }));
  console.error(`[snaphost mcp] MCP-Server (stdio) bereit – Server: ${server}`);
}

function showHelp() {
  console.log(`
⚡ SnapHost CLI - Das offizielle Terminal-Werkzeug

NUTZUNG:
  snaphost <befehl> [argumente] [flags]
  npx snaphost <befehl> [argumente] [flags]

BEFEHLE:
  deploy [pfad]      Projekt hochladen (Dateien, Ordner, dist/, ZIP oder .html)
  pull <slug> [dir]  Quellcode herunterladen & entpacken (Alias: download, clone)
  data <slug>        Persistente Datenbank & Speicher (/data) verwalten
  logs <slug>        Live-Container & Build-Logs ausgeben (z. B. snaphost logs mein-spiel)
  status <slug>      Status, Version, URL und Details einer App prüfen
  list (oder ls)     Alle aktiven Bereitstellungen tabellarisch auflisten
  restart <slug>     Container neu starten / statische Seite reaktivieren
  rebuild <slug>     Container neu bauen aus vorhandenen Dateien
  rollback <slug>    Sofortiges Rollback zur vorherigen Version
  stop <slug>        App / Container anhalten (offline nehmen)
  start <slug>       Angehaltene App wieder online schalten
  delete <slug>      App in den Papierkorb legen (Alias: rm), mit --permanent endgültig löschen
  trash              Papierkorb anzeigen
  restore <slug>     App aus dem Papierkorb zurückholen
  open <slug>        App-URL direkt im Standardbrowser öffnen
  login              API-Token & Server einmalig sicher lokal abspeichern
  logout             Gespeicherte Zugangsdaten löschen
  whoami             Aktuellen Login- und Serverstatus anzeigen
  mcp                MCP-Server (stdio) für Claude Code, Cursor & Co. starten

FLAGS:
  --slug <name>      Wunsch-Subdomain festlegen (Standard: abgeleitet aus Ordner/Datei)
  --ttl <dauer>      Gültigkeitsdauer: 1h, 6h, 24h, 7d, 30d, permanent (Standard: 24h)
  --title <name>     Anzeigename in der Oberfläche
  --folder <ordner>  Ordner für eine neue App (fehlt er, wird er angelegt)
  --type <typ>       static, docker, node, auto (Standard: auto)
  --spa              Aktiviert Single-Page-App 404 Fallback
  --password <pw>    HTTP Basic Auth Passwortschutz aktivieren
  --server <url>     Server-URL überschreiben (Standard: https://run.lspx.org)
  --token <token>    API-Token überschreiben (Standard: aus ~/.snaphost/config.json)

BEISPIELE:
  npx snaphost deploy                                    # Aktuellen Ordner deployen
  npx snaphost pull mein-spiel                           # Quellcode herunterladen & entpacken
  npx snaphost data mein-spiel                           # Datenbank & Tabellen anzeigen
  npx snaphost data pull mein-spiel                      # DB-Dateien lokal herunterladen
  npx snaphost deploy ./dist --slug mein-spiel           # Build-Ordner mit festem Namen
  npx snaphost deploy . --ttl permanent                  # Dauerhafter Link
  npx snaphost logs mein-spiel --tail 150                # Logs zum Debuggen lesen
  npx snaphost restart mein-spiel                        # App neu starten
`);
}

// -------------------------------------------------------------
// Argument & Flag Parser
// -------------------------------------------------------------
const SWITCHES = new Set(['spa', 'permanent']); // stehen allein, das nächste Wort gehört nicht dazu

async function main() {
  const rawArgs = process.argv.slice(2);
  const command = rawArgs[0];
  const positional = [];
  const flags = {};

  for (let i = 1; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = rawArgs[i + 1];
      if (next && !next.startsWith('--') && !SWITCHES.has(key)) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }

  switch (command) {
    case 'login':
      await cmdLogin(positional, flags);
      break;
    case 'logout':
      await cmdLogout();
      break;
    case 'whoami':
      await cmdWhoami(positional, flags);
      break;
    case 'deploy':
      await cmdDeploy(positional, flags);
      break;
    case 'pull':
    case 'download':
    case 'clone':
      await cmdPull(positional, flags);
      break;
    case 'data':
    case 'db':
    case 'storage':
      await cmdData(positional, flags);
      break;
    case 'logs':
      await cmdLogs(positional, flags);
      break;
    case 'status':
    case 'info':
      await cmdStatus(positional, flags);
      break;
    case 'list':
    case 'ls':
      await cmdList(positional, flags);
      break;
    case 'restart':
      await cmdRestart(positional, flags);
      break;
    case 'rebuild':
      await cmdRebuild(positional, flags);
      break;
    case 'rollback':
      await cmdRollback(positional, flags);
      break;
    case 'stop':
      await cmdStop(positional, flags);
      break;
    case 'start':
      await cmdRestart(positional, flags);
      break;
    case 'delete':
    case 'rm':
      await cmdDelete(positional, flags);
      break;
    case 'trash':
      await cmdTrash(positional, flags);
      break;
    case 'restore':
      await cmdRestore(positional, flags);
      break;
    case 'open':
      await cmdOpen(positional, flags);
      break;
    case 'mcp':
      await cmdMcp(positional, flags);
      break;
    case 'help':
    case '--help':
    case '-h':
    case undefined:
      showHelp();
      break;
    default:
      console.error(`Unbekannter Befehl: "${command}". Führe "snaphost --help" für Hilfe aus.`);
      process.exit(1);
  }
}

main().catch(err => {
  console.error(`Unerwarteter Fehler: ${err.message}`);
  process.exit(1);
});
