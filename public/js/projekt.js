// Das Projektfenster: Übersicht mit Vorschau, Versionen, Logs, Daten, Einstellungen.
// zeigProjekt(app, quelle)   app = App-Objekt oder id/Adresse, quelle = () => Element, aus dem das Fenster wächst
import { oeffne, schliesse, ebenen } from './ebenen.js';
import { app as finde, lade, wegwerfen, woText } from './zustand.js';
import { statusText, artText, menue, menueOffen, abgelaufen, online, kaputt } from './teile.js';
import { ladeAufrufe, aufrufeZeile, bemerkt } from './betrieb.js';
import { symbol, huelle, marke, vorschau, hatBild, symbolFarbe } from './symbole.js';
import { q, esc, zeichen, ruf, kurz, host, her, datum, groesse, melde, mit, wahl, ruhig, insLicht } from './werkzeug.js';
import { versionenBlatt, logsBlatt, datenBlatt } from './blaetter.js';
import { einstellungenBlatt } from './projekt-einstellungen.js';
import { zeigHochladen } from './hochladen.js';
import { qrSvg } from './qr.js';

const TABS = [['vorschau', 'Übersicht', 'bild'], ['versionen', 'Versionen', 'stapel'], ['logs', 'Logs', 'text'], ['daten', 'Daten', 'daten'], ['einstellungen', 'Einstellungen', 'regler']];
const GERAET = { computer: [1440, 900], tablet: [820, 1180], handy: [390, 844] };

// „C:\\Users\\ich\\projekte\\spiel“ → „C:\\…\\projekte\\spiel“
const kurzerPfad = p => { const t = p.split(/[\\/]+/), z = p.includes('\\') ? '\\' : '/'; return p.length > 40 && t.length > 4 ? [t[0], '…', ...t.slice(-2)].join(z) : p; };

// Symbol auf der Startseite, im offenen Ordner oder die Kachel des Ordners, in dem die App liegt
export const ursprungVon = id => () => {
  const w = ebenen.findLast(l => l.art === 'ordner'), r = w ? w.el : document, s = `[data-app="${CSS.escape(id)}"] .huelle`;
  const e = [...r.querySelectorAll(s)].find(x => x.offsetParent && !x.closest('.projekt,.upload,.suche'));
  if (e || w) return e || null;
  const a = finde(id); if (!a) return null;
  return q(`[data-ordner="${CSS.escape(abgelaufen(a) ? 'abgelaufen' : a.folderId || '-')}"] .platte`);
};

