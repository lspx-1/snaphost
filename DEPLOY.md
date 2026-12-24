# SnapHost – Technische Deployment- & API-Dokumentation

SnapHost ist eine private Self-Hosted Cloud- & Hosting-Plattform. Diese Dokumentation beschreibt die Bereitstellung, Wartung und Verwaltung von Web-Projekten und Containern über die SnapHost CLI sowie die REST-API.

- **Server Basis-URL:** `https://DEINE_SNAPHOST_DOMAIN`
- **Sites laufen unter:** `https://<slug>.DEINE_SNAPHOST_DOMAIN`
- **Authentifizierung:** HTTP-Header `Authorization: Bearer DEIN_API_KEY` (oder Umgebungsvariablen `SNAPHOST_TOKEN` / `DEPLOY_TOKEN`).
- **Identifikatoren:** Alle Endpunkte akzeptieren als Bezeichner entweder die **Subdomain / Slug** (z. B. `mein-spiel`) oder die interne **ID** (z. B. `app_a1b2c3`). Beide Pfad-Präfixe `/api/apps/...` und `/api/sites/...` werden voll unterstützt.

---

## Ablauf in 5 Schritten

1. **Projekt bauen:** (falls nötig, z. B. `npm run build`, `vite build`) und den fertigen Ausgabeordner bestimmen (bei statischen Seiten meist `dist/`, `build/` oder `out/`; bei Node.js-Servern das Projektverzeichnis).
2. **Typ festlegen:** `static` (HTML/CSS/JS), `docker` / `node` (Node.js/WebSockets/Express) oder `auto` (SnapHost erkennt es automatisch).
3. **`deploy.json` anlegen:** (optional, aber empfohlen – siehe Referenz unten).
4. **ZIP erstellen:** Der Inhalt des Ordners muss im ZIP-Root liegen. `node_modules` und `.git` **niemals** einpacken. Bei einzelnen HTML-Seiten kann direkt die `.html`-Datei ohne Archiv hochgeladen werden.
5. **Hochladen:** Per CLI (`npx snaphost deploy`) oder direkt per REST-API `POST /api/deploy`. Nach erfolgreichem Deployment ist das Projekt unter der zurückgegebenen `url` live erreichbar.

---

## 1. Bereitstellen per SnapHost CLI (Empfohlen) oder API

### Mit der SnapHost CLI (`snaphost` oder `npx snaphost`):
Die CLI liest Anmeldedaten und Server-URL automatisch aus `~/.snaphost/config.json` (`snaphost login`) oder Umgebungsvariablen (`SNAPHOST_TOKEN`, `SNAPHOST_SERVER`).

```bash
# Projekt bereitstellen:
npx snaphost deploy                                      # Aktueller Ordner (oder auto-detect dist/)
npx snaphost deploy ./dist --slug mein-spiel             # Build-Ordner mit festem Namen
npx snaphost deploy . --slug mein-spiel --ttl permanent   # Dauerhafter Link
npx snaphost deploy . --password geheim                  # Mit Passwortschutz
npx snaphost deploy . --folder Spiele --title "Mein Spiel" # Ordner und Anzeigename

# Debugging & Wartung:
npx snaphost logs mein-spiel --tail 150                  # Live-Logs lesen (essentiell bei Fehlern!)
npx snaphost status mein-spiel                           # Status, Version & Container-ID prüfen
npx snaphost pull mein-spiel                             # Quellcode herunterladen & entpacken
npx snaphost pull mein-spiel ./dev-ordner                # In speziellen Ordner entpacken
npx snaphost data mein-spiel                             # Persistente Datenbank & SQLite-Tabellen prüfen
npx snaphost data pull mein-spiel                        # Datenbank & Daten lokal herunterladen
npx snaphost data reset mein-spiel                       # Speicher leeren (Reset)
npx snaphost restart mein-spiel                          # Container neu starten
npx snaphost rebuild mein-spiel                          # Aus vorhandenen Dateien neu bauen
npx snaphost rollback mein-spiel                         # Rollback zur vorherigen Version
npx snaphost stop mein-spiel                             # App anhalten (offline nehmen)
npx snaphost delete mein-spiel                           # In den Papierkorb legen (--permanent: endgültig)
npx snaphost trash                                       # Papierkorb anzeigen
npx snaphost restore mein-spiel                          # Aus dem Papierkorb zurückholen
npx snaphost list                                        # Alle Apps tabellarisch anzeigen
```

