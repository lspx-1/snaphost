# 🏛️ SnapHost Architektur & Entwickler-Handbuch

> **Zweck dieser Datei:**  
> Dieses Dokument dient als zentrale Wissensbasis ("Developer & Agent Handover") für SnapHost. Wenn ein neuer KI-Agent (Antigravity, Cursor, Claude, ChatGPT, Gemini) oder Entwickler in diesem Repository gestartet wird, liefert diese Datei sofort den kompletten Überblick über Infrastruktur, Netzwerk, Architektur, Designentscheidungen ("Warum so gebaut?") und Erweiterungsmöglichkeiten.

---

## 1. System- & Infrastruktur-Übersicht

* **Plattform:** SnapHost – Private, selbstgehostete Vorschau- & Deployment-Plattform (Alternative zu Vercel / Netlify / Railway) für Proxmox VE.
* **Basis-Domain:** `lspx.org`
* **Admin Dashboard & REST-API:** `https://run.lspx.org`
* **Bereitgestellte Apps:** `https://<slug>.lspx.org` (z. B. `https://neon-tanks.lspx.org`, `https://mein-spiel.lspx.org`)
* **Host-System:** Linux (LXC-Container / VM) auf Proxmox VE („Boxbox“), Hostname `snaphost`.
* **Projektverzeichnis auf dem Server:** `/opt/snaphost`
* **Service Manager:** `systemd` (`snaphost.service`), führt `/usr/bin/node src/server.js` direkt auf dem Host aus (lauscht intern auf `127.0.0.1:3000`).
* **Reverse Proxy vor SnapHost:** **Nginx Proxy Manager (NPM)**
  * Eingerichtet mit 15-Jahre **Cloudflare Origin Certificate** für `lspx.org` und `*.lspx.org`.
  * Leitet Anfragen für `run.lspx.org` und `*.lspx.org` an `http://127.0.0.1:3000` weiter.
  * WebSockets Support aktiviert, Force SSL & HTTP/2 aktiv.
* **DNS & CDN:** **Cloudflare** mit Orange Cloud (Proxied) für:
  * `run` (A-Record -> Statische Server-IP)
  * `*` (Wildcard A-Record -> Statische Server-IP für alle dynamischen Subdomains)

```
[ Internet / Browser / KI-Client ]
               │
               ▼
   [ Cloudflare (Proxied DNS & SSL) ]
   (run.lspx.org  /  *.lspx.org)
               │
               ▼  (HTTPS Port 443 mit Origin Cert)
 [ Nginx Proxy Manager (NPM auf Proxmox) ]
               │
               ▼  (HTTP Port 3000)
    [ SnapHost (Node.js Server) ]
     ├── Host = run.lspx.org  ──────> Admin Dashboard UI, Auth & /api/deploy
     └── Host = <slug>.lspx.org ────> SQLite App-Lookup
                                         ├── Typ 'static' ──> Statischer Dateiserver (SPA Fallback)
                                         └── Typ 'docker' ──> Reverse Proxy zu 127.0.0.1:<dynPort>
```

---

## 2. Projektstruktur & Modul-Verantwortlichkeiten

