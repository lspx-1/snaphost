/**
 * Ein Blick auf eine laufende App, für Agenten: Bild, Status, Ladezeit, Fehler aus der Konsole, misslungene Anfragen und
 * Überbreite am Handy. Gleiche Schutzregeln wie bei den Vorschaubildern (aufnahme.js). Bedienen lässt sich die Seite nur
 * über die wenigen festen Schritte unten, eigene Skripte nimmt hier niemand an.
 */
import {
  appOrigin, bewache, fotografiere, helfe, lade, neueSeite, richteEin, schlaf, schliesseSeite, stelleHandy, stellePc, weiter, werte
} from './aufnahme.js';

const MAX_SCHRITTE = 10;
const MAX_WARTEN = 10000;
const MAX_MELDUNGEN = 12;
const TASTEN = {
  enter: ['Enter', 'Enter', 13, '\r'], escape: ['Escape', 'Escape', 27], tab: ['Tab', 'Tab', 9], space: [' ', 'Space', 32, ' '], backspace: ['Backspace', 'Backspace', 8],
  arrowup: ['ArrowUp', 'ArrowUp', 38], arrowdown: ['ArrowDown', 'ArrowDown', 40], arrowleft: ['ArrowLeft', 'ArrowLeft', 37], arrowright: ['ArrowRight', 'ArrowRight', 39]
};
const GERAETE = { pc: ['pc'], handy: ['handy'], beide: ['pc', 'handy'] };

export class BlickFehler extends Error { constructor(text, status = 400) { super(text); this.status = status; } }

// ---------------------------------------------------------------- Auftrag prüfen

function pruefeSchritt(s, i) {
  const falsch = (text) => { throw new BlickFehler(`Schritt ${i + 1}: ${text}`); };
  if (!s || typeof s !== 'object' || Array.isArray(s)) falsch('Bitte ein Objekt wie {"tap": "Start"}.');
  const arten = ['tap', 'tap_at', 'key', 'fill', 'scroll', 'wait_ms'].filter((k) => s[k] !== undefined && s[k] !== null);
  if (arten.length !== 1) falsch('Genau eines von tap, tap_at, key, fill, scroll oder wait_ms angeben.');
  const text = (w, n) => (typeof w === 'string' && w.trim() && w.length <= 200 ? w.trim() : falsch(`${n} braucht einen Text (höchstens 200 Zeichen).`));
  const zahl = (w, von, bis, n) => (Number.isFinite(w) && w >= von && w <= bis ? w : falsch(`${n} braucht eine Zahl von ${von} bis ${bis}.`));
  switch (arten[0]) {
    case 'tap': return { art: 'tap', text: text(s.tap, 'tap') };
    case 'tap_at':
      if (!Array.isArray(s.tap_at) || s.tap_at.length !== 2) falsch('tap_at braucht [x, y] in Prozent des Bildes, z. B. [50, 80].');
      return { art: 'tap_at', x: zahl(s.tap_at[0], 0, 100, 'tap_at'), y: zahl(s.tap_at[1], 0, 100, 'tap_at') };
    case 'key': {
      const k = typeof s.key === 'string' ? s.key : '';
      const taste = TASTEN[k === ' ' ? 'space' : k.toLowerCase()] || (/^[\x21-\x7e]$/.test(k) ? [k, /[a-z]/i.test(k) ? `Key${k.toUpperCase()}` : /\d/.test(k) ? `Digit${k}` : '', k.toUpperCase().charCodeAt(0), k] : null);
      if (!taste) falsch('key kennt Enter, Escape, Tab, Space, Backspace, ArrowUp, ArrowDown, ArrowLeft, ArrowRight oder ein einzelnes Zeichen.');
      return { art: 'key', name: k === ' ' ? 'Space' : k, taste, halten: s.hold_ms === undefined ? 60 : zahl(s.hold_ms, 0, 3000, 'hold_ms') };
    }
    case 'fill':
      if (typeof s.value !== 'string' || s.value.length > 2000) falsch('fill braucht dazu value mit dem Text für das Feld.');
      return { art: 'fill', text: text(s.fill, 'fill'), wert: s.value };
    case 'scroll': return { art: 'scroll', px: zahl(s.scroll, -20000, 20000, 'scroll') };
    default: return { art: 'wait', ms: zahl(s.wait_ms, 0, MAX_WARTEN, 'wait_ms') };
  }
}