export function zeigProjekt(app, quelle, start = 'vorschau') {
  let a = typeof app === 'string' ? finde(app) : app;
  if (!a) { melde('Dieses Projekt gibt es nicht mehr.'); return null; }
  const id = a.id;
  let tab = TABS.some(t => t[0] === start) ? start : 'vorschau', geraet = 'computer', live = false, aufnahme = false, inhalt = null, notizSichern = null, aufrufe = null, blattStand = '', zuletzt = { ...a };

  return oeffne({
    art: 'projekt', b: 1160, h: 684, label: kurz(a), quelle: quelle || ursprungVon(id), decke: quelle ? null : () => symbol(a), adresse: '#/app/' + a.subdomain,
    html: `<div class="p"><div class="p-r"></div><div class="p-l" role="tabpanel" id="p-blatt"></div></div>`,
    vorZu: () => { notizSichern?.(); inhalt?.ende?.(); inhalt = null; aufnahme = false; },
    nach: (i, l) => {
      l.app = id;
      const R = q('.p-r', i), L = q('.p-l', i);

      const rechts = () => {
        const f = document.activeElement?.closest?.('.p-r') && (document.activeElement.dataset.tab ? `[data-tab="${document.activeElement.dataset.tab}"]` : document.activeElement.dataset.tu ? `[data-tu="${document.activeElement.dataset.tu}"]` : '');
        const haupt = online(a) ? `<a class="kn fest" href="${esc(a.url)}" target="_blank" rel="noopener">Öffnen ${zeichen('auf')}</a>`
          : abgelaufen(a) ? '' : a.status === 'building' ? '<button class="kn fest" disabled>Wird gebaut</button>'
          : `<button class="kn fest" data-tu="${kaputt(a) ? 'neustart' : 'start'}">${a.status === 'error' ? 'Neu bauen' : kaputt(a) ? 'Neu starten' : 'Wieder starten'}</button>`;
        R.innerHTML = `<div class="oben">${huelle(a, marke(a))}<button class="zu" data-zu aria-label="Schließen">${zeichen('zu')}</button></div><h2>${esc(kurz(a))}</h2>
          <button class="adr" data-kopie="${esc(a.url)}" data-tip="Link kopieren" aria-label="Link kopieren, ${esc(host(a))}"><span>${esc(host(a))}</span>${zeichen('kopie')}</button>
          <div class="stapel">${haupt}<button class="kn ${haupt ? '' : 'gelb'}" data-tu="neuversion">${zeichen('hoch')} Neue Version</button>
          <div class="p-zwei"><button class="kn klein" data-tu="qr">${zeichen('qr')} QR-Code</button><button class="kn klein" data-tu="mehr" aria-haspopup="menu">${zeichen('mehr')} Mehr</button></div></div>
          <div class="reiter" role="tablist" aria-label="Bereiche" aria-orientation="vertical">${TABS.map(([k, n, z]) => `<button role="tab" id="p-${k}" data-tab="${k}" aria-controls="p-blatt" aria-selected="${tab === k}" tabindex="${tab === k ? 0 : -1}">${zeichen(z)}<span>${n}</span><small>${k === 'versionen' ? a.version || 1 : ''}</small></button>`).join('')}</div>`;
        L.setAttribute('aria-labelledby', 'p-' + tab); insLicht(q('[aria-selected=true]', R));
        if (f) q(f, R)?.focus({ preventScroll: true });
      };

      /* Übersicht */
      const rahmen = () => {
        const zu = a.status !== 'running';
        if (live) return `<div class="p-bild lebt ${geraet}"><div class="geraet"><iframe title="${esc(kurz(a))}, live" src="${esc(a.url)}" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads" allow="autoplay; fullscreen; gamepad" referrerpolicy="no-referrer"></iframe></div></div>`;
        if (a.status === 'error') return `<div class="p-bild leer fehl" style="--ton:${symbolFarbe(a)}"><div class="p-fehler"><b>Die App startet nicht</b><pre>${esc(a.status_message || 'Beim Bauen oder Starten ist etwas schiefgegangen.')}</pre><button class="kn klein" data-tu="logs">Logs ansehen</button></div></div>`;
        if (kaputt(a)) return `<div class="p-bild leer fehl" style="--ton:${symbolFarbe(a)}"><div class="p-fehler"><b>${a.problem.kind === 'crashed' ? 'Die App ist abgestürzt' : 'Die App antwortet nicht'}</b><p>${esc(a.problem.reason)} ${esc(bemerkt(a.problem.since))}</p><div class="p-fk"><button class="kn klein" data-tu="neustart">${zeichen('neu')} Neu starten</button><button class="kn klein" data-tu="logs">Logs ansehen</button></div></div></div>`;
        const p = a.preview || {}, h = geraet === 'handy' && p.phone;
        const bild = h ? `<div class="geraet"><img src="${esc(p.phone)}" alt=""></div>` : vorschau(a, { gross: true });
        const text = zu ? statusText(a) : hatBild(a) ? '' : aufnahme || p.pending || p.state === 'offen' ? 'Vorschau wird aufgenommen' : p.state === 'leer' ? 'Hier ist kaum etwas zu sehen' : 'Keine Vorschau';
        const k = `p-bild ${h ? 'handy' : ''} ${zu ? 'aus' : ''} ${hatBild(a) ? '' : 'leer'}`, s = `style="--ton:${symbolFarbe(a)}"`, in_ = bild + (text ? `<span class="p-hin">${esc(text)}</span>` : '');
        return zu ? `<div class="${k}" ${s}>${in_}</div>` : `<a class="${k}" ${s} href="${esc(a.url)}" target="_blank" rel="noopener" aria-label="${esc(kurz(a))} öffnen">${in_}</a>`;
      };
      const messe = () => { // Die echte Seite in voller Breite zeichnen und auf den Rahmen verkleinern
        const f = q('iframe', L), g = q('.geraet', L); if (!f) return;
        const [w] = GERAET[geraet], m = g.clientWidth / w; Object.assign(f.style, { width: w + 'px', height: g.clientHeight / m + 'px', transform: `scale(${m})` });
      };
      const uebersicht = () => {
        const alt = q('#p-notiz', L), entwurf = alt && alt === document.activeElement ? { text: alt.value, stelle: [alt.selectionStart, alt.selectionEnd] } : null; // Neues vom Server soll beim Tippen nicht stören
        const an = online(a) && (live || !kaputt(a)), g = !live && kaputt(a) ? [] : live ? [['computer', 'Computer'], ['tablet', 'Tablet'], ['handy', 'Handy']] : a.preview?.phone && a.status !== 'error' ? [['computer', 'Computer'], ['handy', 'Handy']] : [];
        if (!g.some(x => x[0] === geraet)) geraet = 'computer';
        const daten = [['Status', statusText(a)], ['Zuletzt besucht', her(a.last_hit_at)], ['Angelegt', datum(a.created_at, 1)], ['Art', artText(a) + (a.sizeBytes ? ', ' + groesse(a.sizeBytes) : '')], ['Ordner', woText(a)], ['Passwort', a.password ? 'Ja' : 'Nein']];
        const vorlage = a.meta?.copyOf?.subdomain; if (vorlage) daten[2] = ['Testkopie von', vorlage]; // wichtiger als das Datum, so bleiben es zwei Reihen
        L.innerHTML = `${rahmen()}${g.length || an ? `<div class="p-leiste">${g.length ? wahl('p-g', g, geraet, 'Ansicht') : '<span></span>'}${an ? `<div>${live ? `<button class="kn klein" data-tu="neuladen">${zeichen('neu')} Neu laden</button><button class="kn klein" data-tu="live">Beenden</button>` : `<button class="kn klein" data-tu="aufnehmen" ${aufnahme ? 'disabled' : ''}>${zeichen('neu')} Neu aufnehmen</button><button class="kn klein" data-tu="live">${zeichen('start')} Live</button>`}</div>` : ''}</div>` : ''}
          ${live ? '<p class="p-live">Bleibt der Rahmen leer? Manche Seiten erlauben das nicht. Nimm dann „Öffnen“.</p>' : abgelaufen(a) ? `<p class="p-live">${a.filesUntil ? `Die Dateien bleiben noch bis ${esc(datum(a.filesUntil))} gespeichert. Wähl in den Einstellungen eine neue Laufzeit, dann ist das Projekt wieder online.` : 'Die Dateien sind gelöscht. Lade das Projekt neu hoch, dann ist es unter der gleichen Adresse wieder da.'}</p>` : ''}
          ${!live && an && !aufnahme && !a.preview?.pending && a.preview?.error ? `<p class="p-live">Die letzte Aufnahme hat nicht geklappt${hatBild(a) ? ', das Bild ist älter' : ''}. ${esc(a.preview.error)}</p>` : ''}
          <dl class="p-dat">${daten.map(([x, y]) => `<div><dt>${x}</dt><dd>${esc(y)}</dd></div>`).join('')}</dl>
          <div class="p-auf" id="p-auf">${aufrufeZeile(aufrufe)}</div>
          <div class="p-not"><label for="p-notiz">Notiz</label><textarea class="feldein" id="p-notiz" rows="1" maxlength="4000" placeholder="Was ist das, was ist noch offen?">${esc(a.note || '')}</textarea>
          ${a.source ? `<button class="kopf-code" data-kopie="${esc(a.source)}" data-tip="Ordner kopieren" aria-label="Ordner auf dem PC kopieren, ${esc(a.source)}"><code>${esc(kurzerPfad(a.source))}</code>${zeichen('kopie')}</button>` : ''}</div>`;
        const t = q('#p-notiz', L); if (entwurf) { t.value = entwurf.text; t.focus({ preventScroll: true }); t.setSelectionRange(...entwurf.stelle); }
        messe(); notizHoehe();
      };
      const notizHoehe = () => { const t = q('#p-notiz', L); if (t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 3 + 'px'; } };
      notizSichern = async () => {
        const t = q('#p-notiz', L), n = t?.value.trim(); if (!t || n === (a.note || '')) return;
        const war = a.note; a.note = n || null;
        try { await ruf(`/api/apps/${id}`, 'PATCH', { note: n }); melde(n ? 'Notiz gespeichert' : 'Notiz gelöscht'); } catch (e) { a.note = war; melde('Notiz nicht gespeichert: ' + e.message); } finally { await neu(); }
      };
      const uebStand = () => JSON.stringify([a.status, a.status_message, a.preview, a.url, a.title, a.icon, a.last_hit_at, a.created_at, a.expires_at, a.folderId, a.dock, a.password, a.sizeBytes, a.note, a.source, a.problem, aufnahme, live]);

      const blatt = () => {
        inhalt?.ende?.(); inhalt = null; blattStand = uebStand();
        if (tab === 'vorschau') return uebersicht();
        const b = document.createElement('div'); b.className = 'blatt'; L.replaceChildren(b);
        const o = { a, hole: () => a, neu, tu };
        inhalt = ({ versionen: versionenBlatt, logs: logsBlatt, daten: datenBlatt, einstellungen: einstellungenBlatt })[tab](b, o) || null;
      };
      const geh = (k, bewegt = true) => {
        tab = k; live = false; rechts(); blatt(); L.scrollTop = 0;
        if (bewegt && !ruhig()) L.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
      };
      const neu = async () => { await lade().catch(() => {}); };

      // Neue Daten vom Server: rechts immer, links nur wenn sich etwas Sichtbares geändert hat. Formulare bleiben unangetastet.
      l.zeichne = () => {
        const n = finde(id);
        if (!n) { if (ebenen.at(-1) === l) schliesse(); return; }
        const alt = zuletzt; a = n; zuletzt = { ...a }; rechts(); // zustand.js benutzt dieselben Objekte weiter, darum eine Kopie zum Vergleichen
        if (alt.subdomain !== a.subdomain) { l.adresse = '#/app/' + a.subdomain; if (ebenen.at(-1) === l) history.replaceState(history.state, '', l.adresse); }
        if (tab === 'vorschau' && blattStand !== uebStand() && !(live && a.url === alt.url && a.status === alt.status)) {
          if (!online(a)) live = false;
          const f = document.activeElement?.closest?.('.p-l') && document.activeElement.dataset.tu; blatt(); if (f) q(`[data-tu="${f}"]`, L)?.focus({ preventScroll: true });
        } else if (tab === 'versionen' && (alt.version !== a.version || alt.status !== a.status)) blatt();
        else inhalt?.zeichne?.();
      };

      /* Aktionen */
      const tun = (k, text, pfad, danach) => mit(k, text, async () => { try { await ruf(`/api/apps/${id}/${pfad}`, 'POST'); if (danach) melde(danach); } finally { await neu(); } });
      const TU = {
        neuversion: k => zeigHochladen({ app: a, quelle: () => k }),
        start: k => a.status === 'error' ? TU.bauen(k) : tun(k, 'Wird gestartet', 'restart', `${kurz(a)} ist wieder online`),
        halt: () => tun(null, '', 'stop').then(() => { if (a.status === 'stopped') melde(`${kurz(a)} ist angehalten`, 'Rückgängig', () => tun(null, '', 'restart', `${kurz(a)} ist wieder online`)); }),
        neustart: k => { if (!k) melde('Wird neu gestartet'); return tun(k, 'Startet neu', 'restart', `${kurz(a)} läuft wieder`); },
        bauen: async k => { if (!k) melde('Wird neu gebaut'); await tun(k, 'Wird gebaut', 'rebuild', `${kurz(a)} ist neu gebaut`); if (a.status === 'error' && l.el.isConnected) geh('logs'); },
        quelle: () => { const x = document.createElement('a'); x.href = `/api/apps/${id}/download`; x.download = `${a.subdomain}-v${a.version || 1}.zip`; x.click(); },
        weg: () => { const w = a; schliesse(); wegwerfen([w]); },
        logs: () => geh('logs'),
        einstellungen: () => geh('einstellungen'),
        qr: k => zeigQr(a, k),
        live: () => { live = !live; blatt(); q('[data-tu=live]', L)?.focus({ preventScroll: true }); },
        neuladen: () => { const f = q('iframe', L); if (f) f.src = a.url; },
        aufnehmen: async () => {
          const alt = a.preview?.small || '';
          aufnahme = true; blatt();
          try {
            await ruf(`/api/apps/${id}/preview`, 'POST');
            for (let n = 0; n < 40 && aufnahme; n++) {
              await new Promise(r => setTimeout(r, 1500)); await neu();
              if ((a.preview?.small || '') !== alt || !a.preview?.pending) break;
            }
            if (aufnahme && a.preview?.error && !a.preview.pending) melde('Die Aufnahme hat nicht geklappt');
          } catch (e) { melde(e.message); }
          const warDran = aufnahme; aufnahme = false; if (warDran && tab === 'vorschau' && !live) blatt();
        },
        mehr: k => {
          const r = k.getBoundingClientRect(), d = a.type === 'docker', p = (text, z, tu, rot) => ({ text, html: zeichen(z), tu, rot });
          menue([
            online(a) && p('Anhalten', 'halt', TU.halt), a.status === 'stopped' && p('Wieder starten', 'start', () => TU.start()),
            d && !abgelaufen(a) && a.status !== 'stopped' && p('Neu starten', 'neu', () => TU.neustart()), d && !abgelaufen(a) && p('Neu bauen', 'hammer', () => TU.bauen()),
            !abgelaufen(a) && p('Quellcode laden', 'laden', TU.quelle), p('Einstellungen', 'regler', TU.einstellungen), null, p('In den Papierkorb', 'eimer', TU.weg, true),
          ], r.left, r.bottom + 6, { titel: '' });
        },
      };
      function tu(n, k) { return TU[n]?.(k); }

      i.addEventListener('click', e => {
        if (menueOffen()) return; // der Klick schließt nur das Menü
        const t = e.target.closest('[data-tab]'); if (t) { geh(t.dataset.tab); return; }
        const k = e.target.closest('[data-tu]'); if (k) { e.preventDefault(); if (k.dataset.tu === 'mehr') e.stopPropagation(); tu(k.dataset.tu, k); }
      });
      i.addEventListener('input', e => { if (e.target.id === 'p-notiz') notizHoehe(); });
      i.addEventListener('focusout', e => { if (e.target.id === 'p-notiz') notizSichern(); });
      i.addEventListener('change', e => { if (e.target.name === 'p-g') { geraet = e.target.value; uebersicht(); q('[name=p-g]:checked', L)?.focus({ preventScroll: true }); } });
      i.addEventListener('keydown', e => {
        const t = e.target.closest('[data-tab]'); if (!t || !/^(Arrow|Home|End)/.test(e.key)) return;
        e.preventDefault(); e.stopPropagation();
        const n = TABS.findIndex(x => x[0] === t.dataset.tab), z = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (n + (/Down|Right/.test(e.key) ? 1 : -1) + TABS.length) % TABS.length;
        geh(TABS[z][0]); q(`[data-tab="${TABS[z][0]}"]`, i)?.focus();
      });
      const waechter = new ResizeObserver(messe); waechter.observe(L);
      const zaehle = async () => { try { aufrufe = await ladeAufrufe(id); } catch { return; } const z = q('#p-auf', L); if (z) z.innerHTML = aufrufeZeile(aufrufe); };
      rechts(); blatt(); zaehle();
      // Noch kein Bild da: im Hintergrund nachsehen, bis es kommt
      (async () => { for (let n = 0; n < 30 && l.el.isConnected && a.preview?.state === 'offen'; n++) { await new Promise(r => setTimeout(r, 2000)); if (l.el.isConnected) await neu(); } })();
    },
  });
}

export function zeigQr(a, knopf) {
  let bild; try { bild = qrSvg(a.url); } catch (e) { melde(e.message); return; }
  oeffne({
    art: 'frage', b: 360, h: 486, label: 'QR-Code', quelle: () => knopf,
    html: `<div class="qr-k"><div class="qr-t"><h2>${esc(kurz(a))}</h2><button class="zu" data-zu aria-label="Schließen">${zeichen('zu')}</button></div><div class="qr-b">${bild}</div><p>Mit der Handykamera scannen</p><button class="kn" data-kopie="${esc(a.url)}" data-fokus>${zeichen('kopie')} Link kopieren</button></div>`,
  });
}