```
WEB2/
├── .env.example          # Vorlage für Umgebungsvariablen (ROOT_DOMAIN, ADMIN_SUBDOMAIN, etc.)
├── ARCHITECTURE.md       # DIESE DATEI: Vollständiges Entwickler- & KI-Handbuch
├── DEPLOY.md             # Vollständige API-Spezifikation für KI-Assistenten (wird dynamisch ausgeliefert)
├── Dockerfile            # Container-Image für SnapHost selbst (optional)
├── docker-compose.yml    # Docker Compose Setup (optional)
├── package.json          # Node.js Dependencies (Express, Dockerode, AdmZip, HttpProxy, Node:sqlite)
├── snaphost.service      # Systemd Unit-Datei für den Linux-Server
├── update.sh             # 1-Klick-Updateskript für den Server (git pull, npm install, restart)
│
├── bin/                  # CLI-Werkzeuge
│   └── snaphost.js       # Offizielles SnapHost CLI-Tool (deploy, logs, status, restart, etc.)
│
├── public/               # Frontend (Dashboard SPA)
│   ├── index.html        # Startseite im Launcher-Stil (Gerüst, den Rest zeichnen die Module)
│   ├── launcher.css      # Startseite, Ordner, Suche, Aufräumen, Papierkorb, Menüs (hell und dunkel)
│   ├── projekt.css       # Projekt, Hochladen, Einstellungen, Anmelden
│   ├── bilder/           # Schrift und Hintergründe, selbst gehostet; waende/ + waende.json: OLED-Motive (AVIF, quer, hoch, Kachel); quellen.html + OFL.txt: Bildquellen und Lizenzen, bei neuen Motiven ergänzen
│   ├── js/               # Native ES-Module ohne Build
│   │   ├── start.js      # Einstieg: Klicks, Tasten, Dateien ablegen, Anmelden
│   │   ├── zustand.js    # Geladene Daten, sofortige Änderungen, Rückgängig
│   │   ├── home.js, ordner.js, ziehen.js, auswahl.js   # Startseite, Ordner, Sortieren
│   │   ├── suche.js, aufraeumen.js, papierkorb.js
│   │   ├── projekt.js, blaetter.js, projekt-einstellungen.js, symbolwahl.js
│   │   ├── hochladen.js, zip.js, einstellungen.js, zugang.js, anmelden.js
│   │   ├── wand.js, aussehen.js   # Hintergrund und Hell/Dunkel anzeigen, Reiter „Aussehen“ mit eigenen Bildern
│   │   ├── sortieren.js  # Reiter „Sortieren“: Regeln, Wünsche, Vorschau
│   │   ├── betrieb.js    # Kurve der Aufrufe, Sicherungen im Reiter „Daten“, Reiter „Server“
│   │   ├── regeln.js     # passt ein Wort zu einem Namen? Benutzen Server und Oberfläche gemeinsam
│   │   ├── blaettern.js           # Hintergründe im Vollbild hinter der echten Startseite durchblättern
│   │   └── ebenen.js, teile.js, symbole.js, glyphs.js, api.js, werkzeug.js, qr.js
│   └── setup-guide.html  # Interaktive Schritt-für-Schritt Einrichtungsanleitung
│
├── src/                  # Backend Quellcode
│   ├── server.js         # HTTP Server, Host-Routing (resolveSubdomain), CLI-Skript-Routen
│   ├── config.js         # Zentrale Konfiguration (Ports, Pfade, Domains, TTL)
│   ├── db.js             # SQLite Datenbankanbindung (node:sqlite DatabaseSync) & Migrationen
│   ├── mcp.js            # MCP-Server: Tools für KI-Clients (stdio via `snaphost mcp`, HTTP via POST /mcp)
│   │
│   ├── mcp-tools/        # MCP-Werkzeuge je Thema: bauen, sehen, start (Startseite), betrieb. Nur Node-Builtins, laufen auch in der CLI
│   │
│   ├── routes/
│   │   ├── api.js        # REST API (/api/deploy, /api/apps, /api/apps/:id/*)
│   │   ├── wallpapers.js # Hintergründe: Liste, Wahl, eigene Bilder
│   │   ├── bauen.js      # Dateien, Vergleich, Testkopien, Umgebungsvariablen
│   │   ├── sehen.js      # Eine App jetzt ansehen (look_at_app)
│   │   ├── start.js      # Sortierregeln, Aussehen der Startseite, mehrere Apps auf einmal
│   │   ├── betrieb.js    # Besucherzahlen, Zustand, Datensicherungen
│   │   ├── hochladen.js  # Dateien empfangen, auch in Stücken; größte Datei einstellen
│   │   └── auth.js       # Admin Authentifizierung & Session Cookies
│   │
│   ├── services/
│   │   ├── deployer.js   # Orchestrator: ZIP entpacken, Slug-Wahl, Docker/Static Verzweigung
│   │   ├── dateien.js    # Dateien einer App lesen, suchen, ändern; Pfadschutz, geheime Werte verdecken
│   │   ├── kopie.js      # Testkopien (meta.copyOf) und Versionen vergleichen
│   │   ├── umgebung.js   # Umgebungsvariablen ändern, Werte nie zeigen
│   │   ├── vergleich.js  # Kurzer Textunterschied
│   │   ├── docker.js     # Dockerode Wrapper: Dockerfile-Gen, Image-Build, Port-Mapping
│   │   ├── proxy.js      # Reverse Proxy für HTTP & WebSockets zu Docker-Containern
│   │   ├── static.js     # Statischer Dateiserver mit ETag, Range-Requests & SPA Fallback
│   │   ├── library.js    # Ordner, Plätze, Dock, Symbole; organize mit Rückgängig, Ordnerwahl für neue Apps
│   │   ├── sortregeln.js # Speicher der Sortierregeln (settings), folgt umbenannten und gelöschten Ordnern
│   │   ├── sortieren.js  # Regeln ändern, Ordner für neue Apps, sort_home
│   │   ├── startseite.js # Aussehen der Startseite in einem Schritt lesen und ändern
│   │   ├── mehrere.js    # eine Einstellung für mehrere Apps
│   │   ├── trash.js      # Papierkorb: hinein, zurück, endgültig löschen
│   │   ├── cleanup.js    # Vorschläge, welche Apps überflüssig sind (löscht nie selbst)
│   │   ├── storage.js    # App-Ordner, Speicherverbrauch, gespeicherte Daten
│   │   ├── stuecke.js, uploadgrenze.js # Große Uploads zusammensetzen, erlaubte Größe
│   │   ├── view.js       # Datenbankzeile → App-Objekt für API und Oberfläche, Live-Status aller Container
│   │   ├── previews.js   # Vorschaubilder: Warteschlange, Ablage (mit chrome.js und aufnahme.js). Zweiter Versuch allein, länger, halbe Auflösung
│   │   ├── blick.js      # look_at_app: eine App jetzt ansehen, mit festen Schritten, Konsole und Anfragen
│   │   ├── wallpapers.js # Hintergründe: Wahl und Liste in settings, eigene Bilder in data/waende
│   │   ├── besuche.js    # Seitenaufrufe je App und Tag, im Speicher gesammelt, jede Minute geschrieben
│   │   ├── gesundheit.js # Sieht regelmäßig nach, ob laufende Server-Apps antworten. Greift nie ein
│   │   ├── serverstatus.js # Überblick: Platz, Speicher, Docker, kaputte Apps
│   │   ├── sicherung.js  # Datensicherungen anlegen, auflisten, Obergrenzen
│   │   ├── datentausch.js # /data austauschen: Sicherung zurückholen, leeren, Reste eines Abbruchs aufräumen
│   │   └── janitor.js    # Hintergrunddienst: Ablauf, Papierkorb leeren, Größen messen
│   │
│   ├── utils/
│   │   ├── fehlerseite.js   # Seite für Besucher, wenn ein Projekt weg, abgelaufen, angehalten, im Bau oder kaputt ist
│   │   ├── slug.js       # Subdomain-Generierung, Dateinamen-Extraktion & Kollisionsschutz
│   │   ├── image.js      # Bildart und Maße aus dem Dateiinhalt (PNG, JPEG, WebP, AVIF)
│   │   ├── plaetze.js    # Wie viele Browser gleichzeitig laufen, mit Vorrang und „allein“
│   │   ├── warten.js     # Antwort „wird noch gebaut“, bevor Cloudflare abbricht
│   │   ├── stuecke.js, entpacken.js # Senden in Stücken (CLI, MCP), große ZIPs im eigenen Thread
│   │   └── lock.js       # Langsame Arbeiten an einer App streng nacheinander
│   │
│   └── scripts/
│       ├── deploy.ps1    # PowerShell Upload-Skript für Entwickler & KI
│       └── deploy.sh     # Bash Upload-Skript für Linux/macOS
│
└── data/                 # Persistente Server-Daten (in .gitignore)
    ├── snaphost.db       # SQLite Datenbank
    ├── waende/           # Eigene Hintergründe
    └── apps/             # Bereitgestellte Anwendungen ({app_id}/content, /versions)
```