/** Eingaben prüfen, bevor ein Browser startet. Wirft BlickFehler mit dem nächsten Schritt. */
export function pruefeAuftrag(app, { path: pfad = '/', device = 'pc', wait_ms: warten = 0, full_page: ganz = false, steps = [] } = {}) {
  const basis = appOrigin(app);
  let url = null;
  try { if (typeof pfad === 'string' && pfad.length <= 2000 && !/[\\\s]/.test(pfad)) url = new URL(pfad || '/', basis + '/'); } catch { /* gleich gemeldet */ }
  if (!url || url.origin !== new URL(basis).origin || url.username) throw new BlickFehler('path muss innerhalb der App liegen, z. B. "/" oder "/impressum.html".');
  if (typeof device !== 'string' || !Object.hasOwn(GERAETE, device)) throw new BlickFehler('device ist pc, handy oder beide.');
  if (!Number.isFinite(warten) || warten < 0 || warten > MAX_WARTEN) throw new BlickFehler(`wait_ms liegt zwischen 0 und ${MAX_WARTEN}.`);
  if (typeof ganz !== 'boolean') throw new BlickFehler('full_page ist true oder false.');
  if (!Array.isArray(steps) || steps.length > MAX_SCHRITTE) throw new BlickFehler(`steps ist eine Liste mit höchstens ${MAX_SCHRITTE} Schritten.`);
  return { url: url.href, geraete: GERAETE[device], warten, ganz, schritte: steps.map(pruefeSchritt) };
}

// ---------------------------------------------------------------- Feste Helfer, die in der Seite laufen

/** Sucht das Element zu einem Text und gibt seine Mitte zurück, sonst die Texte, die es gibt. */
function finde({ text, feld }) {
  const glatt = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const klein = (t) => glatt(t).toLowerCase();
  const da = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.pointerEvents !== 'none' && +s.opacity !== 0; };
  const alle = [];
  (function geh(w) { for (const e of w.querySelectorAll('*')) { alle.push(e); if (e.shadowRoot) geh(e.shadowRoot); } })(document);
  const felder = 'input:not([type=hidden]):not([type=submit]):not([type=button]),textarea,select,[contenteditable=""],[contenteditable=true]';
  const knoepfe = 'button,a[href],[role=button],[role=tab],[role=link],[role=menuitem],[onclick],input[type=submit],input[type=button],input[type=checkbox],input[type=radio],summary,label';
  const namen = (e) => [e.getAttribute('aria-label'), e.placeholder, e.title, e.name, e.id, feld ? null : e.innerText, /^(submit|button)$/.test(e.type) ? e.value : null, ...[...(e.labels || [])].map((l) => l.innerText)].map(klein).filter(Boolean);
  const such = klein(text), kandidaten = alle.filter((e) => e.matches(feld ? felder : knoepfe) && da(e));
  let treffer = null;
  for (const passt of [(n) => n === such, (n) => n.startsWith(such), (n) => n.includes(such)]) if ((treffer = kandidaten.find((e) => namen(e).some(passt)))) break;
  // Kein Knopf: ein beliebiges Element, dessen Text genau passt, das innerste zuerst
  if (!treffer && !feld) treffer = alle.filter((e) => da(e) && klein(e.innerText) === such).at(-1);
  if (!treffer) return { gibt: [...new Set(kandidaten.map((e) => glatt(e.getAttribute('aria-label') || (feld ? e.placeholder || e.labels?.[0]?.innerText || e.name : e.innerText || e.value)).slice(0, 40)).filter(Boolean))].slice(0, 12) };
  treffer.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  if (feld) { treffer.focus(); if (treffer.select) treffer.select(); }
  const r = treffer.getBoundingClientRect();
  return { x: Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), y: Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1), wahl: treffer.tagName === 'SELECT' };
}

