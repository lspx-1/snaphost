// Hochladen: ZIP, HTML-Datei, ganzer Ordner oder eingefügtes HTML. Neu oder als neue Version.
// zeigHochladen({ datei, app, ordner, quelle })
//   datei   File oder nichts. Abgelegte Ordner erkennt das Modul selbst.
//   app     App-Objekt: neue Version statt neuem Projekt      ordner  id oder Name für den Vorschlag
//   quelle  () => Element, aus dem das Fenster wächst
import { oeffne, schliesse } from './ebenen.js';
import { app as finde, daten, lade, ordne, ordner as findeOrdner, woText } from './zustand.js';
import { abgelaufen, mb } from './teile.js';
import { passendeRegel } from './regeln.js';
import { huelle, symbol, schriftAuf, kuerzel } from './symbole.js';
import { q, qa, esc, zeichen, sende, kurz, host, melde, ruhig, wahl, schalter, eingabe, zuSlug, slugFehler, istFrei, LAUFZEITEN } from './werkzeug.js';
import { ordnerWahl } from './projekt-einstellungen.js';
import { farbKnoepfe, FARBEN } from './symbolwahl.js';
import { ordnerAusAblage, ordnerAusEingabe, waehleInhalt, packe } from './zip.js';
import { zeigProjekt, ursprungVon } from './projekt.js';

const NICHTSSAGEND = /^(index|dist|build|out|bundle|deploy|website|webseite|seite|download|archiv|neu|test|projekt)?$/i;
const ALLGEMEIN = new Set('app web site website webseite seite page projekt project my mein meine mini the der die das neu neue new old alt test tests demo tmp temp index dist build kopie copy game spiel landing entwurf design html'.split(' '));

/** Ordner nach den Sortierregeln, sonst der, in dem schon verwandte Apps liegen. Wie auf dem Server (library.placeNewApp), nur für die Anzeige. */
export function vorschlag(slug, name = '') {
  const r = passendeRegel(daten.sortRules.filter(x => !x.off || findeOrdner(x.folder)), [name, slug]); if (r) return { name: r.folder };
  const s = String(slug).split('-')[0]; if (s.length < 3 || ALLGEMEIN.has(s)) return null;
  const z = new Map(); for (const a of daten.apps) if (a.folderId && a.subdomain.split('-')[0] === s) z.set(a.folderId, (z.get(a.folderId) || 0) + 1);
  return findeOrdner([...z].sort((x, y) => y[1] - x[1])[0]?.[0]) || null;
}
const seitenTitel = async f => { try { return new DOMParser().parseFromString(typeof f === 'string' ? f : await f.text(), 'text/html').title.replace(/\s+/g, ' ').trim().slice(0, 60); } catch { return ''; } };

// Einen abgelegten Ordner kann man nur im drop-Ereignis selbst lesen. start.js reicht danach nur dataTransfer.files[0] weiter.
let abwurf = null;
document.addEventListener('drop', e => { const o = e.dataTransfer && ordnerAusAblage(e.dataTransfer); abwurf = o && { datei: e.dataTransfer.files[0], o }; }, true);

let laufend = 0; // Uploads laufen weiter, auch wenn das Fenster zu ist
addEventListener('beforeunload', e => { if (laufend) e.preventDefault(); });