---

## 3. Architektur-Entscheidungen: Das „Warum & Wie“

### A. Warum `run.lspx.org` für das Dashboard und `*.lspx.org` für Apps?
* **Problem:** Cloudflare Wildcard-Zertifikate (`*.lspx.org`) decken genau **eine** Subdomain-Ebene ab (z. B. `mein-spiel.lspx.org`). Würde man `*.run.lspx.org` nutzen, wäre das ein zweistufiger Wildcard-Name (`app.run.lspx.org`), der im kostenlosen Cloudflare-Tarif ungültige SSL-Fehler wirft.
* **Lösung:** 
  * `run.lspx.org` = Dashboard, API und Steuerzentrale.
  * `<slug>.lspx.org` = Jede App bekommt eine saubere, kurze Adresse ersten Grades.

### B. Wie funktioniert die Subdomain-Erkennung (`src/server.js`)?
* Eingehende Anfragen werden über den `Host:` Header analysiert (`resolveSubdomain(hostHeader)`):
  * Ist der Host `run.lspx.org` oder die Root-Domain -> Admin-Dashboard und REST-API.
  * Ist der Host `<slug>.lspx.org` -> Lookup der App in SQLite via `appDb.getAppBySubdomain(slug)`.
  * Ist die App `static` -> Auslieferung via `staticService.serve` (unterstützt SPA Fallback für Vue/React Router).
  * Ist die App `docker` -> Proxy via `proxyService.proxyHttp` und WebSockets via `proxyService.proxyWs`.