function waehle({ text, wert }) {
  const e = document.activeElement, t = wert.trim().toLowerCase();
  const o = e?.tagName === 'SELECT' && [...e.options].find((x) => x.value.toLowerCase() === t || x.text.trim().toLowerCase() === t);
  if (!o) return false;
  e.value = o.value;
  for (const n of ['input', 'change']) e.dispatchEvent(new Event(n, { bubbles: true }));
  return true;
}

/** Faule Bilder laden erst, wenn sie in die Nähe kommen: einmal durchblättern. */
async function blaettere() {
  const ende = performance.now() + 4000;
  for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 8000) && performance.now() < ende; y += innerHeight * 0.9) { scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 90)); }
  scrollTo({ top: 0, behavior: 'instant' });
  await new Promise((r) => setTimeout(r, 250));
}

function messeSeite() {
  const w = document.documentElement, breite = Math.max(w.scrollWidth, document.body?.scrollWidth || 0), sicht = w.clientWidth || innerWidth;
  const erg = { titel: String(document.title).slice(0, 200), adresse: location.href, hoehe: Math.max(w.scrollHeight, innerHeight), breite, sicht, ansicht: !!document.querySelector('meta[name=viewport]') };
  if (breite > sicht + 1) {
    const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : [...e.classList].slice(0, 2).map((c) => '.' + c).join(''));
    const gefangen = (e) => { for (let p = e.parentElement; p && p !== document.body && p !== w; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true; return false; };
    const breit = [...document.querySelectorAll('body *')].slice(0, 5000).filter((e) => e.getBoundingClientRect().right + scrollX > sicht + 1 && !gefangen(e));
    // Nur die äußersten nennen, ihre Kinder folgen daraus
    erg.zuBreit = breit.filter((e) => !breit.includes(e.parentElement)).slice(0, 5).map((e) => `${name(e).slice(0, 60)} (${Math.round(e.getBoundingClientRect().right + scrollX)} px)`);
  }
  return erg;
}

/** Läuft in der leeren Hilfsseite: Bild auf eine Größe bringen, die in eine Antwort passt. Lange Seiten werden zu mehreren Bildern untereinander. */
async function verkleinere({ png, max, ziel, teile }) {
  const bild = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' }));
  const hoch = Math.ceil(bild.height / teile), f = Math.min(1, max / Math.max(bild.width, hoch)), w = Math.max(1, Math.round(bild.width * f)), h = Math.max(1, Math.round(hoch * f));
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }), erg = [];
  x.imageSmoothingQuality = 'high';
  for (let t = 0; t < teile; t++) {
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(bild, 0, -t * h, w, bild.height * f);
    let d;
    for (let q = 0.8; q >= 0.3; q -= 0.1) { d = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: q })).arrayBuffer()); if (d.length < ziel) break; }
    let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768));
    erg.push({ daten: btoa(s), breite: w, hoehe: h });
  }
  return erg;
}

const inSeite = (seite, fn, arg, ms) => werte(seite, `(${fn})(${JSON.stringify(arg ?? null)})`, ms);

// ---------------------------------------------------------------- Mitschreiben, was schiefgeht

