# SnapHost – Dokumentation & CLI-Leitfaden

SnapHost ist eine private Self-Hosted Cloud- & Deployment-Plattform (ähnlich wie Vercel, Railway oder Coolify) auf eigenem Server.
Projekte werden direkt per Terminal über die SnapHost CLI (`npx snaphost` oder global `snaphost`) bereitgestellt, überwacht und verwaltet.

- **Server Basis-URL:** `https://DEINE_SNAPHOST_DOMAIN`
- **Bereitgestellte Apps laufen unter:** `https://<slug>.DEINE_SNAPHOST_DOMAIN`

---

## 🚀 1. Projekt bereitstellen (Deploy)

Die CLI erkennt automatisch den Build-Ordner (`./dist`, `./build`, `./out`) oder nutzt das aktuelle Verzeichnis:

### Frontend / Statische Webseiten (HTML, CSS, JS, Vite, React, Vue, Svelte):
```bash
# Projekt bauen (falls nötig):
npm run build

# Automatischer Deploy (sucht dist/ oder aktuelles Verzeichnis):
npx snaphost deploy

# Gezielt den Build-Ordner mit Subdomain und dauerhafter Laufzeit bereitstellen:
npx snaphost deploy ./dist --slug mein-projekt --ttl permanent

# Ordner und Anzeigename festlegen (fehlt der Ordner, wird er angelegt):
npx snaphost deploy ./dist --slug mein-projekt --folder Spiele --title "Mein Projekt"

# Optional mit HTTP Basic Auth Passwortschutz:
npx snaphost deploy ./dist --slug mein-projekt --password geheim
```

### Fullstack / Backend / Multiplayer (Node.js, Express, WebSockets, Docker):
```bash
# Im Projektverzeichnis ausführen (package.json mit "start"-Script erforderlich):
npx snaphost deploy . --slug mein-backend --ttl permanent
```

---

## 🔍 2. Logs & Debugging (Fehleranalyse)

Falls ein Container oder eine Web-App nach dem Start Fehler meldet oder nicht erreichbar ist, können die Logs direkt über die CLI ausgelesen werden:

```bash
# Live-Logs der Anwendung / des Containers abrufen (letzte 100 Zeilen):
npx snaphost logs mein-projekt --tail 100

# Status, Port, Version, interne URL und Container-ID prüfen:
npx snaphost status mein-projekt
```

---

## 🔄 3. Verwaltung & Lifecycle

```bash
# Container neu starten (z. B. nach Konfigurationsanpassungen):
npx snaphost restart mein-projekt

# Container komplett neu bauen (Rebuild aus hochgeladenem Code):
npx snaphost rebuild mein-projekt

# Sofortiges Rollback zur vorherigen stabilen Version:
npx snaphost rollback mein-projekt

# Quellcode herunterladen & entpacken (z. B. für Weiterentwicklung oder KI-Bearbeitung):
npx snaphost pull mein-projekt
# Optional in einen bestimmten Zielordner:
npx snaphost pull mein-projekt ./zielordner

# Persistente Datenbank (/data) prüfen & SQLite-Tabellen anzeigen:
npx snaphost data mein-projekt

# Datenbank & Dateien lokal herunterladen:
npx snaphost data pull mein-projekt

# Speicher leeren (Reset):
npx snaphost data reset mein-projekt

# App / Container anhalten (offline nehmen):
npx snaphost stop mein-projekt

# Angehaltene App wieder online schalten:
npx snaphost start mein-projekt

# In den Papierkorb legen (bleibt 14 Tage), ansehen, zurückholen:
npx snaphost delete mein-projekt
npx snaphost trash
npx snaphost restore mein-projekt

# Endgültig löschen, inklusive gespeicherter Daten (aus dem Papierkorb mit der ID aus `snaphost trash`):
npx snaphost delete mein-projekt --permanent

# Alle aktiven Bereitstellungen auflisten:
npx snaphost list

# Live-URL direkt im Browser öffnen:
npx snaphost open mein-projekt
```

---

## ⚙️ 4. Projektkonfiguration (`deploy.json`)

Im Projektverzeichnis kann optional eine `deploy.json` hinterlegt werden:

```json
{
  "name": "mein-projekt",
  "type": "docker",
  "port": 3000,
  "spa": true,
  "env": {
    "NODE_ENV": "production"
  }
}
```

### Technische Vorgaben für Apps & Container:
- **Port:** Node.js-Server lauschen auf `process.env.PORT` (Fallback: `3000`) und binden an `0.0.0.0`:
  `const port = process.env.PORT || 3000; server.listen(port, '0.0.0.0');`