### C. Wie funktioniert die Slug-Vergabe und der Kollisionsschutz?
* **Standard (aus Dateiname):** Lädt der Nutzer `mein-spiel.zip` hoch, extrahiert `extractBaseSlug('mein-spiel.zip')` den Namen `mein-spiel`.
* **Kollisionsvermeidung:** Ist `mein-spiel` bereits in der Datenbank belegt, schlägt `resolveUniqueSlug` automatisch `mein-spiel-2`, `mein-spiel-3` vor, damit niemals eine bestehende App versehentlich überschrieben wird.
* **Expliziter Wunschname (In-Place Update):** Übergibt der Nutzer oder die KI explizit einen Namen (z. B. `-F "slug=mein-spiel"`), greift sofort dieser Name. Existiert die App bereits, wird ein **In-Place Update** durchgeführt:
  * Der alte Stand wird nach `versions/v{N}` gesichert (für 1-Klick-Rollback).
  * Der neue Stand wird entpackt und neu gestartet.

### D. Wie läuft Docker-Routing und warum dynamisches Host-Port-Binding?
* **Problem:** SnapHost läuft als `systemd`-Dienst direkt auf dem Host-Betriebssystem (`/usr/bin/node src/server.js`), **nicht** in einem Docker-Container. Das Host-Linux kann interne Docker-Containernamen wie `snaphost-app-app_xxx` per DNS nicht auflösen -> das führte früher zu `ENOTFOUND` und `502 Bad Gateway`.
* **Lösung in `src/services/docker.js` & `proxy.js`:**
  1. Beim Erstellen des Containers wird `PortBindings: { [`${port}/tcp`]: [{ HostIp: '127.0.0.1', HostPort: '' }] }` übergeben. Docker weist dem Container einen freien Zufallsport auf `127.0.0.1` zu (z. B. `49153`).
  2. Nach `container.start()` liest SnapHost diesen Port per `container.inspect()` aus.
  3. SnapHost speichert `internal_host = '127.0.0.1'` und `internal_port = 49153` in der Datenbank.
  4. `proxy.js` leitet Anfragen direkt an `http://127.0.0.1:49153` weiter.
  5. **Auto-Recovery:** Sollte eine App noch mit dem alten Containernamen in der DB stehen, liest `proxy.js` den Live-Endpunkt zur Laufzeit per `dockerService.getContainerEndpoint` dynamisch aus Docker aus.

### E. Normalisierung von App-Typen (`node` -> `docker`)
* In `deploy.json` schreiben viele KIs `"type": "node"`.
* In `src/services/deployer.js` werden `"node"`, `"nodejs"` und `"container"` automatisch zu `"docker"` normalisiert, wodurch zuverlässig der Docker-Build und Containerstart angestoßen wird.

### F. Ordner, Sortieren und Rückgängig
* Tabelle `folders` und die Spalten `folder_id`, `position`, `dock`, `icon` in `apps`. Kleinere `position` steht weiter vorne, Zwischenwerte sind erlaubt.
* Jede Änderung läuft in `library.js` durch eine Transaktion: Stand vorher lesen, ändern, Unterschied als Eintrag in `layout_snapshots` speichern (die letzten 50).
* **Sortierregeln**: Eine neue App ohne angegebenen Ordner folgt zuerst den Regeln, dann verwandten Apps. `apps.hand_placed` merkt sich, was jemand absichtlich hingelegt hat (vom Nutzer gezogen oder aus einem Ordner geholt). Regeln fassen diese Apps, Ordner und Dock nie an. Löscht der Nutzer einen Ordner, ruht dessen Regel.
* Rückgängig dreht nur zurück, was die Änderung gemacht hat und was seitdem niemand noch einmal geändert hat. Neue Apps, spätere Umzüge und neue Namen überleben. Rückgängig vom Rückgängig stellt die Änderung wieder her.
* Neue Apps: angegebener Ordner, sonst der Ordner mit den meisten Apps mit gleichem Namensanfang (`halfkey-stellar` zu `halfkey`), sonst vorne auf der Startseite. Allgemeine Anfänge wie `test-` und Zufallsnamen zählen nicht. Updates ändern den Ordner nie.