const kurz = (t, n = 300) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
/** Hinter dem Fragezeichen stehen oft Schlüssel, die gehören nicht in eine Antwort. */
const adresse = (u) => kurz(/^(data|blob):/.test(u) ? u.slice(0, 30) : String(u).replace(/[?#].*$/, (r) => (r.length > 1 ? r[0] + '…' : '')), 200);
const ohneFragen = (t) => String(t).replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]+/g, '$1?…');

function mitschrift(v, seite, lauf) {
  const konsole = new Map(), anfragen = new Map(), adressen = new Map();
  const merke = (karte, k) => { if (karte.has(k) || karte.size < 60) karte.set(k, (karte.get(k) || 0) + 1); };
  const erg = { status: null };
  const ort = (u, zeile) => (u ? ` (${adresse(u).split('/').pop() || '/'}${zeile >= 0 ? ':' + (zeile + 1) : ''})` : '');
  const ab = v.hoere(({ sessionId, method, params: p }) => {
    if (sessionId !== seite.sessionId) return;
    if (method === 'Runtime.exceptionThrown') {
      const e = p.exceptionDetails;
      merke(konsole, kurz(ohneFragen((e.exception?.description || e.exception?.value || e.text || '').toString().split('\n')[0])) + ort(e.url, e.lineNumber));
    } else if (method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) {
      const f = p.stackTrace?.callFrames?.[0];
      merke(konsole, kurz(ohneFragen(p.args.map((a) => (a.value !== undefined ? String(a.value) : a.description?.split('\n')[0] || a.type)).join(' '))) + ort(f?.url, f?.lineNumber));
    } else if (method === 'Log.entryAdded' && p.entry.level === 'error' && !(p.entry.source === 'network' && /Failed to load resource/.test(p.entry.text))) {
      merke(konsole, kurz(ohneFragen(p.entry.text)));
    } else if (method === 'Network.requestWillBeSent') {
      adressen.set(p.requestId, [p.request.method, p.request.url]);
    } else if (method === 'Network.responseReceived') {
      if (p.type === 'Document' && p.frameId === seite.targetId) erg.status = p.response.status;
      else if (/^[^/]*\/\/[^/]+\/favicon\.ico$/.test(p.response.url)) return; // fragt der Browser von selbst ab, kein Fehler der App
      else if (p.response.status >= 400) merke(anfragen, `${p.response.status} ${adressen.get(p.requestId)?.[0] || 'GET'} ${adresse(p.response.url)}`);
      // Fehlende Dateien beantwortet SnapHost bei Webseiten mit der Startseite, also mit Status 200
      else if (p.type !== 'Document' && /html/.test(p.response.mimeType) && /\.(?!html?$)[a-z0-9]{2,5}$/i.test(p.response.url.replace(/[?#].*$/, '').split('/').slice(3).join('/'))) merke(anfragen, `Datei fehlt, statt ihr kommt HTML ${adresse(p.response.url)}`);
    } else if (method === 'Network.loadingFailed' && !p.canceled) {
      const [art, u] = adressen.get(p.requestId) || [];
      if (!u) return;
      const grund = lauf.gesperrt.has(u) ? 'gesperrt (Heimnetz, fremdes Projekt mit Passwort oder unbekannter Name)' : p.blockedReason ? `vom Browser gesperrt: ${p.blockedReason}` : p.corsErrorStatus ? `CORS: ${p.corsErrorStatus.corsError}` : (p.errorText || 'Fehler').replace('net::', '');
      merke(anfragen, `${grund} ${art} ${adresse(u)}`);
    }
  });
  const liste = (karte) => {
    const l = [...karte].slice(0, MAX_MELDUNGEN).map(([t, n]) => (n > 1 ? `${t} [${n}×]` : t));
    if (karte.size > MAX_MELDUNGEN) l.push(`… und ${karte.size - MAX_MELDUNGEN} weitere`);
    return l;
  };
  return { ab, erg, liste: () => ({ konsole: liste(konsole), anfragen: liste(anfragen) }) };
}

// ---------------------------------------------------------------- Schritte

async function tippe(seite, handy, x, y) {
  if (handy) {
    await seite.ruf('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await schlaf(50);
    await seite.ruf('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return;
  }
  const maus = (type, rest = {}) => seite.ruf('Input.dispatchMouseEvent', { type, x, y, ...rest });
  await maus('mouseMoved');
  await maus('mousePressed', { button: 'left', buttons: 1, clickCount: 1 });
  await schlaf(50);
  await maus('mouseReleased', { button: 'left', buttons: 0, clickCount: 1 });
}

/** Führt einen Schritt aus. Antwort: Text für den Bericht. Wirft, wenn er nicht geht. */
async function schritt(seite, handy, s) {
  if (s.art === 'wait') { await schlaf(s.ms); return `${s.ms} ms gewartet`; }
  if (s.art === 'scroll') {
    const vorher = await werte(seite, 'scrollY');
    await werte(seite, `scrollBy({ top: ${Number(s.px)}, behavior: 'instant' })`);
    await schlaf(400);
    if (await werte(seite, 'scrollY') !== vorher) return `${s.px} px gescrollt`;
    // Rollt vielleicht nur ein Bereich innerhalb der Seite: dann wie mit dem Mausrad
    const { w, h } = await werte(seite, '({ w: innerWidth / 2, h: innerHeight / 2 })');
    await seite.ruf('Input.dispatchMouseEvent', { type: 'mouseWheel', x: w, y: h, deltaX: 0, deltaY: s.px }).catch(() => {});
    await schlaf(500);
    return `${s.px} px gescrollt (die Seite selbst rollt nicht)`;
  }
  if (s.art === 'key') {
    const [key, code, nr, text] = s.taste, was = { key, code, windowsVirtualKeyCode: nr, nativeVirtualKeyCode: nr };
    await seite.ruf('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...was, ...(text ? { text, unmodifiedText: text } : {}) });
    await schlaf(s.halten);
    await seite.ruf('Input.dispatchKeyEvent', { type: 'keyUp', ...was });
    await schlaf(400);
    return `Taste ${s.name}`;
  }
  if (s.art === 'tap_at') {
    const { w, h } = await werte(seite, '({ w: innerWidth, h: innerHeight })');
    await tippe(seite, handy, Math.min(w - 1, w * s.x / 100), Math.min(h - 1, h * s.y / 100));
    await schlaf(700);
    return `Stelle ${s.x} %, ${s.y} % angetippt`;
  }
  const z = await inSeite(seite, finde, { text: s.text, feld: s.art === 'fill' });
  if (!z || z.x === undefined) throw new Error(`„${s.text}“ nicht gefunden.${z?.gibt?.length ? ` Es gibt: ${z.gibt.join(', ')}.` : s.art === 'fill' ? ' Die Seite hat kein sichtbares Feld.' : ' Die Seite hat keine beschrifteten Knöpfe, nimm tap_at.'}`);
  if (s.art === 'tap') {
    await tippe(seite, handy, z.x, z.y);
    await schlaf(700);
    return `„${s.text}“ angetippt`;
  }
  if (z.wahl) { if (!await inSeite(seite, waehle, { wert: s.wert })) throw new Error(`Die Auswahl „${s.text}“ hat diesen Eintrag nicht.`); } else await seite.ruf('Input.insertText', { text: s.wert });
  await schlaf(300);
  return `Feld „${s.text}“ ausgefüllt`;
}

// ---------------------------------------------------------------- Blick

async function einGeraet(browser, app, schluessel, geraet, { url, warten, ganz, schritte }) {
  const { v } = browser, handy = geraet === 'handy';
  const seite = await neueSeite(v);
  const lauf = browser.lauf = { app, schluessel, seite, bytes: 0, dokument: null, gesperrt: new Set() };
  const { ab, absturz } = bewache(v, seite);
  const oder = (arbeit) => Promise.race([arbeit, absturz]);
  const buch = mitschrift(v, seite, lauf);
  const erg = { geraet, hinweise: [] };
  try {
    await Promise.all([richteEin(seite), handy ? stelleHandy(seite, 1.5) : stellePc(seite), seite.ruf('Runtime.enable'), seite.ruf('Log.enable')]);
    const dauer = await oder(lade(v, seite, url, { laden: 15000, ruhe: 4000, nach: 800 }));
    const dok = lauf.dokument;
    erg.status = buch.erg.status ?? dok?.status ?? null;
    if (!dok || dok.fehler) throw new BlickFehler(/gesperrt/.test(dok?.fehler || '') ? 'Die Seite leitet auf eine Adresse weiter, die für Aufnahmen gesperrt ist (Heimnetz oder ein Projekt mit Passwort).' : 'Die Seite ließ sich nicht laden. Mit get_logs nachsehen, ob die App läuft.', 502);
    if (!/html|^image\/|^text\/|json|xml|pdf/.test(dok.typ)) throw new BlickFehler(`Unter dieser Adresse liegt keine Seite, sondern „${kurz(dok.typ || 'unbekannt', 60)}“.`, 415);
    erg.geladenMs = dauer;
    if (dauer === null) erg.hinweise.push('Die Seite meldet auch nach 15 Sekunden nicht, dass sie fertig geladen ist.');

    if (schritte.length) {
      erg.schritte = [];
      for (const [i, s] of schritte.entries()) {
        try { erg.schritte.push(await oder(schritt(seite, handy, s))); } catch (err) {
          if (v.zu || /abgestürzt/.test(err.message)) throw err;
          erg.schritte.push(`FEHLER bei Schritt ${i + 1}: ${kurz(err.message, 500)} Das Bild zeigt den Stand davor.`);
          break;
        }
      }
    }
    if (warten) await oder(schlaf(warten));

    if (ganz) await oder(inSeite(seite, blaettere, null, 12000).catch(() => {}));
    const m = await oder(inSeite(seite, messeSeite).catch((err) => { if (v.zu) throw err; return null; }));
    if (m) {
      erg.titel = kurz(m.titel, 200);
      if (m.adresse.split('#')[0] !== url.split('#')[0]) erg.gelandetAuf = adresse(m.adresse);
      if (handy) erg.ueberlauf = m.breite > m.sicht + 1 ? { inhaltPx: m.breite, bildschirmPx: m.sicht, elemente: m.zuBreit } : false;
      if (handy && !m.ansicht) erg.hinweise.push('Es fehlt <meta name="viewport" content="width=device-width, initial-scale=1">, darum ist am Handy alles winzig.');
    } else erg.hinweise.push('Die Seite antwortet nicht mehr, vielleicht hängt sie in einer Endlosschleife. Das Bild zeigt den letzten gezeichneten Stand, Titel und Überbreite sind nicht geprüft.');

    const sicht = handy ? [390, 844] : [1440, 900], hoehe = ganz && m ? Math.min(m.hoehe, handy ? 3600 : 4500) : sicht[1];
    const teile = Math.min(3, Math.ceil(hoehe / (handy ? 1200 : 1500)));
    const foto = hoehe > sicht[1] ? { captureBeyondViewport: true, clip: { x: 0, y: 0, width: sicht[0], height: hoehe, scale: 1 } } : {};
    const f = await oder(fotografiere(v, seite, { foto }));
    if (ganz && m && m.hoehe > hoehe) erg.hinweise.push(`Die Seite ist ${m.hoehe} px hoch, das Bild zeigt die ersten ${hoehe} px.`);
    if (f.schwer && m) erg.hinweise.push('Diese Seite rechnet viel. Auf dem Server ohne Grafikkarte läuft sie langsam, das sagt nichts über echte Geräte.');
    erg.bilder = await helfe(browser, verkleinere, { png: f.png, max: handy ? 1800 : 1280, ziel: 180000, teile: f.notbild ? 1 : teile });
    return erg;
  } catch (err) {
    browser.unsauber = true;
    throw err;
  } finally {
    Object.assign(erg, buch.liste());
    if (erg.konsole.some((t) => /WebSocket/i.test(t))) erg.hinweise.push('Eine Dauerverbindung (WebSocket) kam nicht zustande. Bei Aufnahmen kann das am Heimnetz oder am Passwortschutz liegen, get_logs zeigt mehr.');
    if (!erg.hinweise.length) delete erg.hinweise;
    ab(); buch.ab();
    await schliesseSeite(browser, seite);
  }
}

/** Alle gewünschten Geräte nacheinander. Fertige Ergebnisse landen sofort in `fertig`, falls später die Zeit ausgeht. */
export async function blicke(browser, app, schluessel, auftrag, fertig = []) {
  for (const geraet of auftrag.geraete) fertig.push(await einGeraet(browser, app, schluessel, geraet, auftrag));
  return fertig;
}
