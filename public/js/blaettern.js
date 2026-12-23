// Hintergründe im Vollbild durchblättern. Die Startseite bleibt stehen, nur das Bild dahinter läuft mit dem Finger mit.
//
// zeigBlaettern()  startet beim aktuellen Bild. Gespeichert wird erst mit „Nehmen“ (waehle), Kreuz, Esc und Zurück ändern nichts.
// vorab()          Liste schon holen, wenn das Menü aufgeht
//
// pos ist die Stelle in Bildern (2.4 = zwischen Bild 2 und 3), ziel das Bild, auf dem es einrastet. Beim Ziehen setzt pos die Lage
// direkt, beim Einrasten läuft eine Feder als fertige Animation, damit ein Farbwechsel unterwegs nicht ruckelt.
import { $, q, esc, zeichen, ruf, melde, ruhig } from './werkzeug.js';
import { menueOffen } from './teile.js';
import { ebenen, lege, schliesse } from './ebenen.js';
import { beendeAuswahl } from './auswahl.js';
import { dunkel, jetzt, waehle, vorholen, passendesDim, rechne, probiere, probeEnde } from './wand.js';

const FEDER = .015, SCHWUNG = .25; // Federstärke je ms, ab so vielen px je ms zählt das Loslassen als Schwung
const lage = (d, v, t) => (d + (v + FEDER * d) * t) * Math.exp(-FEDER * t);
const grenze = (x, a, b) => Math.min(b, Math.max(a, x));

let geholt = null;
export function vorab() { const p = geholt = ruf('/api/wallpapers'); p.catch(() => {}).then(() => setTimeout(() => { if (geholt === p) geholt = null; }, 1e4)); } // danach lieber frisch

let holt = false;
export async function zeigBlaettern() {
  if (holt) return; holt = true; beendeAuswahl(); // die Auswahlleiste läge sonst über unserer
  const unter = ebenen.at(-1); let liste, gesagt = false, uhr = setTimeout(function sag() { gesagt = true; melde('Hintergründe werden geladen …'); uhr = setTimeout(sag, 2400); }, 300);
  try { const p = geholt || ruf('/api/wallpapers'); geholt = null; liste = (await p).wallpapers; } catch (e) { if (e.status !== 401) melde(e.message); return; } finally { holt = false; clearTimeout(uhr); }
  if (gesagt) $('#meldung').dataset.zu = '';
  if (ebenen.at(-1) !== unter || menueOffen() || document.body.matches('.zugesperrt,.blaettert') || !liste.length) return; // inzwischen ging etwas anderes auf
  if (unter) schliesse();
  liste = ['oled', 'snow', 'own'].flatMap(k => liste.filter(w => w.kind === k));
  oeffneMit(liste);
}