### G. Löschen, Papierkorb und Ablauf
* Löschen setzt nur `deleted_at` und gibt die Adresse frei (`subdomain` wird `~<id>`, der alte Name steht in `original_subdomain`). Der Container wird gestoppt, Dateien, Versionen und Daten bleiben.
* Wiederherstellen startet den Container wieder oder baut ihn neu, falls es ihn nicht mehr gibt. Ist die Adresse vergeben, wird es `name-2`.
* Nach `TRASH_DAYS` (Standard 14) löscht der Janitor endgültig.
* Abgelaufene Apps gehen sofort offline, ihre Dateien bleiben ebenfalls `TRASH_DAYS` lang. So lange holt eine neue Laufzeit oder ein Neustart sie zurück.
* Builds, Updates, Rollback, Papierkorb und Ablauf derselben App laufen über `withAppLock` nacheinander. Ein fertiger Build kann so nie in eine gelöschte App hineinlaufen.
* Ein Update wird erst neben der laufenden Version entpackt und dann getauscht. Eine kaputte ZIP ändert nichts.
* Dateien und Datenbank wechseln bei Update und Rollback zusammen (`swapContent` in `deployer.js`), noch vor dem Bauen. Endet SnapHost mitten im Bauen, stimmt die Versionsnummer trotzdem, und die App steht nach dem Start auf „Bitte neu bauen“.
* Jede Version merkt sich ihre Art (`deployments.type`). Ein Rollback stellt sie mit zurück, sonst läge der Quellcode einer Server-App offen im Netz.
* Steht ein Name online und im Papierkorb, verlangt endgültiges Löschen die App-ID.

### H. Bauen über den MCP
* `edit_files` und `from_app` gehen durch `updateExistingApp` mit `fill(ordner, app)` statt eines Uploads: gleiche Sperre, gleicher Tausch, gleiches Rollback. Aus `deploy.json` zählt dabei nur, was sich gegenüber der laufenden Version geändert hat. Die Art der App bleibt.
* **Art erkennen** (`detectType`, `typeOfUpdate` in `deployer.js`): Dockerfile, `package.json` oder `server.js` heißt Server. Eine `app.js` neben einer `index.html` zählt nur dann als Server, wenn sie nach Node aussieht. Beim Update bleibt eine von Hand gewählte Art, außer es kommt neu ein Dockerfile oder eine `server.js` dazu.
* Unveränderte Dateien teilen sich die Versionen per Hardlink. Deshalb nie in eine vorhandene Datei unter `content/` hineinschreiben, immer löschen und neu anlegen.
* Ein von SnapHost erzeugtes Dockerfile wird dabei neu erzeugt, ein eigenes bleibt.
* Dauert ein Bau länger als 75 Sekunden, antwortet die Schnittstelle „wird noch gebaut“ (Cloudflare bricht nach 100 Sekunden ab, `src/utils/warten.js`, `BUILD_WAIT_MS`). `deploy`, `rebuild`, `rollback`, `restart` und die Arbeit an Daten (Sicherung anlegen, zurückholen, leeren) tun das nur mit `early=1`, das der MCP mitschickt. Alle anderen warten wie bisher auf das Ende.
* `deploy` nennt unter `nextStep`, was danach kommt: ansehen, und eine lose neue App einsortieren.
* Unbekannte Angaben lehnt der MCP bei ändernden Werkzeugen ab (`checkedArgs`), sonst würde ein vertipptes `dry_run` wirklich ändern. `dryRun` und `dry_run` gelten gleich. Neue Parameter immer mit Unterstrich.
* `snaphost mcp` holt Werkzeuge und Anleitung beim Start von `/mcp` (`createRemote` in `mcp.js`).