### Mit PowerShell / Shell Skript:
```powershell
# Windows PowerShell
Invoke-WebRequest https://DEINE_SNAPHOST_DOMAIN/deploy.ps1 -OutFile deploy.ps1
.\deploy.ps1 .\dist                                # Zufallslink, 24h Laufzeit
.\deploy.ps1 . -Slug mein-spiel -Ttl permanent     # Fester Name, dauerhaft
.\deploy.ps1 . -Slug mein-spiel -Password geheim   # Mit Passwortschutz
```

```bash
# Linux / macOS
curl -sO https://DEINE_SNAPHOST_DOMAIN/deploy.sh && chmod +x deploy.sh
./deploy.sh ./dist
./deploy.sh . --slug mein-spiel --ttl permanent --password geheim
```

### Direkt per REST-API (`POST /api/deploy`):

**A. ZIP-Archiv hochladen:**
```bash
curl -sS -X POST "https://DEINE_SNAPHOST_DOMAIN/api/deploy" \
  -H "Authorization: Bearer DEIN_API_KEY" \
  -F "file=@bundle.zip" \
  -F "slug=mein-spiel" \
  -F "ttl=7d"
```

**B. Einzelne HTML-Datei (Sofort-Vorschau):**
```bash
curl -sS -X POST "https://DEINE_SNAPHOST_DOMAIN/api/deploy" \
  -H "Authorization: Bearer DEIN_API_KEY" \
  -F "file=@index.html" \
  -F "slug=mein-spiel"
```

**Dateien über 95 MB:** Cloudflare lehnt Anfragen über 100 MB ab. CLI, MCP-Server und Oberfläche schicken große Dateien deshalb von selbst in Stücken. Per REST geht es so:
1. `POST /api/uploads` mit `{"name": "bundle.zip", "size": 734003200}`. Antwort: `id` und `chunkBytes`.
2. Je Stück `PUT /api/uploads/{id}?offset=0` mit den rohen Bytes (`Content-Type: application/octet-stream`), höchstens `chunkBytes` groß. Der nächste `offset` ist das `received` der Antwort. Nach einem Abbruch nennt `GET /api/uploads/{id}` den Stand.
3. `POST /api/deploy` mit dem Feld `upload={id}` statt `file`.

**C. Direkter HTML-Quelltext als Text:**
```bash
curl -sS -X POST "https://DEINE_SNAPHOST_DOMAIN/api/deploy" \
  -H "Authorization: Bearer DEIN_API_KEY" \
  -F "html=<h1>Sofort-Bereitstellung</h1>" \
  -F "slug=mein-spiel"
```

**Antwortformat (JSON):**
```json
{
  "ok": true,
  "success": true,
  "url": "https://mein-spiel.DEINE_SNAPHOST_DOMAIN",
  "version": 1,
  "app": {
    "id": "app_123456",
    "subdomain": "mein-spiel",
    "type": "static",
    "status": "running",
    "expires_at": "2026-09-13T..."
  }
}
```

---

## 2. Regeln je Projekttyp

### `static` – HTML/CSS/JS Webseiten & SPAs
- `index.html` muss im Stammverzeichnis der ZIP-Datei liegen.
- Nur **relative Pfade** verwenden (z. B. `./app.js`, nicht `/app.js` mit absolutem Server-Pfad), da die Seite direkt unter der Subdomain ausgeliefert wird.
- **Single-Page-Apps (SPA):** Bei Client-seitigem Routing (React Router, Vue Router) `"spa": true` in `deploy.json` setzen (oder per API übergeben). Dadurch leitet SnapHost alle 404-Pfade auf `index.html` weiter.
- Wird automatisch gewählt, wenn weder `package.json` noch `Dockerfile` noch ein Node-Server (z. B. `server.js`) vorhanden sind. Eine `app.js` für den Browser neben der `index.html` stört nicht.