- **Persistente Datenbank / Speicher:** Der Ordner `/data` bzw. `./data` (und Umgebungsvariable `process.env.DATA_DIR`, `process.env.DATABASE_PATH = /app/data/app.db`) ist dauerhaft persistent gemountet. Alle Daten (z. B. SQLite-Tabellen oder JSON-Dateien) bleiben bei jedem Deploy und Rebuild erhalten. Keine Passwörter oder externe Datenbanken nötig!
- **WebSockets:** Nutzen denselben HTTP-Server und Port wie die Web-App.
- **Dateipfade:** In HTML/CSS stets relative Pfade verwenden (z. B. `./app.js`, nicht `/app.js`).
- `node_modules` und `.git` werden von der CLI automatisch vom Upload ausgeschlossen.

---

## 💾 5. Persistente Datenbank & Speicher (Zero-Config)

SnapHost stellt für jeden Docker- bzw. Node.js-Container automatisch ein persistentes Volume unter `/data` und `./data` bereit. Alle Daten darin bleiben bei neuen Versionen, Rebuilds und Rollbacks dauerhaft erhalten:

- **Umgebungsvariablen:**
  - `process.env.DATA_DIR` (`/app/data`)
  - `process.env.DATABASE_PATH` (`/app/data/app.db`)
- **Verwendung in Node.js mit SQLite (`better-sqlite3`):**
  ```javascript
  import Database from 'better-sqlite3';
  import path from 'path';

  const dbPath = process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'app.db');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL'); // so stört eine Sicherung das Schreiben nicht

  // Tabellen anlegen (bleiben dauerhaft erhalten):
  db.exec(`
    CREATE TABLE IF NOT EXISTS highscores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player TEXT,
      score INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
  ```
- **Schreiben während einer Sicherung:** SnapHost sichert die Daten vor jedem Update. Mit WAL (oben) schreibt die App dabei weiter. Mit `node:sqlite` zusätzlich `db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000')`, `better-sqlite3` wartet schon von selbst 5 Sekunden.
- **Live-Inspektion:** Die Tabellen und Zeilen können direkt im WebUI-Inspector unter dem Tab **"Speicher & DB"** oder per Terminal (`npx snaphost data <slug>`) eingesehen werden.

---

## 🔐 6. Authentifizierung & CLI-Setup

Die SnapHost CLI liest Zugangsdaten automatisch aus der lokalen Konfiguration (`~/.snaphost/config.json`) oder Umgebungsvariablen.

- **Status prüfen:**
  ```bash
  npx snaphost whoami
  ```
- **Einmalig anmelden:**
  ```bash
  npx snaphost login --server https://DEINE_SNAPHOST_DOMAIN
  ```
  *(Alternativ über Umgebungsvariablen: `SNAPHOST_SERVER=https://DEINE_SNAPHOST_DOMAIN` und `SNAPHOST_TOKEN=<token>`)*

Nach erfolgreichem Deployment ist das Projekt unter `https://<slug>.DEINE_SNAPHOST_DOMAIN` erreichbar.

---

## 🧩 7. MCP-Server (Claude Code, Cursor, Claude Desktop & Co.)

SnapHost spricht das **Model Context Protocol**. KI-Clients bekommen damit direkte Tools wie `deploy`, `list_apps`, `get_logs`, `rollback_app` statt Shell-Befehlen.

> **Am einfachsten:** Im Dashboard links auf **MCP-Server** klicken. Dort Programm, Verbindung und System wählen, einen API-Schlüssel erzeugen und den fertigen Befehl bzw. die Config kopieren.

### A. Lokal (empfohlen – kann Ordner direkt vom Rechner deployen)
Startet `snaphost mcp` als stdio-Server per `npx` direkt aus dem GitHub-Repo – kein lokaler Checkout nötig, immer der aktuelle `main`-Stand (Node.js 22+). Zugangsdaten kommen aus `SNAPHOST_TOKEN` / `SNAPHOST_SERVER` oder, falls nicht gesetzt, aus `snaphost login` (`~/.snaphost/config.json`).

```bash
# Claude Code – Windows (cmd /c ist für npx unter Windows nötig)
claude mcp add snaphost -s user -e SNAPHOST_SERVER=https://DEINE_SNAPHOST_DOMAIN -e SNAPHOST_TOKEN=sh_live_... -- cmd /c npx -y github:lspx-1/snaphost mcp

# Claude Code – macOS / Linux
claude mcp add snaphost -s user -e SNAPHOST_SERVER=https://DEINE_SNAPHOST_DOMAIN -e SNAPHOST_TOKEN=sh_live_... -- npx -y github:lspx-1/snaphost mcp

# Neu einrichten: vorher entfernen
claude mcp remove snaphost -s user
```

```json
// Cursor (~/.cursor/mcp.json) / Claude Desktop – unter macOS/Linux "command": "npx", "args": ["-y", "github:lspx-1/snaphost", "mcp"]
{
  "mcpServers": {
    "snaphost": {
      "command": "cmd",
      "args": ["/c", "npx", "-y", "github:lspx-1/snaphost", "mcp"],
      "env": { "SNAPHOST_SERVER": "https://DEINE_SNAPHOST_DOMAIN", "SNAPHOST_TOKEN": "sh_live_..." }
    }
  }
}
```