### I. Passwörter und Agenten
* Antworten an API-Schlüssel enthalten statt des Seitenpassworts nur `(gesetzt)`. Das Klartextpasswort sieht nur die angemeldete Oberfläche. Kommt `(gesetzt)` bei einem Update zurück, bleibt das Passwort, wie es ist.

---

### J. Besucherzahlen, Zustand, Datensicherungen
* **Besucherzahlen** (`visits_daily`): nur Zahl je App und Tag, nichts über den Besucher. Gezählt wird, was der Browser als Seite lädt (`sec-fetch-dest`), keine Dateien, Bots, Vorschau oder Prüfungen. Nach 370 Tagen gelöscht. `STATS_FLUSH_MS`, `STATS_TIMEZONE`.
* **Zustand** steht nur im Speicher, `problem` am App-Objekt. Erst nach mehreren Fehlschlägen gilt eine App als kaputt (abgestürzt 2, stumm 3). Jede Antwort unter 500 zählt als gesund. `HEALTH_INTERVAL_MS` (2 Min.), `HEALTH_RETRY_MS`, `HEALTH_TIMEOUT_MS`.
* **Sicherungen** liegen in `apps/<id>/sicherungen/<sich_…>/{data,info.json}`, gehen also mit in den Papierkorb und beim endgültigen Löschen mit weg. SQLite wird über SQLite kopiert (auch mitten im Betrieb, mit WAL), der Rest als Datei mit Eigentümer und Rechten.
* Von selbst vor Update, Rollback, Leeren und Zurückholen. Behalten werden 5 automatische und 10 eigene je App. Für Platz fallen nur ältere automatische weg, nie die neueste einer App, nie eigene. Geht die Sicherung vor einem Update nicht, läuft es trotzdem und `hint` sagt es. Leeren bricht dann ab.
* Grenzen: `BACKUP_AUTO_MAX_MB` (500), `BACKUP_MAX_MB` (2048), `BACKUP_TOTAL_MB` (10240), `BACKUP_KEEP_FREE_MB` (2048). Eine automatische darf höchstens `BACKUP_AUTO_MAX_MS` (40 Sek.) dauern, damit ein Update nicht hängt.
* Datenbanken bis 200 MB oder mit WAL werden am Stück kopiert, größere in Schritten. Ohne WAL kann die App in diesem Moment (Bruchteile einer Sekunde bis etwa 2 Sekunden) nicht schreiben. Der Rat für Apps steht in `DEPLOY.md`: WAL und `busy_timeout` einschalten.
* **Zurückholen**: erst fertig danebenlegen, Container anhalten, Ordner per Umbenennen tauschen, starten, `RESTORE_WATCH_MS` (6 Sek.) zusehen. Stürzt die App ab, kommt der alte Stand zurück. `.neu-*` und `.tausch-*` sind Zwischenstände, `raeumeAuf()` bringt sie beim Start in Ordnung. Nie von Hand löschen: in `.tausch-*` kann der einzige Stand liegen. `.angehalten` heißt, die App steht nur für den Tausch. Endet SnapHost mittendrin, startet `starteWieder()` sie beim nächsten Start. Ein Selbst-Update wartet bis zu 60 Sekunden auf laufende Tausche.
* Eine ältere Fassung von SnapHost startet mit dieser Datenbank und lässt die Ordner `sicherungen/` einfach liegen.

## 4. Häufige Arbeitsbefehle für Entwicklung & Wartung

### Lokal arbeiten (Windows):
```powershell
# Abhängigkeiten installieren
npm install

# Tests ausführen (eigener Server auf Port 4351, nachgebautes Docker, ohne Chrome)
npm test

# Änderungen committen & pushen
git add .
git commit -m "Dein Commit"
git push origin main
```

### Auf dem Proxmox-Server (`root@snaphost`):
Updates laufen automatisch: Push/Merge auf `main` → `.github/workflows/deploy.yml` → `POST /api/system/update` (GitHub-OIDC, kein Secret) → `src/services/updater.js` macht `git pull --ff-only`, ggf. `npm install` und beendet den Prozess; systemd startet ihn neu. Laufende Version: `GET /api/system/version`. Manuell geht es weiterhin so:
```bash
# 1-Klick Update ausführen:
cd /opt/snaphost && ./update.sh

# Oder manuell:
cd /opt/snaphost
git pull
systemctl restart snaphost

# Status & Live-Logs prüfen:
systemctl status snaphost
journalctl -u snaphost -f
```