### `node` / `docker` – Node.js Server, WebSockets & Multiplayer
- `package.json` mit `"scripts": { "start": "node server.js" }` (oder `"start"` in `deploy.json`).
- Der Server **muss** auf `process.env.PORT` (Standard: 3000) lauschen und an `0.0.0.0` binden:
  ```javascript
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0');
  ```
- **WebSockets:** Über **denselben** HTTP-Server/Port betreiben (z. B. `new WebSocketServer({ server })`).
  Im Browser-Client:
  ```javascript
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${location.host}`);
  ```
- Läuft isoliert in einem schnellen `node:22-alpine` Docker-Container.
- Abhängigkeiten werden automatisch via `npm install` installiert.
- **SQLite:** Datei nach `process.env.DATABASE_PATH` legen und `PRAGMA journal_mode = WAL` und `PRAGMA busy_timeout = 5000` setzen. Dann kann die App auch schreiben, während SnapHost ihre Daten sichert.
- Für Projekte mit Build-Schritt (TypeScript, Vite) `"build": "npm run build"` in `deploy.json` definieren.

---

## 3. `deploy.json` Spezifikation (im ZIP-Root, alle Felder optional)

```json
{
  "name": "Mein Multiplayer-Spiel",
  "type": "node",
  "start": "node server.js",
  "build": "npm run build",
  "port": 3000,
  "slug": "mein-spiel",
  "ttl": "7d",
  "spa": false,
  "password": null,
  "env": { "MAX_PLAYERS": "8", "NODE_ENV": "production" }
}
```

| Feld | Typ | Beschreibung |
| :--- | :--- | :--- |
| `name` | String | Anzeigename im Dashboard |
| `type` | String | `static` / `docker` / `node` – `auto` erkennt es selbst |
| `start` | String | Startbefehl für Node.js (Standard: `npm start` oder `node server.js`) |
| `build` | String | Optionaler Build-Befehl vor dem Start (z. B. `npm run build`) |
| `port` | Number | Interner Port der Anwendung (Standard: `3000`) |
| `slug` | String | Wunsch-Subdomain (`mein-spiel.DEINE_SNAPHOST_DOMAIN`). Leer = automatisch aus Dateiname abgeleitet (z. B. `mein-spiel.zip` -> `mein-spiel`) |
| `ttl` | String | Gültigkeitsdauer: `1h`, `6h`, `24h`, `7d`, `30d`, `permanent` |
| `spa` | Boolean | `true` aktiviert SPA Fallback (alle 404-Routen zu `index.html`) |
| `password` | String | Passwortschutz via HTTP Basic Auth (`null` oder leer = öffentlich) |
| `env` | Object | Umgebungsvariablen für den Container |

Formularfelder beim Upload (`-F "ttl=3d"`, `-F "password=secret"`) überschreiben die Werte aus `deploy.json`.

---

## 4. Wichtige Verhaltensregeln

- **Automatischer Slug aus Dateiname:** Wird kein `slug` angegeben, leitet SnapHost die Subdomain automatisch aus dem Dateinamen ab (z. B. `mein-spiel.zip` -> `mein-spiel`). Ist die Subdomain bereits belegt, wird automatisch ein Zähler angehängt (`mein-spiel-2`, `mein-spiel-3`), um versehentliches Überschreiben zu verhindern.
- **Expliziter Slug = In-Place Update:** Wird ein `slug` explizit übergeben und existiert die App bereits, wird sie sofort aktualisiert. SnapHost legt dabei automatisch eine Sicherung der vorherigen Version (`v1`, `v2` …) an, sodass jederzeit ein verlustfreies Rollback möglich ist.
- **Ordner:** Neue Apps landen automatisch im Ordner verwandter Apps (gleicher Namensanfang vor `-`), sonst vorne auf der Startseite. Mit `folder=Name` beim Upload wählst du ihn selbst, fehlende Ordner werden angelegt. Updates ändern den Ordner nie.
- **Löschen ist umkehrbar:** Gelöschte Apps liegen 14 Tage im Papierkorb und kommen samt Dateien und Daten zurück. Ihre Adresse ist sofort wieder frei.
- **Ablauf:** Nach der Laufzeit geht eine App offline. Ihre Dateien bleiben noch 14 Tage, eine neue `ttl` holt sie so lange zurück.
- **Persistente Datenbank & Speicher (/data):** Docker- und Node.js-Apps haben vollen Zugriff auf ein persistentes Volume unter `/data` bzw. `./data` (Umgebungsvariable `DATA_DIR=/app/data`, `DATABASE_PATH=/app/data/app.db`). Alle darin gespeicherten Daten (wie SQLite `app.db` oder JSON-Dateien) überstehen neue Versionen, Rebuilds und Rollbacks vollständig. Keine Passwörter oder externe Datenbanken nötig!
- **Fehlerbehandlung:** Antwortet die API mit `ok: false`, enthält `error` die genaue Fehlerursache inklusive Auszug aus dem Build-Log.
- **Slug-Syntax:** Nur Kleinbuchstaben (`a-z`), Ziffern (`0-9`) und Bindestriche (`-`), min. 3 Zeichen.

---

## 5. Vollständige API-Referenz

Alle Endpunkte erfordern den Header `Authorization: Bearer DEIN_API_KEY`.  
Als `{id}` kann sowohl die Subdomain (Slug) als auch die interne ID übergeben werden.

| Methode | Pfad | Beschreibung |
| :--- | :--- | :--- |
| `POST` | `/api/deploy` | Neues Projekt bereitstellen oder bestehendes in-place aktualisieren |
| `POST` | `/api/apps/{id}/deploy` | Neue Version gezielt für eine bestehende App hochladen |
| `POST` `GET` `PUT` `DELETE` | `/api/uploads` und `/api/uploads/{id}` | Große Dateien in Stücken hochladen (siehe oben) |
| `PATCH` | `/api/server/limits` | Größte Datei beim Hochladen ändern, 10 bis 2000 MB: `{"uploadMb": 1024}` |
| `GET` | `/api/apps` | Liste aller aktiven Anwendungen und deren Live-Status |
| `GET` | `/api/home` | Alles für die Startseite in einer Antwort: Apps, Ordner, Papierkorb-Zahl, Info (mit ETag) |
| `GET` | `/api/apps/{id}` | Detailinformationen, Metadaten und Status einer App |
| `PATCH` | `/api/apps/{id}` | Einstellungen anpassen (Slug, Titel, TTL, Passwort, Port, Commands, Env, `folder`, `dock`, `icon`, `note`, `source`) |
| `GET` | `/api/apps/{id}/files` | Dateien der veröffentlichten Version auflisten (`?folder=js&version=3`) |
| `GET` | `/api/apps/{id}/files/content` | Textdatei lesen (`?path=index.html&from=1&to=200`), geheime Werte verdeckt |
| `GET` | `/api/apps/{id}/files/search` | Text in allen Dateien suchen (`?text=punkte`) |
| `POST` | `/api/apps/{id}/files/edit` | Mehrere Dateien ändern, alles oder nichts, eine neue Version: `{"edits": [{"path": "a.js", "old_text": "1", "new_text": "2"}], "expected_version": 3, "dry_run": true}` |
| `GET` | `/api/apps/{id}/versions/diff` | Versionen vergleichen (`?from=1&to=2`, mit `with=andere-app` zwei Apps) |
| `POST` | `/api/apps/{id}/copy` | Testkopie anlegen (`{}`), oder den Stand in eine vorhandene App bringen (`{"slug": "ziel"}`) |
| `GET` `PATCH` | `/api/apps/{id}/env` | Namen der Umgebungsvariablen / ändern mit Neustart (`{"set": {"A": "1"}, "remove": ["B"]}`) |
| `GET` | `/api/apps/{id}/logs` | Vollständige Logs (Build-Logs + Container stdout/stderr). Parameter `?tail=150` |
| `POST` | `/api/apps/{id}/restart` | Container neu starten / statische Seite reaktivieren |
| `POST` | `/api/apps/{id}/rebuild` | Docker-Container aus vorhandenen Dateien komplett neu bauen |
| `POST` | `/api/apps/{id}/rollback` | Sofortiges Rollback zur vorherigen Version (optional: `{"version": 1}`) |
| `POST` | `/api/apps/{id}/stop` | Anwendung offline nehmen (gibt HTTP 503 aus, behält alle Daten) |
| `GET` | `/api/apps/{id}/download` | Quellcode-Bundle der aktuellen Version als ZIP herunterladen |
| `GET` | `/api/apps/{id}/data` | Persistente Speicher-Übersicht, Dateien & SQLite-Tabellen abrufen |
| `GET` | `/api/apps/{id}/data/table` | Datensätze einer SQLite-Tabelle lesen (`?table=name&limit=50`) |
| `GET` | `/api/apps/{id}/data/download` | Alle persistenten Daten (/data) als ZIP herunterladen |
| `DELETE` | `/api/apps/{id}/data` | Persistente Datenbank & Dateien leeren (Reset). Der Stand davor bleibt als Sicherung, außer mit `?without_backup=1` |
| `GET` `POST` | `/api/apps/{id}/backups` | Datensicherungen ansehen / jetzt eine anlegen (`{"note": "Vor dem Umbau"}`) |
| `POST` | `/api/apps/{id}/backups/{sicherung}/restore` | Sicherung zurückholen. Die App startet neu, der jetzige Stand wird vorher gesichert |
| `DELETE` | `/api/apps/{id}/backups/{sicherung}` | Eine Sicherung löschen |
| `GET` | `/api/stats` und `/api/apps/{id}/stats` | Seitenaufrufe je Tag (`?days=30`) |
| `GET` | `/api/apps/{id}/health` | Läuft die Server-App wirklich? `problem` mit Grund oder `null` |
| `GET` | `/api/server/status` | Platz, Arbeitsspeicher, Docker, kaputte Apps, größte Speicherfresser, bald ablaufende |
| `GET` | `/api/apps/{id}/deployments` | Versions-Historie mit Dateigrößen und Timestamps abrufen |
| `DELETE` | `/api/apps/{id}` | In den Papierkorb legen. Mit `?permanent=1` endgültig löschen, inklusive Dateien und Daten |
| `GET` `POST` | `/api/trash` | Papierkorb ansehen / mehrere Apps hineinlegen (`{"apps": ["a", "b"]}`) |
| `POST` | `/api/trash/{id}/restore` | App zurückholen. Ist die Adresse vergeben, wird es `name-2` |
| `DELETE` | `/api/trash/{id}` und `/api/trash` | Eine App bzw. alles im Papierkorb endgültig löschen |
| `GET` `POST` | `/api/folders` | Ordner auflisten / anlegen (`{"name": "Spiele"}`) |
| `PATCH` `DELETE` | `/api/folders/{id}` | Ordner umbenennen oder verschieben / auflösen (Apps wandern auf die Startseite) |
| `POST` | `/api/organize` | Viele Apps auf einmal sortieren, alles oder nichts (siehe unten) |
| `POST` | `/api/organize/undo` | Letzte Änderung zurücknehmen, mit `{"id": "lay_…"}` genau diese |
| `GET` | `/api/organize/history` | Die letzten 50 Änderungen |
| `GET` `PATCH` | `/api/sort-rules` | Dauerhafte Sortierregeln und Wünsche: `{"rules": [{"folder": "Spiele", "words": ["jam"]}], "wishes": "Tests nicht ins Dock"}` |
| `POST` | `/api/sort-home` | Regeln auf lose Apps der Startseite anwenden (`{"dry_run": true}` zeigt es nur) |
| `GET` `PATCH` | `/api/home-settings` | Aussehen der Startseite: `mode`, `background`, `tiles`, `dock`, `home`, `folders` |
| `PATCH` | `/api/apps` | Eine Einstellung für mehrere Apps: `{"apps": ["a", "b"], "ttl": "30d"}` |
| `GET` | `/api/cleanup` | Vorschläge für überflüssige Apps mit Gründen und Sicherheit. Löscht nichts |
| `GET` | `/api/icons` | Namen der Zeichen für App-Symbole |
| `GET` `POST` | `/api/apps/{id}/preview/{small,large,phone}` und `/api/apps/{id}/preview` | Vorschaubild abrufen / neu aufnehmen |
| `POST` | `/api/apps/{id}/look` | App jetzt ansehen: `{"path": "/", "device": "beide", "steps": [{"tap": "Start"}]}`. Antwort: Bilder (WebP, base64), Status, Konsolenfehler, misslungene Anfragen |

Bauen kann Minuten dauern. Mit `early=1` (Formularfeld bei `/api/deploy`, sonst `?early=1` bei `rebuild`, `rollback`, `restart`, Sicherungen und `DELETE …/data`) kommt nach 75 Sekunden die Antwort `"building": true`, der Bau läuft weiter und der Ausgang steht im `status` der App. Schlägt ein Bau fehl, nennt `hint` neben `error` die angelegte App und den nächsten Schritt.

*(Hinweis: Alle Routen sind synonym auch unter `/api/sites/...` erreichbar).*

---

## 6. Häufige Befehle & Beispiele

### Live-Logs zum Debuggen lesen:
```bash
curl -sS -X GET "https://DEINE_SNAPHOST_DOMAIN/api/apps/mein-spiel/logs?tail=150" \
  -H "Authorization: Bearer DEIN_API_KEY"
