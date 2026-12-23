// Einstellungen: Aussehen, Konto, API-Schlüssel, KI einrichten (MCP), Anleitungen.
import { oeffne } from './ebenen.js';
import { q, qa, esc, zeichen, ruf, insLicht, kopiere, melde, frage, mit, wahl, ruhig } from './werkzeug.js';
import { schluesselBlatt, info } from './zugang.js';
import { aussehen } from './aussehen.js';

const TABS = [['aussehen', 'Aussehen', 'bild'], ['konto', 'Konto', 'schloss'], ['mcp', 'KI verbinden', 'ki'], ['schluessel', 'API-Schlüssel', 'schluessel'], ['anleitung', 'Anleitungen', 'buch']];
const ALIAS = { hintergrund: 'aussehen', passwort: 'konto', api: 'schluessel', keys: 'schluessel', ki: 'mcp', cli: 'anleitung', rest: 'anleitung' };

// Bleibt über Tab-Wechsel erhalten, nur im Speicher: der frisch erzeugte Schlüssel ist nirgends sonst lesbar.
const mcp = { client: 'claude', weg: 'local', os: /Windows/i.test(navigator.userAgent) ? 'win' : 'unix', token: null };
let doku = 'cli';
const PLATZHALTER = 'sh_live_DEIN_TOKEN';

// JSON mit 2er-Einrückung, aber kurze Listen (args) in einer Zeile
const json = o => JSON.stringify(o, null, 2).replace(/\[\n\s+([^[\]{}]*?)\n\s*\]/g, (_, i) => `[${i.split(/,\n\s+/).join(', ')}]`);

export function mcpBefehl(z, server, repo) {
  const token = z.token || PLATZHALTER;
  if (z.weg === 'local') {
    const cmd = [...(z.os === 'win' ? ['cmd', '/c'] : []), 'npx', '-y', `github:${repo}`, 'mcp'];
    if (z.client === 'claude') return `claude mcp add snaphost -s user -e SNAPHOST_SERVER=${server} -e SNAPHOST_TOKEN=${token} -- ${cmd.join(' ')}`;
    return json({ mcpServers: { snaphost: { command: cmd[0], args: cmd.slice(1), env: { SNAPHOST_SERVER: server, SNAPHOST_TOKEN: token } } } });
  }
  if (z.client === 'claude') return `claude mcp add snaphost -s user --transport http ${server}/mcp --header "Authorization: Bearer ${token}"`;
  return json({ mcpServers: { snaphost: { url: `${server}/mcp`, headers: { Authorization: `Bearer ${token}` } } } });
}

export function zeigEinstellungen(tab = 'aussehen', quelle) {
  tab = ALIAS[tab] || tab;
  if (!TABS.some(t => t[0] === tab)) tab = 'aussehen';
  oeffne({
    art: 'einstellungen', quelle, b: 1000, h: 660, label: 'Einstellungen',
    html: `<div class="es"><nav class="es-l"><h2>Einstellungen</h2><div class="reiter" role="tablist" aria-label="Bereiche" aria-orientation="vertical">${TABS.map(([k, n, z]) => `<button role="tab" id="es-${k}" data-es="${k}" aria-controls="es-r">${zeichen(z)}<span>${n}</span></button>`).join('')}</div>
      <button class="kn klein es-ab" data-abmelden>${zeichen('raus')} Abmelden</button></nav>
      <div class="es-r" id="es-r" role="tabpanel"></div><button class="zu" data-zu aria-label="Schließen">${zeichen('zu')}</button></div>`,
    nach: (i, l) => {
      const r = q('.es-r', i);
      const zeig = (k, bewegt) => {
        tab = k;
        qa('[data-es]', i).forEach(b => { const an = b.dataset.es === k; b.setAttribute('aria-selected', an); b.tabIndex = an ? 0 : -1; if (an) insLicht(b); });
        r.setAttribute('aria-labelledby', 'es-' + k); r.scrollTop = 0;
        const b = document.createElement('div'); b.className = 'es-b'; r.replaceChildren(b);
        // Beim Aussuchen des Hintergrunds bleibt er rund um das Fenster (am Handy darüber) unverhüllt zu sehen
        l.el.classList.toggle('zeigt-wand', k === 'aussehen'); l.alsBlatt(k === 'aussehen'); l.nimm = l.nimmText = l.zeichne = undefined;
        BLATT[k](b, l);
        if (bewegt && !ruhig()) b.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
      };
      i.addEventListener('click', e => {
        const t = e.target.closest('[data-es]'); if (t) return zeig(t.dataset.es, true);
        const ab = e.target.closest('[data-abmelden]');
        if (ab) mit(ab, '', async () => { await ruf('/auth/logout', 'POST'); abgemeldet(); });
      });
      i.addEventListener('keydown', e => {
        const t = e.target.closest('[data-es]'); if (!t || !/^Arrow|^Home|^End/.test(e.key)) return;
        e.preventDefault(); e.stopPropagation();
        const l = qa('[data-es]', i), n = l.indexOf(t), z = e.key === 'Home' ? 0 : e.key === 'End' ? l.length - 1 : (n + (/Down|Right/.test(e.key) ? 1 : -1) + l.length) % l.length;
        zeig(l[z].dataset.es, true); l[z].focus();
      });
      zeig(tab);
    },
  });
}