#### Zurück auf eine Fassung ohne Papierkorb (vor dem Launcher, `f89a980`)
Der alte Janitor kennt den Papierkorb nicht. Er löscht Apps darin samt Dateien und Daten, sobald ihre Laufzeit endet. Deshalb zuerst den Dienst anhalten und den Apps im Papierkorb die Laufzeit nehmen. Nicht über einen Push zurückgehen, denn dann startet die alte Fassung ohne diesen Schritt.
```bash
cd /opt/snaphost
systemctl stop snaphost
cp data/snaphost.db data/snaphost-vor-rueckweg.db
node -e 'const { DatabaseSync } = require("node:sqlite"); const r = new DatabaseSync("data/snaphost.db").prepare("UPDATE apps SET expires_at = NULL WHERE deleted_at IS NOT NULL").run(); console.log(r.changes + " Apps im Papierkorb gesichert")'
git reset --hard f89a980
systemctl start snaphost
```
Die alte Oberfläche zeigt Apps aus dem Papierkorb als `~app_…`. Dort nicht löschen. Der nächste Push auf `main` bringt den Server wieder nach vorn.

---

## 5. 💡 Konkrete Verbesserungsideen für zukünftige Versionen

Hier sind die wertvollsten nächsten Ausbaustufen, um SnapHost auf das Niveau von Vercel / Railway zu heben:

### 1. 💤 Auto-Sleep & Scale-to-Zero (Ressourcensparend)
* **Idee:** Wenn eine Docker-App 15 Minuten lang keinen Aufruf erhalten hat (`last_hit_at`), stoppt SnapHost den Container (`docker.stop()`).
* **Wake-Up:** Sobald ein neuer HTTP-Request an `proxy.js` eingeht, startet SnapHost den Container innerhalb von ca. 500ms neu (`docker.start()`) und liefert die Anfrage aus.
* **Vorteil:** Auf deinem Proxmox-Server können hunderte Node.js-Apps existieren, ohne dass sie RAM verbrauchen, wenn niemand sie nutzt!

### 2. 🪝 GitHub Webhook Auto-Deploy (Git-to-Deploy)
* **Idee:** Neuer Endpunkt `POST /api/webhooks/github/:slug`.
* **Funktion:** In GitHub stellt man einen Webhook bei `push` ein. SnapHost clont oder pullt das Repository, baut es (`npm run build`) und deployt die neue Version automatisch.

### 3. 📊 Live-Ressourcenanzeige im Dashboard (CPU & RAM)
* **Idee:** Im Dashboard-Modal oder auf den App-Karten eine kleine Anzeige für RAM-Verbrauch (z. B. `42 MB / 512 MB`) und CPU-Auslastung.
* **Umsetzung:** Dockerode bietet `container.stats({ stream: false })`. Ein kleiner API-Endpunkt `/api/apps/:id/stats` liefert die Daten ans Frontend.

### 4. ⚙️ Web-Editor für Umgebungsvariablen (`.env`)
* **Idee:** Im App-Detailmenü des Dashboards können Entwickler Key-Value-Paare für Container-Umgebungsvariablen bearbeiten und per Klick auf „Speichern & Neustarten“ sofort anwenden, ohne die ZIP neu hochzuladen.

### 5. 📦 Eigene Domain-Verknüpfung (Custom Domains)
* **Idee:** Nutzer können einer App eine eigene Domain zuweisen (z. B. `meine-coole-seite.de`).
* **Umsetzung:** Ein CNAME auf `run.lspx.org` leiten; SnapHost matched die Domain in der SQLite-Datenbank und NPM leitet den Host weiter.

### 6. 🗄️ Integrierte One-Click Datenbanken (SQLite / Redis Sidecar)
* **Idee:** In `deploy.json` kann `"services": ["redis"]` angegeben werden. SnapHost startet einen kleinen Redis-Container und übergibt die Verbindungsvariable `REDIS_URL` an den App-Container.

### 7. 💻 Offizielles SnapHost CLI-Tool (`npx snaphost`)
* **Idee:** Ein winziges npm-Paket `snaphost-cli`.
* **Funktion:** Im Projektordner tippt man einfach `npx snaphost deploy`, das Tool packt den Ordner, liest den Token aus `~/.snaphost` und lädt es hoch.