```

### Container neu starten:
```bash
curl -sS -X POST "https://DEINE_SNAPHOST_DOMAIN/api/apps/mein-spiel/restart" \
  -H "Authorization: Bearer DEIN_API_KEY"
```

### Container neu bauen (Rebuild):
```bash
curl -sS -X POST "https://DEINE_SNAPHOST_DOMAIN/api/apps/mein-spiel/rebuild" \
  -H "Authorization: Bearer DEIN_API_KEY"
```

### Rollback auf vorherige Version:
```bash
curl -sS -X POST "https://DEINE_SNAPHOST_DOMAIN/api/apps/mein-spiel/rollback" \
  -H "Authorization: Bearer DEIN_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"version": 1}'
```

### Kennwortschutz setzen oder entfernen:
```bash
# Passwort setzen:
curl -sS -X PATCH "https://DEINE_SNAPHOST_DOMAIN/api/apps/mein-spiel" \
  -H "Authorization: Bearer DEIN_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"password": "geheimes-passwort"}'

# Passwort entfernen (wieder öffentlich):
curl -sS -X PATCH "https://DEINE_SNAPHOST_DOMAIN/api/apps/mein-spiel" \
  -H "Authorization: Bearer DEIN_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"password": ""}'
```

### Offline nehmen & Online stellen:
```bash
# Offline schalten (gibt 503 aus):
curl -sS -X POST "https://DEINE_SNAPHOST_DOMAIN/api/apps/mein-spiel/stop" \
  -H "Authorization: Bearer DEIN_API_KEY"