function oeffneMit(liste) {
  const seite = () => dunkel() ? 'dunkel' : 'hell', anfang = seite(), letztes = liste.length - 1;
  const modus = w => w.modes.includes(anfang) ? anfang : w.modes[0];
  const el = document.createElement('div'), home = $('#home'), wand = $('.wand'), band = document.createElement('div');
  el.className = 'ebene bl'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Hintergrund durchblättern');
  el.innerHTML = `<button type="button" class="bl-p auf-bild" data-geh="-1" tabindex="-1" aria-label="Vorheriger Hintergrund">${zeichen('zurueck')}</button><button type="button" class="bl-p r auf-bild" data-geh="1" tabindex="-1" aria-label="Nächster Hintergrund">${zeichen('weiter')}</button>
    <div class="bl-l auf-bild"><div class="bl-n" role="status"><b></b><div><i class="bl-d" aria-hidden="true"><i></i></i><small></small></div></div>
    <button type="button" class="kn" data-apps></button><button type="button" class="kn" data-alle>${zeichen('raster')}<span>Alle</span></button><button type="button" class="kn" data-nimm></button><button type="button" class="zu" data-zu aria-label="Schließen, nichts ändern">${zeichen('zu')}</button></div>`;
  band.className = 'bl-b';
  const leiste = q('.bl-l', el), marke = q('.bl-d i', el), abstand = Math.min(9, 116 / liste.length); q('.bl-d', el).style.cssText = `--d:${abstand}px;--z:${liste.length}`;

  let pos = Math.max(0, liste.findIndex(w => w.id === jetzt().id)), ziel = pos, nr = pos, lauf = null, griff = null, stumm = 0, zu = false;

  /* ---------- Bilder: nur die Nachbarn sind da, das große liegt über der unscharfen Kachel ---------- */
  const tafeln = new Map(); let runde = 0, warte;
  function tafel(n) {
    if (tafeln.has(n)) return tafeln.get(n);
    // vor dem ersten und nach dem letzten liegt dasselbe Bild gespiegelt: beim Federn am Rand geht es ohne Naht weiter
    const w = liste[grenze(n, 0, letztes)], m = modus(w), c = rechne({ ...w, dim: passendesDim(w, m) }, m), t = document.createElement('i');
    t.className = n < 0 || n > letztes ? 'bl-t rand' : 'bl-t'; t.style.cssText = `--n:${n};--dim:${c.dim};--grund:${c.grund}`; if (w.thumb) t.innerHTML = `<img class="un" src="${esc(w.thumb)}" alt="" draggable="false">`;
    band.append(t); tafeln.set(n, t); return t;
  }
  function gross(n) {
    const w = liste[grenze(n, 0, letztes)]; if (!w.wide || n < -1 || n > letztes + 1) return Promise.resolve();
    const t = tafel(n); if (t.fertig) return t.fertig;
    const p = document.createElement('picture'); p.innerHTML = `<source media="(orientation:portrait)" srcset="${esc(w.tall || w.wide)}"><img class="gr" src="${esc(w.wide)}" alt="" draggable="false"${n === ziel ? ' fetchpriority="high"' : ''}>`; t.append(p);
    return t.fertig = q('img', p).decode().then(() => { p.classList.add('da'); setTimeout(() => q('.un', t)?.remove(), 400); }, () => { p.remove(); t.fertig = null; }); // klappt es nicht, beim nächsten Vorbeikommen noch einmal
  }
  function stopp(t) { const g = q('.gr', t); if (g && !g.complete) { g.previousSibling.remove(); g.removeAttribute('src'); } } // bricht das Laden ab, damit auf langsamer Leitung das Speichern nicht wartet
  // Die großen kommen erst, wenn das Ziel kurz gleich bleibt: wer schnell durchrauscht, lädt nur Kacheln
  function pflege() {
    const r = ++runde, a = Math.min(Math.round(ort()), ziel) - 2, b = Math.max(Math.round(ort()), ziel) + 2;
    for (const [n, t] of tafeln) if (n < a || n > b) { stopp(t); t.remove(); tafeln.delete(n); }
    for (let n = Math.max(-1, a); n <= Math.min(letztes + 1, b); n++) tafel(n);
    clearTimeout(warte); warte = setTimeout(async () => {
      await Promise.all([ziel, ziel + 1, ziel - 1].map(gross));
      if (r === runde && !zu) { gross(ziel + 2); gross(ziel - 2); }
    }, 120);
  }
  const zeigBand = () => { if (!zu) { wand.classList.add('voll'); band.classList.add('da'); } };

  /* ---------- Lage ---------- */
  const formen = [[band, p => `translate3d(${-p * 100}%,0,0)`], [marke, p => `translateX(${grenze(p, 0, letztes) * abstand}px)`]];
  const ort = () => lauf ? ziel + lage(lauf.d, lauf.v, +lauf.a[0].currentTime || 0) : pos;
  const setz = p => { for (const [e, f] of formen) e.style.transform = f(p); };
  // Name, Schrift und Hell/Dunkel wechseln, sobald das neue Bild den größeren Teil zeigt. Ein kleiner Spielraum verhindert Hin und Her genau in der Mitte.
  function farbe(p) {
    const n = grenze(Math.round(p), 0, letztes); if (zu || n === nr || Math.abs(p - nr) < .54) return;
    nr = n; zeigBand(); probiere(liste[nr], modus(liste[nr])); beschrifte();
  }
  function halte() { if (!lauf) return; pos = ort(); const a = lauf.a; lauf = null; a.forEach(x => x.cancel()); setz(pos); }
  function rolle(n, v = 0) {
    halte(); ziel = n; pflege(); const d = pos - n;
    if (d * v < 0) v = -Math.sign(d) * Math.min(Math.abs(v), FEDER * Math.abs(d)); // nie über das Ziel hinaus
    if (!d && !v) return;
    if (v || Math.abs(d) > .001) zeigBand();
    if (ruhig()) { pos = n; setz(n); farbe(n); pflege(); band.animate([{ opacity: .4 }, { opacity: 1 }], 160); return; }
    const reihe = [pos]; let t = 0; do { t += 10; reihe.push(n + lage(d, v, t)); } while (t < 1400 && (t < 60 || Math.abs(reihe.at(-1) - n) > .0004)); reihe.push(n);
    setz(n); pos = n;
    const eigen = lauf = { d, v, a: formen.map(([e, f]) => e.animate(reihe.map(p => ({ transform: f(p) })), t + 10)) };
    lauf.a[0].onfinish = () => { if (lauf === eigen) { lauf = null; farbe(n); pflege(); } };
    (function takt() { if (lauf !== eigen || zu) return; farbe(ort()); requestAnimationFrame(takt); })();
  }
  function geh(r) { const n = grenze(ziel + r, 0, letztes); rolle(n, n === ziel && !lauf && !ruhig() ? r * .0014 : 0); } // am Ende nur ein kleiner Stups

  /* ---------- Ziehen mit Maus und Finger. Senkrecht scrollt am Handy weiter die Startseite (touch-action). ---------- */
  const runter = e => {
    if (griff || e.button || !e.isPrimary) return;
    griff = { id: e.pointerId, x: e.clientX, y: e.clientY, war: lauf ? Math.sign(ziel - ort()) : 0, spur: [] };
    if (lauf && !e.target.closest('button')) { halte(); griff.fest = true; }
  };
  const zieh = e => {
    const g = griff; if (e.pointerId !== g?.id) return;
    if (!g.an) {
      const dx = e.clientX - g.x, dy = e.clientY - g.y; if (Math.hypot(dx, dy) < 6) return;
      if (Math.abs(dy) > Math.abs(dx)) { if (e.pointerType !== 'mouse') lass(); return; }
      halte(); zeigBand(); Object.assign(g, { an: true, x: g.x + grenze(dx, -6, 6), von: pos, b: innerWidth }); document.body.classList.add('bl-zieht');
      try { (el.contains(e.target) ? leiste : home).setPointerCapture(g.id); } catch {}
    }
    g.spur.push([e.timeStamp, e.clientX]); while (g.spur.length > 2 && e.timeStamp - g.spur[0][0] > 90) g.spur.shift();
    let p = g.von - (e.clientX - g.x) / g.b; const ueber = p < 0 ? p : p > letztes ? p - letztes : 0;
    if (ueber) p += Math.sign(ueber) * (1 - 1 / (Math.abs(ueber) * .55 + 1)) - ueber; // am Rand federnd
    pos = p; setz(p); farbe(p);
  };
  const lass = e => {
    const g = griff; if (!g || (e && e.pointerId !== g.id)) return; griff = null; document.body.classList.remove('bl-zieht');
    if (!g.an) { if (g.fest) rolle(grenze(Math.round(pos), 0, letztes)); return; }
    stumm = performance.now();
    const [t0, x0] = g.spur[0], [t1, x1] = g.spur.at(-1), v = e?.type === 'pointerup' && e.timeStamp - t1 < 60 && t1 > t0 ? (x0 - x1) / (t1 - t0) : 0, r = Math.abs(v) > SCHWUNG ? Math.sign(v) : 0;
    // Wer schnell mehrmals wischt, fängt das Bild unterwegs ab: dann zählt der Schwung ab dem Bild, zu dem es schon lief
    const n = !r ? Math.round(pos) : r === g.war ? ziel + r : r > 0 ? Math.floor(pos) + 1 : Math.ceil(pos) - 1;
    rolle(grenze(n, 0, letztes), v / g.b);
  };

  /* ---------- Mausrad und Trackpad: ein Schwung, ein Bild. Der Nachlauf des Trackpads zählt nicht. ---------- */
  const rad = { t: 0, summe: 0, zuletzt: 0, mittel: 0, sperre: 0 };
  const drehe = e => {
    if (e.ctrlKey || ebenen.at(-1) !== l) return; e.preventDefault(); if (griff?.an) return;
    const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode ? 40 : 1), t = e.timeStamp, raste = Math.abs(d) >= 100 && Math.abs(e.wheelDelta) % 120 === 0;
    if (t - rad.t > 170 || d * rad.zuletzt < 0) { rad.summe = 0; rad.sperre = 0; rad.mittel = Math.abs(d); }
    else if (rad.sperre && t - rad.sperre > (raste ? 420 : 320) && (raste || Math.abs(d) > rad.mittel * 1.6 + 6)) { rad.summe = 0; rad.sperre = 0; }
    rad.t = t; rad.zuletzt = d; rad.mittel += (Math.abs(d) - rad.mittel) * .35; if (rad.sperre) return; // gleitendes Mittel: der Nachlauf zappelt
    rad.summe += d; if (Math.abs(rad.summe) > 24) { rad.sperre = t; geh(Math.sign(rad.summe)); }
  };

  const taste = e => {
    if (ebenen.at(-1) !== l) return; const k = e.key;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'k' || k === '/') { e.preventDefault(); e.stopPropagation(); return; } // die Suche bleibt solange zu
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === 'ArrowLeft' || k === 'ArrowRight') { if (!e.repeat || Math.abs(ziel - ort()) < .35) geh(k === 'ArrowLeft' ? -1 : 1); }
    else if (k === 'ArrowUp' || k === 'ArrowDown') home.scrollBy({ top: k === 'ArrowUp' ? -120 : 120, behavior: ruhig() ? 'auto' : 'smooth' });
    else if (k === 'Enter' && e.repeat) {} // noch gehalten vom Öffnen
    else if (k === 'Enter' && !document.activeElement.closest?.('.bl button')) nimm();
    else return;
    e.preventDefault(); e.stopPropagation();
  };

  /* ---------- Leiste ---------- */
  const gewaehlt = w => modus(w) === seite() && jetzt().id === w.id;
  const schreib = (e, html) => { if (e._html !== html) e.innerHTML = e._html = html; };
  function beschrifte() {
    const w = liste[nr], an = gewaehlt(w), n = q('[data-nimm]', el), ohne = document.body.classList.contains('ohne-apps');
    q('b', el).textContent = w.name; q('small', el).textContent = `${nr + 1} von ${liste.length}`;
    schreib(n, an ? zeichen('haken') + '<span>Gewählt</span>' : '<span>Nehmen</span>'); n.classList.toggle('gelb', !an);
    n.setAttribute('aria-label', an ? `${w.name} ist schon dein Hintergrund, fertig` : `${w.name} nehmen`);
    schreib(q('[data-apps]', el), zeichen(ohne ? 'auge' : 'augezu') + `<span>${ohne ? 'Apps zeigen' : 'Apps ausblenden'}</span>`);
    q('[data-geh="-1"]', el).setAttribute('aria-disabled', nr === 0); q('[data-geh="1"]', el).setAttribute('aria-disabled', nr === letztes);
  }
  const nimm = () => { if (lauf) nr = ziel; const w = liste[nr]; /* unterwegs zählt das Bild, auf das es zuläuft */ if (!gewaehlt(w)) waehle(modus(w), w); schliesse(); };
  el.addEventListener('click', async e => {
    const n = s => e.target.closest(s), g = n('[data-geh]');
    if (g) geh(+g.dataset.geh);
    if (n('[data-apps]')) { document.body.classList.toggle('ohne-apps'); beschrifte(); }
    if (n('[data-nimm]')) nimm();
    if (n('[data-alle]')) { schliesse(); try { (await import('./einstellungen.js')).zeigEinstellungen('aussehen'); } catch { melde('Das Fenster ließ sich nicht laden. Lade die Seite neu.'); } }
  });

  /* ---------- Auf und zu ---------- */
  const aus = new AbortController(), an = (z, typ, fn, o) => z.addEventListener(typ, fn, { signal: aus.signal, ...o });
  for (const z of [home, leiste]) an(z, 'pointerdown', runter);
  for (const z of [home, el]) an(z, 'mousedown', e => e.preventDefault()); // der Fokus bleibt in der Leiste
  an(el, 'pointerdown', e => { if (e.pointerType === 'mouse') q('[data-nimm]', el).focus({ preventScroll: true }); }); // nach einem Klick nimmt Enter
  for (const z of [home, leiste]) an(z, 'touchmove', e => { if (griff?.an && e.cancelable) e.preventDefault(); }, { passive: false }); // sonst schluckt Chrome den ersten Tipp nach dem Wisch
  an(window, 'pointermove', zieh); an(window, 'pointerup', lass); an(window, 'pointercancel', lass); an(window, 'blur', () => lass());
  an(window, 'click', e => { if (performance.now() - stumm < 80) { e.preventDefault(); e.stopPropagation(); } }, { capture: true });
  an(window, 'wheel', drehe, { passive: false }); an(window, 'keydown', taste, { capture: true });

  const l = lege({
    el, art: 'blaettern', frei: true, zeichne: beschrifte,
    nimm: datei => { schliesse(); dispatchEvent(new CustomEvent('snap:hochladen', { detail: { datei } })); },
    raus(sofort) { // darunter liegt sofort wieder der gültige Hintergrund, das Band blendet darüber aus
      zu = true; lauf = null; clearTimeout(warte); for (const [n, t] of tafeln) if (n !== nr) stopp(t);
      aus.abort(); wand.classList.remove('voll'); home.removeAttribute('tabindex'); probeEnde();
      document.body.offsetWidth; document.body.classList.remove('blaettert', 'ohne-apps', 'bl-zieht'); // erst springen die Farben um, dann gelten die Übergänge wieder
      if (sofort) return band.remove();
      Promise.race([vorholen(jetzt()), new Promise(r => setTimeout(r, 900))]).then(() => band.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ruhig() ? 1 : 340, easing: 'cubic-bezier(.1,.6,.3,1)', fill: 'forwards' }).finished).catch(() => {}).then(() => band.remove());
      return ruhig() ? null : el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, fill: 'forwards' }).finished;
    }
  });
  home.tabIndex = -1; document.body.classList.add('blaettert');
  setz(pos); wand.append(band); gross(pos).then(zeigBand); pflege();
  probiere(liste[pos], modus(liste[pos])); beschrifte();
  q('[data-nimm]', el).focus({ preventScroll: true });
  if (!ruhig()) leiste.animate([{ opacity: 0, translate: '0 26px' }, { opacity: 1, translate: '0 0' }], { duration: 380, easing: 'cubic-bezier(.2,.9,.25,1)' });
}
