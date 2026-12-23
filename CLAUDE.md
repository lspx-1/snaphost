# SnapHost Assistant Guidelines

For comprehensive system architecture, network topology, design decisions, and file breakdowns, see **[ARCHITECTURE.md](./ARCHITECTURE.md)**.

## Quick Reference
- **Domain:** `lspx.org`
- **Dashboard & API Server:** `https://run.lspx.org`
- **Apps Wildcard:** `https://<slug>.lspx.org`
- **Server Location:** `/opt/snaphost` on Proxmox LXC (`root@snaphost`)
- **Service:** `systemd` unit `snaphost.service` running Node.js on port 3000
- **Reverse Proxy:** Nginx Proxy Manager (NPM) with 15-year Cloudflare Origin Certificate
- **Updates:** Automatic. Every push/merge to `main` runs `.github/workflows/deploy.yml`, which calls `POST /api/system/update` with a GitHub OIDC token (no shared secret; repo + branch checked in `src/services/updater.js`). The server pulls, installs deps if `package.json` changed, and exits so systemd restarts it. Never leave uncommitted changes in `/opt/snaphost` – they block `git pull --ff-only`.

## Key Rules for AI & Developers
1. **Subdomains:** Dashboard is `run.lspx.org`. Never send API requests to `lspx.org` directly; always use `https://run.lspx.org/api/...`.
2. **App Types:** The backend normalizes `node`, `nodejs`, and `container` to `docker`.
3. **Docker Networking:** SnapHost runs on host Node.js. Docker containers are bound to ephemeral ports on `127.0.0.1` (`HostIp: '127.0.0.1', HostPort: ''`). Never route directly to container names from the host proxy without dynamic port inspection.
4. **Subdomain Derivation:** If no slug is specified, SnapHost auto-derives from uploaded filename (e.g. `mein-spiel.zip` -> `mein-spiel`). If taken, appends `-2`, `-3`. Custom slug input triggers in-place updates.
5. **Database:** SQLite via Node.js native `node:sqlite` (`DatabaseSync`), located at `data/snaphost.db`.
6. **CLI & AI Prompts:** Official CLI tool is `bin/snaphost.js` (`npx snaphost`). The WebUI KI-Prompt modal (`#modal-ai-guide`) features a segmented switcher defaulting to CLI / Command (`DEPLOY-CLI.md`) with zero-token-leak security, while offering traditional REST-API (`DEPLOY.md`) as an alternative.
7. **Library:** Folders, places, dock, names and icons of apps are only changed through `src/services/library.js` (all or nothing, writes an undo record). Never update these columns directly.
8. **Deleting:** `DELETE /api/apps/:id` moves an app to the trash (`src/services/trash.js`), only `?permanent=1` deletes for good. Apps in the trash keep their row (`deleted_at`, subdomain `~<id>`, former name in `original_subdomain`). `appDb.getAppById` also returns them, every other lookup does not.
9. **Slow work on an app** (build, update, rollback, restore, purge, expiry) runs inside `withAppLock` (`src/utils/lock.js`, not reentrant) and reads the app again once it has the lock.
10. **Tests:** `npm test` starts real servers on port 4351 with temporary data and a fake Docker engine. No Docker, no Chrome needed.
11. **MCP:** `src/mcp.js` holds the basic tools and both transports, more tools per topic live in `src/mcp-tools/*.js`: stdio via `snaphost mcp` (CLI, can deploy local `path`) and stateless Streamable HTTP at `POST /mcp` (behind `requireAuth`, tools call the REST API over loopback with the caller's credentials). New API features should get a matching MCP tool there. The server instructions must stay below 2000 characters (Claude Code cuts them off). Never rename or remove a published tool or parameter; new parameters use snake_case; set `readOnlyHint`/`destructiveHint`. The local MCP loads the tool list from the server at start. Setup: dashboard modal `#modal-mcp` (generates `claude mcp add …` / JSON with `npx -y github:<repo> mcp`, repo comes from `/api/info`) and `DEPLOY-CLI.md` §7.
12. **Screenshots:** Pages are slowed down and stopped for the photo by `BREMSE` in `src/services/aufnahme.js` (software graphics, little CPU). When a change could make failed screenshots work, raise `FASSUNG` there: failed ones are retried once after the next start. The reason of a failure is in `apps.preview_error`.
13. **App files:** Versions share unchanged files by hardlink. Never write into an existing file below `content/`, delete it and create it anew.