// Die zwischengespeicherte Startseite darf nach dem Abmelden nicht mehr auftauchen.
function abgemeldet() { try { sessionStorage.clear(); } catch { /* egal */ } location.reload(); }

const BLATT = {
  aussehen,

  konto(b) {
    b.innerHTML = `<h3>Passwort ändern</h3><form class="fo" novalidate>
      <input type="text" name="username" autocomplete="username" value="admin" hidden>
      <div class="fg"><label for="k-alt">Aktuelles Passwort</label><input class="feldein" type="password" id="k-alt" autocomplete="current-password"></div>
      <div class="fg"><label for="k-neu">Neues Passwort</label><input class="feldein" type="password" id="k-neu" autocomplete="new-password" aria-describedby="k-h"><div class="pruef" id="k-h">Mindestens 8 Zeichen</div></div>
      <div class="fg"><label for="k-neu2">Neues Passwort wiederholen</label><input class="feldein" type="password" id="k-neu2" autocomplete="new-password"></div>
      <div class="pruef nein" role="alert" id="k-f" hidden></div>
      <button class="kn fest">Passwort speichern</button><p class="hin">Alle anderen Geräte werden dabei abgemeldet. API-Schlüssel gelten weiter.</p></form>
      <h3>Server</h3><dl class="p-dat es-dat" id="k-i"></dl>`;
    const f = q('form', b), fehler = (t, feld) => { const x = q('#k-f', b); x.hidden = !t; x.textContent = t || ''; if (feld) q(feld, b).focus(); };
    f.addEventListener('submit', e => {
      e.preventDefault(); fehler('');
      const alt = q('#k-alt', b).value, neu = q('#k-neu', b).value, neu2 = q('#k-neu2', b).value;
      if (!alt) return fehler('Gib dein aktuelles Passwort ein.', '#k-alt');
      if (neu.trim().length < 8) return fehler('Das neue Passwort braucht mindestens 8 Zeichen.', '#k-neu');
      if (neu !== neu2) return fehler('Die beiden neuen Passwörter sind verschieden.', '#k-neu2');
      mit(q('button', f), 'Wird gespeichert', async () => {
        try { await ruf('/auth/change-password', 'POST', { currentPassword: alt, newPassword: neu.trim() }); } catch (x) { return fehler(x.message); }
        f.reset(); melde('Passwort geändert');
      });
    });
    info().then(i => {
      const l = q('#k-i', b); if (!l) return;
      l.innerHTML = [['Adressen', '*.' + i.rootDomain], ['Server-Apps', i.dockerAvailable ? 'Bereit' : 'Docker fehlt'], ['Version', String(i.version || 'unbekannt').slice(0, 7)]].map(([x, y]) => `<div><dt>${x}</dt><dd>${esc(y)}</dd></div>`).join('');
    }).catch(() => {});
  },

  schluessel(b) { schluesselBlatt(b); },

  mcp(b) {
    b.innerHTML = `<h3>KI verbinden</h3><p class="hin oben0">Deine KI kann dann Projekte hochladen, sortieren, aufräumen und Logs lesen. Direkt aus dem Chat.</p>
      <div class="zwei"><div class="fg"><span class="lb">Programm</span>${wahl('m-client', [['claude', 'Claude Code'], ['json', 'Cursor, Claude Desktop']], mcp.client, 'Programm')}</div>
      <div class="fg"><span class="lb">Verbindung</span>${wahl('m-weg', [['local', 'Lokal'], ['remote', 'Über das Internet']], mcp.weg, 'Verbindung')}</div></div>
      <div class="fg" id="m-os"><span class="lb">Computer</span>${wahl('m-os', [['win', 'Windows'], ['unix', 'Mac, Linux']], mcp.os, 'Computer')}</div>
      <p class="hin" id="m-hin"></p>
      <ol class="schritte"><li><div class="s-k"><b>Schlüssel erzeugen</b><button class="kn klein" data-erzeug>${mcp.token ? 'Neuen erzeugen' : 'Schlüssel erzeugen'}</button></div><p class="hin" id="m-tok"></p></li>
      <li><div class="s-k"><b id="m-wo"></b><button class="kn klein fest" data-kopier>${zeichen('kopie')} Kopieren</button></div><pre class="code" tabindex="0" id="m-code"></pre><p class="hin" id="m-extra"></p></li>
      <li><div class="s-k"><b>Ausprobieren</b></div><p class="hin" id="m-pr"></p><ul class="bsp"><li>„Sortier meine Projekte bitte in Ordner.“</li><li>„Was kann weg? Lösch das unnötige Zeug.“</li><li>„Lade diesen Ordner als mein-spiel hoch, dauerhaft.“</li><li>„Warum lädt mein-spiel nicht? Schau in die Logs.“</li><li>„Mach das letzte Update von mein-spiel rückgängig.“</li></ul></li></ol>`;
    let repo = 'lspx-1/snaphost';
    const mal = () => {
      const c = mcp.client === 'claude', lokal = mcp.weg === 'local';
      q('#m-os', b).hidden = !lokal;
      q('#m-hin', b).textContent = lokal ? `Kann Ordner von deinem Computer direkt hochladen. Braucht Node.js 22 oder neuer. Der erste Start dauert etwa 20 Sekunden.`
        : `Nichts zu installieren. Dateien schickt die KI als Text mit, für große Projekte ist Lokal besser.${c ? '' : ' Claude Desktop kann das so nicht, nimm dort Lokal.'}`;
      q('#m-tok', b).textContent = mcp.token ? 'Der Schlüssel steht jetzt unten im Text. Er wird nur dieses Mal angezeigt.' : 'Unten steht noch ein Platzhalter. Der neue Schlüssel wird direkt eingesetzt.';
      q('#m-wo', b).textContent = c ? 'Im Terminal ausführen' : 'In die Konfiguration einfügen';
      q('#m-code', b).textContent = mcpBefehl(mcp, location.origin, repo);
      q('#m-extra', b).innerHTML = c ? 'Schon eingerichtet? Erst entfernen: <button class="kopf-code" data-weg><code>claude mcp remove snaphost -s user</code>' + zeichen('kopie') + '</button>'
        : 'Cursor: <code>~/.cursor/mcp.json</code><br>Claude Desktop: Einstellungen, Entwickler, Konfiguration bearbeiten.<br>Gibt es dort schon <code>"mcpServers"</code>, füge nur den Teil <code>"snaphost"</code> ein.';
      q('#m-pr', b).innerHTML = c ? 'Starte Claude Code neu oder gib <code>/mcp</code> ein. Dort steht snaphost als „connected“. Dann frag zum Beispiel:' : 'Starte das Programm neu. In der Werkzeugliste steht dann snaphost. Frag zum Beispiel:';
    };
    mal(); info().then(i => { if (i.repo) { repo = i.repo; if (b.isConnected) mal(); } }).catch(() => {});
    b.addEventListener('change', e => { const k = { 'm-client': 'client', 'm-weg': 'weg', 'm-os': 'os' }[e.target.name]; if (k) { mcp[k] = e.target.value; mal(); } });
    b.addEventListener('click', async e => {
      const t = e.target, er = t.closest('[data-erzeug]'), ko = t.closest('[data-kopier]');
      if (er) mit(er, '', async () => {
        const name = `MCP ${mcp.client === 'claude' ? 'Claude Code' : 'Cursor, Claude Desktop'} (${new Date().toLocaleDateString('de-DE')})`;
        const j = await ruf('/api/keys', 'POST', { name });
        mcp.token = j.key.rawToken; er.textContent = 'Neuen erzeugen'; mal(); melde('Schlüssel erzeugt und eingesetzt');
      });
      if (ko) {
        if (!mcp.token && !await frage({ titel: 'Ohne Schlüssel kopieren?', text: 'Im Text steht noch ein Platzhalter. Damit klappt die Verbindung nicht.', knopf: 'Trotzdem kopieren' })) return;
        kopiere(q('#m-code', b).textContent, mcp.client === 'claude' ? 'Befehl kopiert' : 'Konfiguration kopiert');
      }
      if (t.closest('[data-weg]')) kopiere('claude mcp remove snaphost -s user', 'Befehl kopiert');
    });
  },

  anleitung(b) {
    b.innerHTML = `<h3>Anleitungen für KI</h3><p class="hin oben0">Kopier den Text in den Chat deiner KI. Danach weiß sie, wie sie Projekte hochlädt.</p>
      <div class="a-k">${wahl('a-art', [['cli', 'Terminal (CLI)'], ['rest', 'REST-API']], doku, 'Art der Anleitung')}<button class="kn klein fest" data-kopier>${zeichen('kopie')} Kopieren</button><button class="kn klein" data-laden>${zeichen('laden')} Laden</button></div>
      <p class="hin" id="a-h"></p><pre class="code doku" tabindex="0" id="a-t" aria-label="Anleitung">Wird geladen</pre>
      <h3>Skripte</h3><div class="skripte"><a class="kn klein" href="/deploy.ps1" download="deploy.ps1">${zeichen('laden')} deploy.ps1</a><a class="kn klein" href="/deploy.sh" download="deploy.sh">${zeichen('laden')} deploy.sh</a><a class="kn klein" href="/setup-guide.html" target="_blank" rel="noopener">Server einrichten ${zeichen('auf')}</a></div>`;
    const datei = () => doku === 'cli' ? 'DEPLOY-CLI.md' : 'DEPLOY.md';
    const mal = async () => {
      const d = datei();
      q('#a-h', b).innerHTML = doku === 'cli' ? 'Empfohlen. Der Schlüssel bleibt auf deinem Computer in <code>~/.snaphost/config.json</code>.' : 'Für alles, was HTTP kann. Der Schlüssel steht im Kopf jeder Anfrage.';
      let t;
      try { const r = await fetch('/' + d); if (!r.ok) throw 0; t = await r.text(); } catch { t = 'Die Anleitung lässt sich gerade nicht laden.'; }
      if (d === datei() && b.isConnected) q('#a-t', b).textContent = t.replace(/DEIN_API_KEY/g, mcp.token || 'DEIN_API_KEY');
    };
    mal();
    b.addEventListener('change', e => { if (e.target.name === 'a-art') { doku = e.target.value; mal(); } });
    b.addEventListener('click', e => {
      const text = q('#a-t', b).textContent;
      if (e.target.closest('[data-kopier]')) kopiere(text, 'Anleitung kopiert');
      if (e.target.closest('[data-laden]')) {
        const u = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' })), a = document.createElement('a');
        a.href = u; a.download = datei(); a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
      }
    });
  },
};