# Wieder online stellen:
curl -sS -X POST "https://DEINE_SNAPHOST_DOMAIN/api/apps/mein-spiel/restart" \
  -H "Authorization: Bearer DEIN_API_KEY"
```

### Quellcode eines Projekts als ZIP herunterladen:
```bash
curl -sS -O -J -H "Authorization: Bearer DEIN_API_KEY" "https://DEINE_SNAPHOST_DOMAIN/api/apps/mein-spiel/download"
```

### Sortieren:
```bash
curl -sS -X POST "https://DEINE_SNAPHOST_DOMAIN/api/organize" \
  -H "Authorization: Bearer DEIN_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"reason": "Nach Themen", "moves": [{"app": "mein-spiel", "folder": "Spiele"}, {"app": "mathe-quiz", "folder": "Schule", "title": "Mathe-Quiz"}]}'
```
Weitere Felder je App: `position` (kleiner = weiter vorne), `dock` (höchstens 6 Apps), `icon`. Dazu `folders` (`[{"name": "Alt", "rename": "Neu"}]`), `removeEmptyFolders` und `dryRun`. Die Antwort enthält `changes` (lesbar) und `undoId`.

### Löschen (in den Papierkorb) und zurückholen:
```bash
curl -sS -X DELETE "https://DEINE_SNAPHOST_DOMAIN/api/apps/mein-spiel" \
  -H "Authorization: Bearer DEIN_API_KEY"

curl -sS -X POST "https://DEINE_SNAPHOST_DOMAIN/api/trash/mein-spiel/restore" \
  -H "Authorization: Bearer DEIN_API_KEY"
```