Neue Werkzeuge kommen ohne Neuinstallation an: Beim Start holt `snaphost mcp` Werkzeugliste und Anleitung vom Server. Lokal bleiben nur `deploy` mit `path` und `pull_source`. Ist der Server nicht erreichbar, gelten nach 3 Sekunden die eingebauten Werkzeuge.

### B. Remote (ohne lokale Installation)
Der Server bietet `POST https://DEINE_SNAPHOST_DOMAIN/mcp` (Streamable HTTP). Authentifizierung per API-Key. Dateien werden hier als Inhalt übergeben (`files` / `html`), lokale Pfade gehen nicht.

```bash
# Claude Code
claude mcp add snaphost -s user --transport http https://DEINE_SNAPHOST_DOMAIN/mcp --header "Authorization: Bearer sh_live_..."
```

```json
// Cursor
{ "mcpServers": { "snaphost": { "url": "https://DEINE_SNAPHOST_DOMAIN/mcp", "headers": { "Authorization": "Bearer sh_live_..." } } } }
```

> claude.ai im Browser unterstützt bei eigenen Connectoren nur OAuth – dafür ist der Remote-Endpunkt (noch) nicht ausgelegt.

### Sortieren und aufräumen lassen
Sag deinem Agenten einfach: „Sortier das mal und lösch das unnötige Zeug.“ Er sortiert alles in einem Schritt (mit `undo_organize` umkehrbar), nennt dir die überflüssigen Apps mit Gründen und legt sie erst nach deinem Ja in den Papierkorb. „Jam-Spiele ab jetzt immer nach Spiele“ merkt er sich als Regel, neue Projekte landen dann schon beim Hochladen dort.

### Verfügbare Tools
| Tool | Zweck |
| --- | --- |
| `deploy` | Projekt hochladen (`path` nur lokal, `files`, `html`), gibt die URL zurück. Bestehender `slug` → Update. Mit `from_app` Testkopie anlegen oder deren Stand zurückbringen |
| `list_files`, `read_file`, `search_files` | Dateien einer veröffentlichten App ansehen, auch vom Handy aus |
| `edit_files` | Mehrere Dateien direkt ändern, ergibt eine neue Version (`dry_run` zeigt nur den Unterschied) |
| `diff_versions` | Zwei Versionen oder zwei Apps vergleichen |
| `set_env` | Umgebungsvariablen setzen oder löschen (startet neu). Die Namen zeigt `get_app`, Werte nie |
| `list_apps`, `get_app` | Übersicht, Details mit Notiz, Umgebung (nur Namen) und Versionsverlauf |
| `get_logs` | Build-/Container-Logs (erste Anlaufstelle bei Fehlern) |
| `look_at_app` | App ansehen: Bild (PC, Handy), Status, Ladezeit, Konsolenfehler, misslungene Anfragen, Überbreite. Mit `steps` vorher tippen, scrollen, ausfüllen |
| `update_app` | Subdomain, TTL, Titel, Passwort, SPA, Ordner, Notiz ändern |
| `list_folders`, `organize_apps`, `undo_organize` | Startbildschirm mit Regeln und Wünschen ansehen, viele Apps in einem Schritt sortieren, zurücknehmen |
| `set_sort_rules` | Dauerhafte Sortierregeln (Ordner und Wörter) und Wünsche in Worten ändern |
| `sort_home` | Regeln auf alles anwenden, was ohne Ordner auf der Startseite liegt. Nennt, was übrig bleibt |
| `get_home_settings`, `customize_home` | Hintergrund, Hell oder Dunkel, Dock, Reihenfolge und Kacheln der Startseite |
| `update_apps` | Laufzeit, Ordner oder Passwort für mehrere Apps auf einmal, mit Ergebnis je App |
| `find_cleanup_candidates` | Überflüssige Apps mit Gründen vorschlagen (löscht nichts) |
| `trash_apps`, `list_trash`, `restore_apps` | Papierkorb: hineinlegen, ansehen, zurückholen |
| `list_icons`, `refresh_preview` | Zeichen für Symbole, Vorschaubild neu aufnehmen |
| `restart_app`, `stop_app`, `rebuild_app`, `rollback_app` | Lifecycle |
| `get_data`, `query_table`, `reset_data` | Persistentes `/data`-Volume & SQLite |
| `backup_data`, `list_backups`, `restore_backup` | Datensicherungen anlegen, ansehen, zurückholen. Vor Update, Rollback, Leeren und Zurückholen sichert SnapHost von selbst |
| `get_stats` | Seitenaufrufe je Tag, für eine App oder alle |
| `server_status` | Wie es dem Server geht: Platz, Speicher, kaputte Apps mit Grund, bald ablaufende |
| `delete_app` | In den Papierkorb legen, nur mit `permanent: true` endgültig löschen |
| `pull_source` | Quellcode herunterladen & entpacken (nur lokal) |