export function zeigHochladen({ datei, app, ordner, quelle } = {}) {
  const alt = app ? (typeof app === 'string' ? finde(app) : app) : null;
  const endung = '.' + (daten.info?.rootDomain || (alt || daten.apps[0])?.url.replace(/^https?:\/\/[^.]+\.|\/$/g, '') || 'localhost');
  let d = null, name = '', adr = '', eigen = false, farbe = '', html = false, frei = false, laeuft = false, abbruch = null, fertigApp = null, neuerOrdner = '', nr = 0;
  const vorabOrdner = findeOrdner(ordner)?.id || '';

  const neu = () => ({ id: 'neu', subdomain: adr || 'neu', title: name.trim() || adr || 'Neu', status: 'running',
    icon: !name.trim() && !adr ? { kind: 'glyph', glyph: 'hoch', bg: farbe || '#1f62e0', fg: schriftAuf(farbe || '#1f62e0') } : farbe ? eigenesSymbol() : null });
  const eigenesSymbol = () => ({ kind: 'text', text: kuerzel(name.trim() || adr), bg: farbe, fg: schriftAuf(farbe) });

  return oeffne({
    art: 'upload', b: 920, h: alt ? (abgelaufen(alt) ? 500 : 420) : 716, label: alt ? `Neue Version von ${kurz(alt)}` : 'Hochladen',
    quelle: quelle || (alt ? null : () => q('#hoch')),
    vorZu: () => { if (laeuft) melde('Läuft im Hintergrund weiter'); if (fertigApp) ursprungVon(fertigApp)()?.scrollIntoView({ block: 'nearest' }); },
    html: `<form class="up" novalidate><div class="up-l"><div id="u-sym"></div><div class="n" id="u-n"></div>${alt ? '' : `<div class="farben" role="radiogroup" aria-label="Farbe des Symbols"><label title="Automatisch"><input type="radio" name="u-f" value="" aria-label="Automatisch" checked><i class="auto"></i></label>${farbKnoepfe('u-f', '-', FARBEN.filter(x => !['Weiß', 'Lila'].includes(x[1])))}</div>`}</div>
      <div class="up-r"><div class="t"><h2>${alt ? 'Neue Version' : 'Hochladen'}</h2><button type="button" class="zu" data-zu aria-label="Schließen">${zeichen('zu')}</button></div>
      <div id="u-in"><div class="u-was"><div id="u-ab-w"></div><div class="u-art"><button type="button" data-ordner-w>${zeichen('ordner')} Ordner wählen</button><button type="button" data-html>${zeichen('code')} <span>HTML einfügen</span></button></div><div class="pruef nein" id="u-df" role="alert" hidden></div><p class="hin" id="u-hin" hidden></p></div>
      ${alt ? (abgelaufen(alt) ? `<div class="fg"><span class="lb">Laufzeit</span>${wahl('u-lz', LAUFZEITEN, 'permanent', 'Laufzeit').replace('class="wahl"', 'class="wahl sechs"')}</div>` : '') : `
      <div class="zwei"><div class="fg"><label for="u-name">Name</label><input class="feldein" id="u-name" autocomplete="off" maxlength="80"></div>
        <div class="fg"><label for="u-adr">Adresse</label><div class="adrf"><input class="feldein" id="u-adr" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="48" aria-describedby="u-pr"><span>${esc(endung)}</span></div><div class="pruef" id="u-pr" aria-live="polite"></div></div></div>
      <div class="fg"><span class="lb">Laufzeit</span>${wahl('u-lz', LAUFZEITEN, 'permanent', 'Laufzeit').replace('class="wahl"', 'class="wahl sechs"')}</div>
      <div class="zwei"><div class="fg"><label for="u-ord">Ordner</label><select class="feldein" id="u-ord"></select></div>
        <div class="fg"><label for="u-pw">Passwort</label><input class="feldein" id="u-pw" placeholder="Ohne Passwort" autocomplete="off" autocapitalize="none" spellcheck="false" data-1p-ignore data-lpignore="true"></div></div>
      <details class="mehr-i"><summary>Mehr</summary><div class="fg"><span class="lb">Art</span>${wahl('u-typ', [['auto', 'Automatisch'], ['static', 'Webseite'], ['docker', 'Server-App']], 'auto', 'Art')}</div>${schalter('u-spa', false, 'Unbekannte Pfade zeigen die Startseite')}</details>`}
      <div class="ende"><button class="kn gelb" id="u-los">${alt ? `Als Version ${(alt.version || 1) + 1} hochladen` : 'Hochladen'}</button><button type="button" class="kn" data-abbruch hidden>Abbrechen</button></div></div></div>
      <input type="file" id="u-file" hidden accept=".zip,.html,.htm"><input type="file" id="u-dir" hidden webkitdirectory multiple></form>`,
    nach: (i, l) => {
      const $ = s => q(s, i), f = $('form');
      const symb = () => { $('#u-sym').innerHTML = huelle(alt || neu()); $('#u-n').textContent = alt ? kurz(alt) : name.trim() || adr || 'Neues Projekt'; };
      const fehler = (t, knopf) => { const x = $('#u-df'); if (!x) return; x.hidden = !t; x.innerHTML = esc(t || '') + (knopf ? ` <button type="button" data-ansehen="${esc(knopf)}">Logs ansehen</button>` : ''); };
      const zone = () => {
        const w = $('#u-ab-w');
        if (html) { if (!$('#u-html')) w.innerHTML = '<label class="weg" for="u-html">HTML</label><textarea class="feldein" id="u-html" spellcheck="false" placeholder="<!doctype html> …"></textarea>'; }
        else w.innerHTML = `<button type="button" class="ablage ${d ? 'voll' : ''}" id="u-ab" data-fokus>${d ? `<span class="k">${zeichen(d.dateien ? 'ordner' : 'datei')}</span><div><strong>${esc(d.name)}</strong><small>${d.dateien ? `${d.dateien.length} Dateien, ` : ''}${mb(d.size)}</small></div><small class="ander">Andere wählen</small>` : `<span class="k">${zeichen('hoch')}</span><div><strong>Datei wählen oder hier ablegen</strong><small>ZIP, HTML oder ganzer Ordner</small></div>`}</button>`;
        $('[data-html] span').textContent = html ? 'Doch eine Datei' : 'HTML einfügen';
        const h = $('#u-hin'), t = d?.dateien && [d.unter && `Nur der fertige Ordner „${d.unter}“ kommt mit.`, d.ausgelassen.length && `Nicht dabei: ${d.ausgelassen.join(', ')}.`].filter(Boolean).join(' '); h.hidden = !t || html; h.textContent = t || '';
      };
      const ordnerFeld = () => {
        const x = $('#u-ord'); if (!x) return; const an = x.options.length ? x.value : vorabOrdner || '__auto', v = vorschlag(adr, name);
        x.innerHTML = ordnerWahl('', `<option value="__auto">Automatisch (${esc(v ? v.name : 'Startseite')})</option>${neuerOrdner ? `<option value="__eigen">${esc(neuerOrdner)}</option>` : ''}`);
        x.value = an; if (x.selectedIndex < 0) x.value = '__auto';
      };
      const pruefe = () => {
        if (alt) return; const p = $('#u-pr'), n = ++nr; frei = false; ordnerFeld();
        const zeig = (art, t) => { p.className = 'pruef ' + art; p.innerHTML = t; };
        if (!adr) return zeig('', '');
        const s = slugFehler(adr); if (s) return zeig('nein', esc(s));
        const vergeben = () => { let k = 2; const stamm = adr.slice(0, 44); while (finde(stamm + '-' + k)) k++; const a = finde(adr); zeig('nein', `Vergeben. <button type="button" data-nimm="${esc(stamm + '-' + k)}">${esc(stamm + '-' + k)} nehmen</button>${a ? `<button type="button" data-alsneu>Neue Version hochladen</button>` : ''}`); };
        if (finde(adr)) return vergeben();
        zeig('', 'Wird geprüft');
        setTimeout(async () => { if (n !== nr) return; try { const ok = await istFrei(adr); if (n !== nr) return; frei = ok; if (ok) zeig('ja', zeichen('haken') + 'Frei'); else vergeben(); } catch (e) { if (n === nr) zeig('nein', esc(e.message)); } }, 260);
      };
      const setzName = n => { if (alt || name || !n) return; $('#u-name').value = name = n; if (!eigen) $('#u-adr').value = adr = zuSlug(n); symb(); pruefe(); };
      const setzAdr = (w, selbst) => { eigen = selbst && !!w; adr = w; $('#u-adr').value = w; symb(); pruefe(); };

      /* Was wird hochgeladen? */
      async function nimmOrdner(p) {
        fehler('');
        let o; try { o = await waehleInhalt(await p); } catch { fehler('Der Ordner lässt sich nicht lesen.'); return; }
        if (!o.dateien.length) { fehler('In dem Ordner sind keine Dateien.'); return; }
        html = false; d = { ...o, name: o.name || `${o.dateien.length} Dateien`, size: o.dateien.reduce((s, x) => s + x.file.size, 0) }; zone(); fokus();
        const start = o.dateien.find(x => x.pfad === 'index.html') || o.dateien.find(x => /^[^/]+\/index\.html$/.test(x.pfad));
        setzName((NICHTSSAGEND.test(o.name) && start ? await seitenTitel(start.file) : '') || (NICHTSSAGEND.test(o.name) ? '' : o.name));
      }
      const nimm = async x => {
        if (!x || laeuft || fertigApp) return;
        const w = abwurf; abwurf = null; if (w && (w.datei === x || (w.datei?.name === x.name && w.datei?.lastModified === x.lastModified))) return nimmOrdner(w.o);
        if (!/\.(zip|html?)$/i.test(x.name)) { fehler('Das geht nicht. Nimm eine ZIP, eine HTML-Datei oder einen Ordner.'); return; }
        fehler(''); html = false; d = x; zone(); fokus();
        const stamm = x.name.replace(/\.(zip|html?)$/i, '');
        setzName((/html?$/i.test(x.name) && await seitenTitel(x)) || (NICHTSSAGEND.test(stamm) ? '' : stamm));
      };
      const fokus = () => { if (!alt && !name) $('#u-name').focus({ preventScroll: true }); else $('#u-los').focus({ preventScroll: true }); };
      l.nimm = nimm;
      symb(); zone(); ordnerFeld(); if (datei) nimm(datei);

      const wDatei = $('#u-file'), wDir = $('#u-dir');
      wDatei.onchange = () => { nimm(wDatei.files[0]); wDatei.value = ''; };
      wDir.onchange = () => { if (wDir.files.length) nimmOrdner(ordnerAusEingabe([...wDir.files])); wDir.value = ''; };
      // Ablegen im Fenster selbst: hier kommt auch ein Ordner an
      i.addEventListener('drop', e => { if (![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); e.stopPropagation(); $('.ablage')?.classList.remove('ueber'); q('#abwurf')?.setAttribute('hidden', ''); nimm(e.dataTransfer.files[0]); });
      i.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); $('.ablage')?.classList.add('ueber'); } });
      i.addEventListener('dragleave', e => { if (!i.contains(e.relatedTarget)) $('.ablage')?.classList.remove('ueber'); });

      f.addEventListener('input', async e => {
        const x = e.target;
        if (x.id === 'u-name') { name = x.value; if (!eigen) $('#u-adr').value = adr = zuSlug(name); symb(); pruefe(); }
        if (x.id === 'u-adr') { eigen = !!x.value; adr = x.value.trim().toLowerCase(); symb(); pruefe(); }
        if (x.name === 'u-f') { farbe = x.value; symb(); }
        if (x.id === 'u-html') fehler('');
      });
      f.addEventListener('change', async e => {
        const x = e.target;
        if (x.id === 'u-ord' && x.value === '__neu') { const n = await eingabe({ titel: 'Neuer Ordner', label: 'Name des Ordners', knopf: 'Fertig', laenge: 40 }); const da = n && findeOrdner(n); if (n && !da) neuerOrdner = n; x.value = '__auto'; ordnerFeld(); if (n) x.value = da ? da.id : '__eigen'; x.focus(); }
        if (x.id === 'u-html' && !alt && x.value) setzName(await seitenTitel(x.value));
      });
      f.addEventListener('click', e => {
        const t = e.target;
        if (t.closest('#u-ab')) wDatei.click();
        if (t.closest('[data-ordner-w]')) wDir.click();
        if (t.closest('[data-html]')) { html = !html; fehler(''); zone(); $(html ? '#u-html' : '#u-ab').focus(); }
        const n = t.closest('[data-nimm]'); if (n) { setzAdr(n.dataset.nimm, true); $('#u-adr').focus(); }
        if (t.closest('[data-alsneu]')) { const a = finde(adr), x = html ? null : d, h = html && $('#u-html').value; schliesse(true); const m = zeigHochladen({ app: a }); m.uebernimm(x, h); }
        if (t.closest('[data-abbruch]')) abbruch?.();
        const an = t.closest('[data-ansehen]'); if (an) { schliesse(true); zeigProjekt(an.dataset.ansehen, null, 'logs'); }
        if (t.closest('[data-projekt]')) { const id = fertigApp; schliesse(true); if (finde(id) && !q('.ebene.projekt')) zeigProjekt(id); }
      });
      l.uebernimm = (x, h) => { if (h) { html = true; zone(); $('#u-html').value = h; } else if (x) { d = x; zone(); } $('#u-los').focus(); };

      f.addEventListener('submit', async e => {
        e.preventDefault(); if (laeuft || fertigApp) return;
        const text = html ? $('#u-html').value.trim() : '';
        if (html ? !text : !d) { fehler(html ? 'Füge zuerst dein HTML ein.' : 'Wähle zuerst eine Datei oder einen Ordner.'); $(html ? '#u-html' : '#u-ab').focus(); return; }
        if (!alt) {
          if (!adr && name.trim()) { $('#u-pr').className = 'pruef nein'; $('#u-pr').textContent = 'Die Adresse fehlt'; $('#u-adr').focus(); return; }
          if (!adr) { $('#u-pr').className = 'pruef nein'; $('#u-pr').textContent = 'Name oder Adresse fehlt'; $('#u-name').focus(); return; }
          if (slugFehler(adr)) { $('#u-adr').focus(); return; }
        }
        laeuft = true; laufend++; fehler('');
        const los = $('#u-los'), ab = $('[data-abbruch]'), h = $('#u-sym .huelle'), felder = qa('input,select,textarea,button,summary', $('#u-in')).filter(x => x !== los && x !== ab && !x.disabled);
        const stand = t => { los.textContent = t; }, p = w => h.style.setProperty('--p', Math.round(w * 100));
        const fd = new FormData(), wert = n => $(`[name=${n}]:checked`)?.value; let gestoppt = false;
        if (!alt) {
          const o = $('#u-ord').value;
          fd.append('slug', adr); fd.append('title', name.trim() || adr); fd.append('ttl', wert('u-lz')); fd.append('type', wert('u-typ'));
          if ($('#u-pw').value.trim()) fd.append('password', $('#u-pw').value.trim());
          if ($('#u-spa').checked) fd.append('spa', 'true');
          if (o !== '__auto') fd.append('folder', o === '__eigen' ? neuerOrdner : o || 'Startseite');
        } else if (abgelaufen(alt)) fd.append('ttl', wert('u-lz'));
        felder.forEach(x => { x.disabled = true; }); los.disabled = true; h.classList.add('laedt'); p(0); stand('Wird vorbereitet'); f.setAttribute('aria-busy', 'true');
        ab.hidden = false; abbruch = () => { gestoppt = true; }; ab.focus();
        const stopp = () => { if (gestoppt) throw Object.assign(new Error('Abgebrochen'), { abgebrochen: true }); };
        try {
          if (!alt && !await istFrei(adr)) { pruefe(); throw new Error('Diese Adresse ist gerade vergeben worden.'); } // sonst würde das andere Projekt überschrieben
          stopp();
          if (html) fd.append('html', text);
          else if (d.dateien) { const z = await packe(d.dateien, x => { stopp(); p(x * .2); stand(`Wird gepackt, ${Math.round(x * 100)} %`); }); stopp(); fd.append('file', z, (d.name || 'ordner') + '.zip'); }
          else fd.append('file', d, d.name);
          const von = d?.dateien && !html ? .2 : 0;
          const s = sende(alt ? `/api/apps/${alt.id}/deploy` : '/api/deploy', fd, x => { p(von + x * (.9 - von)); if (x < 1) stand(`Wird hochgeladen, ${Math.round(x * 100)} %`); else { stand('Wird gestartet'); h.classList.add('wartet'); ab.hidden = true; abbruch = null; } });
          abbruch = s.abbruch;
          const r = await s.fertig; p(1);
          await lade().catch(() => {});
          const id = r.id || r.app?.id || alt?.id;
          if (!alt && farbe) { ordne({ moves: [{ app: id, icon: eigenesSymbol() }] }); await lade().catch(() => {}); }
          fertigApp = id; laeuft = false; laufend--;
          const a = finde(id) || { ...alt, ...r, title: name || adr };
          if (!l.el.isConnected) { melde(alt ? `Version ${r.version} von ${kurz(a)} ist online` : `${kurz(a)} ist online`, 'Ansehen', () => zeigProjekt(id)); return; }
          if (!alt) { l.quelle = ursprungVon(id); l.decke = () => symbol(finde(id) || a); }
          fertig(a, r);
        } catch (x) {
          laeuft = false; laufend--; await lade().catch(() => {});
          const da = finde(alt ? alt.id : adr), kaputt = da?.status === 'error' && !x.abgebrochen ? da.id : '';
          if (!l.el.isConnected) { if (!x.abgebrochen) melde('Hochladen hat nicht geklappt: ' + x.message, ...(kaputt ? ['Ansehen', () => zeigProjekt(kaputt, null, 'logs')] : [])); return; }
          felder.forEach(y => { y.disabled = false; }); los.disabled = false; ab.hidden = true; h.classList.remove('laedt', 'wartet'); f.removeAttribute('aria-busy');
          stand(alt ? `Als Version ${((finde(alt.id) || alt).version || 1) + 1} hochladen` : 'Hochladen');
          fehler(x.abgebrochen ? 'Abgebrochen.' : kaputt ? `Hochgeladen, aber die App startet nicht: ${String(x.message).slice(0, 200)}` : x.message, kaputt); if (!alt) pruefe();
          $('#u-df').scrollIntoView({ block: 'nearest' }); los.focus({ preventScroll: true });
        }
      });

      function fertig(a, r) {
        f.removeAttribute('aria-busy'); qa('.farben', q('.up-l', i)).forEach(x => x.remove());
        $('#u-sym').innerHTML = huelle(a); if (!ruhig()) $('#u-sym .huelle').classList.add('plopp'); $('#u-n').textContent = kurz(a);
        $('.up-r .t h2').textContent = '';
        $('#u-in').innerHTML = `<div class="fertig" role="status"><h2>${alt ? `Version ${esc(r.version || a.version)} ist online` : 'Ist online'}</h2><button type="button" class="adr" data-kopie="${esc(a.url)}" data-tip="Link kopieren"><span>${esc(host(a))}</span>${zeichen('kopie')}</button>
          <div class="zwei"><a class="kn fest" href="${esc(a.url)}" target="_blank" rel="noopener">Öffnen ${zeichen('auf')}</a>${alt ? '<button type="button" class="kn" data-zu>Fertig</button>' : '<button type="button" class="kn" data-projekt>Zum Projekt</button>'}</div>
          ${alt ? '' : `<p class="hin">Liegt jetzt ${a.folderId ? `im Ordner „${esc(woText(a))}“` : 'auf der Startseite'}.</p>`}</div>`;
        if (innerWidth > 700) l.groesse(920, 420);
        $('.fertig .kn').focus({ preventScroll: true });
      }
    },
  });
}
