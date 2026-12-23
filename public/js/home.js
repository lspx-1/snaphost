// Startseite: Schaufenster, Ordner, „Läuft bald ab“, lose Apps und Dock. Die Plätze im Raster rechnet verteile() aus.
import { $, $$, esc, icon, klein, ruhig, kurz, her, frist, online, zeit, jetzt, TAG, melde, mehrzahl } from './teile.js';
import { appKnopf, huelle, vorschau, hatBild, vorladen } from './symbole.js';
import { daten, alleOrdner, inOrdner, imDock, lose, ORDNER_ABGELAUFEN, optimistisch } from './zustand.js';
import { aendere } from './api.js';
import { ebenen } from './ebenen.js';

export const dockPlatz = () => klein() ? 4 : 6;
const spalten = () => innerWidth <= 700 ? 4 : innerWidth <= 1100 ? 8 : 12;

/* ---------- Plätze ---------- */
// Das Raster besteht aus Einheiten von 2 x 2 Plätzen. Muster je Breite: S Schaufenster (2 Einheiten), F Ordner,
// B „Läuft bald ab“, a = vier lose Apps. Ist das Muster zu Ende, folgen die übrigen Ordner, dann die Apps in Reihen.
const MUSTER = { 6: ['SsFaFB', 'aaFaFa'], 4: ['SsFF', 'BFaa', 'aaFF'], 2: ['Ss', 'FF', 'aa', 'FF', 'aa', 'BF', 'aa', 'FF', 'aa', 'FF', 'aa'] };

export function verteile(sp, { schau, bald, ordner, apps }) {
  const e = sp / 2, plaetze = { schau: null, bald: null, ordner: [], apps: [] };
  let of = 0, af = 0, b = bald, zeile = 0;
  const appLauf = [];                      // zusammenhängende App-Einheiten einer Zeile, werden reihenweise gefüllt
  const fuelle = () => {
    if (!appLauf.length) return;
    const von = appLauf[0], breit = appLauf.length * 2;
    for (let k = 0; k < breit * 2 && af < apps; k++, af++) plaetze.apps.push({ s: von * 2 + 1 + k % breit, z: zeile * 2 + 1 + Math.floor(k / breit) });
    appLauf.length = 0;
  };
  let s = 0;
  const weiter = () => { if (++s >= e) { fuelle(); s = 0; zeile++; } };
  const frei = () => apps - af - appLauf.length * 4;
  const lege = art => {
    if (art === 'F') { fuelle(); plaetze.ordner.push({ s: s * 2 + 1, z: zeile * 2 + 1 }); of++; }
    else if (art === 'B') { fuelle(); plaetze.bald = { s: s * 2 + 1, z: zeile * 2 + 1 }; b = false; }
    else appLauf.push(s);
    weiter();
  };
  const naechstes = wunsch => {
    const folge = wunsch === 'B' ? ['B', 'F', 'a'] : wunsch === 'F' ? ['F', 'B', 'a'] : ['a', 'F', 'B'];
    return folge.find(x => x === 'F' ? of < ordner : x === 'B' ? b : frei() >= 4);
  };
  aussen: for (const reihe of MUSTER[e]) for (const w of reihe) {
    if (w === 's') continue;
    if (w === 'S') { if (schau) { plaetze.schau = { s: 1, z: 1 }; s = 2; if (s >= e) { s = 0; zeile++; } continue; } }
    const x = naechstes(w === 'S' ? 'F' : w); if (!x) break aussen;
    lege(x);
  }
  while (of < ordner) lege('F');
  if (b) lege('B');
  // Rest: angefangene Zeile rechts auffüllen, danach volle Reihen
  if (af + appLauf.length * 4 < apps && s > 0) while (s > 0) { appLauf.push(s); weiter(); }
  fuelle();
  const ab = (zeile + (s > 0 ? 1 : 0)) * 2 + 1;
  for (let k = 0; af < apps; k++, af++) plaetze.apps.push({ s: 1 + k % sp, z: ab + Math.floor(k / sp) });
  return plaetze;
}

/* ---------- Kacheln ---------- */
function ordnerKachel(id, name) {
  const l = inOrdner(id), v = l.length > 9 ? l.slice(0, 8) : l;
  return `<div class="gross ordner" data-ordner="${esc(id)}"><div class="platte${l.length && l.length < 5 ? ' vier' + (l.length < 3 ? ' wenig' : '') : l.length && l.length < 7 ? ' wenig' : ''}" data-auf="${esc(id)}">${v.map(a => appKnopf(a, false).replace('<button ', '<button tabindex="-1" ')).join('')}${l.length > 9 ? `<span class="mehr" aria-hidden="true">${l.slice(8, 12).map(a => huelle(a)).join('')}</span>` : ''}${l.length ? '' : '<span class="leerordner">Noch leer</span>'}</div><button type="button" class="n" data-auf="${esc(id)}" aria-label="Ordner ${esc(name)} öffnen, ${mehrzahl(l.length, 'Projekt', 'Projekte')}"><b>${esc(name)}</b> <i>${l.length}</i></button></div>`;
}

let schauNr = 0;
const schau = () => {
  if (daten.tiles.recent === false) return []; // in den Einstellungen ausgeschaltet
  const l = daten.apps.filter(online).sort((a, b) => zeit(b.last_hit_at) - zeit(a.last_hit_at) || zeit(b.created_at) - zeit(a.created_at));
  const m = l.filter(hatBild); return (m.length >= 2 || l.length === m.length ? m : [...m, ...l.filter(a => !hatBild(a))]).slice(0, 4);
};
function schauFuss(a, n) {
  return `${huelle(a)}<div class="t"><strong>${esc(kurz(a))}</strong><small>${a.last_hit_at ? her(a.last_hit_at) + ' besucht' : 'noch nie besucht'}</small></div>${n > 1 ? `<button type="button" class="kl" data-blaettern aria-label="Nächstes Projekt" data-tip="Nächstes">${icon('weiter')}</button>` : ''}<button type="button" class="kl" data-kopie="${esc(a.url)}" aria-label="Link kopieren" data-tip="Link kopieren">${icon('kopie')}</button><a class="kl fest" href="${esc(a.url)}" target="_blank" rel="noopener" aria-label="Website öffnen" data-tip="Öffnen">${icon('auf')}</a>`;
}
const schauKachel = s => `<div class="gross"><div class="platte fenster" data-fenster="${esc(s.map(a => a.id).join())}"><button type="button" class="bildknopf" data-app="">${s.map(a => vorschau(a)).join('')}</button><div class="fuss"></div></div><span class="n">Zuletzt besucht</span></div>`;
function schauStand() {
  const p = $('[data-fenster]'), s = schau(); if (!p || !s.length) return;
  const n = schauNr % s.length, a = s[n], b = $('.bildknopf', p), f = $('.fuss', p), html = schauFuss(a, s.length);
  $$('.vb', b).forEach((x, i) => x.classList.toggle('an', i === n));
  b.dataset.app = a.id; b.setAttribute('aria-label', kurz(a) + ' ansehen');
  if (f._html !== html) { const fk = document.activeElement?.hasAttribute('data-blaettern') && f.contains(document.activeElement); f.innerHTML = f._html = html; if (fk) $('[data-blaettern]', f)?.focus(); }
  schaerfen($$('.vb', b)[n], a);
}
// Auf großen oder feinen Bildschirmen reicht das kleine Bild nicht: das gezeigte (und nur das) scharf nachladen
function schaerfen(vb, a) {
  if (!vb || !hatBild(a) || !a.preview.large || $('.gr', vb) || vb.clientWidth * devicePixelRatio < 560) return;
  (window.requestIdleCallback || setTimeout)(() => {
    if (!vb.isConnected || $('.gr', vb)) return;
    const i = new Image(); i.className = 'gr'; i.alt = ''; i.draggable = false; i.decoding = 'async'; i.src = a.preview.large; vb.append(i);
  });
}
export function blaettern() { schauNr++; schauStand(); }

const bald = () => daten.tiles.expiring === false ? [] : daten.apps.filter(a => online(a) && zeit(a.expires_at) > jetzt() && zeit(a.expires_at) - jetzt() < 7 * TAG).sort((a, b) => zeit(a.expires_at) - zeit(b.expires_at)).slice(0, 2);
const baldKachel = l => `<div class="gross"><div class="platte bald">${l.map(a => `<div><button type="button" class="app-z" data-app="${esc(a.id)}" aria-label="${esc(kurz(a))} ansehen">${huelle(a)}</button><span style="min-width:0"><strong>${esc(kurz(a))}</strong><small>${frist(a)}</small></span><button type="button" class="behalten" data-behalten="${esc(a.id)}" aria-label="${esc(kurz(a))} behalten">Behalten</button></div>`).join('')}</div><span class="n">Läuft bald ab</span></div>`;
export function behalte(a) {
  const alt = { expires_at: a.expires_at, ttl: a.ttl }, pfad = '/api/apps/' + encodeURIComponent(a.id);
  optimistisch(() => { a.expires_at = null; a.ttl = 'permanent'; }, () => aendere(pfad, { ttl: 'permanent' })).catch(() => {});
  melde(kurz(a) + ' bleibt dauerhaft online', 'Rückgängig', () => optimistisch(() => Object.assign(a, alt), () => aendere(pfad, { ttl: Math.max(1, Math.round((zeit(alt.expires_at) - jetzt()) / 6e4)) + 'm' })).catch(() => {}));
}

/* ---------- Zeichnen ---------- */
let zellen = new Map(), erstes = true;
const dockHtml = l => l.map(a => appKnopf(a, false).replace('class="mini"', 'class="app"')).join('');

export function zeichne({ bewegen = true } = {}) {
  const feld = $('#feld'), sp = spalten(), S = schau(), B = bald();
  const O = alleOrdner().map(o => [o.id, o.name]); if (inOrdner(ORDNER_ABGELAUFEN).length) O.push([ORDNER_ABGELAUFEN, 'Abgelaufen']);
  const A = lose(dockPlatz()), soll = [];
  const leer = !daten.apps.length && !O.length; feld.classList.toggle('leer', leer);
  if (leer) {
    soll.push({ k: 'leer', stil: '', html: `<div class="platte anfang">${huelle({ id: 'neu', title: '', subdomain: '', icon: { kind: 'glyph', glyph: 'hoch', bg: '#ffd034', fg: '#231b00' } })}<h2>Stell dein erstes Projekt online</h2><p>Zieh eine ZIP oder HTML Datei auf diese Seite oder wähl sie aus.</p><button type="button" class="kn fest" data-hochladen>Datei wählen</button></div>` });
  } else {
    const hatS = S.length > 0, einheiten = (hatS ? 2 : 0) + O.length + (B.length ? 1 : 0) + Math.ceil(A.length / 4), breit = Math.min(sp, Math.max(4, einheiten * 2));
    const cols = [4, 8, 12].find(x => x >= breit) || 12, p = verteile(cols, { schau: hatS, bald: B.length > 0, ordner: O.length, apps: A.length });
    // wirklich benutzte Spalten zählen, damit wenig Inhalt mittig steht
    const rechts = Math.max(4, ...[...p.ordner, p.bald].filter(Boolean).map(x => x.s + 1), ...p.apps.map(x => x.s));
    feld.style.setProperty('--spalten', rechts);
    const st = (x, b, h) => `grid-area:${x.z}/${x.s}/span ${h}/span ${b}`;
    if (hatS) soll.push({ k: 'schau', stil: st(p.schau, 4, 2), html: schauKachel(S) });
    O.forEach(([id, name], i) => soll.push({ k: 'o:' + name, stil: st(p.ordner[i], 2, 2), html: ordnerKachel(id, name) }));
    if (B.length) soll.push({ k: 'bald', stil: st(p.bald, 2, 2), html: baldKachel(B) });
    A.forEach((a, i) => soll.push({ k: a.id, stil: st(p.apps[i], 1, 1), html: appKnopf(a) }));
    // Reihenfolge im Dokument wie auf dem Bildschirm, für Tabulator und Vorlesehilfen
    const ort = x => { const [z, s] = x.stil.slice(10).split('/').map(parseFloat); return z * 100 + s; }; soll.sort((a, b) => ort(a) - ort(b));
  }

  const flip = bewegen && !erstes && !ruhig() && !ebenen.some(l => l.art !== 'ordner') && !document.hidden;
  const vorher = flip ? new Map([...zellen].map(([k, e]) => [k, e.getBoundingClientRect()])) : null;
  const fokus = document.activeElement, fk = fokus && feld.contains(fokus) ? { app: fokus.dataset.app, auf: fokus.dataset.auf } : null;
  const neu = new Map();
  let stelle = feld.firstChild;
  for (const c of soll) {
    let e = zellen.get(c.k); zellen.delete(c.k);
    if (!e) { e = document.createElement('div'); e.className = 'zelle'; e._neu = true; }
    if (e._html !== c.html) { e.innerHTML = e._html = c.html; }
    if (e._stil !== c.stil) e.style.cssText = e._stil = c.stil;
    if (e === stelle) stelle = stelle.nextSibling; else feld.insertBefore(e, stelle);
    neu.set(c.k, e);
  }
  zellen.forEach(e => e.remove()); zellen = neu;

  const dock = $('#dock .dock-apps'), dh = dockHtml(imDock(dockPlatz())); if (dock && dock._html !== dh) dock.innerHTML = dock._html = dh;
  schauStand();
  if (fk && !fokus.isConnected) (fk.app ? $(`#feld [data-app="${CSS.escape(fk.app)}"]`) : fk.auf ? $(`#feld button[data-auf="${CSS.escape(fk.auf)}"]`) : null)?.focus({ preventScroll: true });

  if (flip) {
    const lauf = [];
    neu.forEach((e, k) => { if ($('.gezogen', e)) { e._neu = false; return; } const n = e.getBoundingClientRect(), a = vorher.get(k); if (n.bottom < -50 || n.top > innerHeight + 50) return; if (e._neu) lauf.push([e, null]); else if (a && (Math.abs(a.x - n.x) > 1 || Math.abs(a.y - n.y) > 1)) lauf.push([e, a, n]); });
    for (const [e, a, n] of lauf) e.animate(a ? [{ transform: `translate(${a.x - n.x}px,${a.y - n.y}px)` }, { transform: 'none' }] : [{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'none' }], { duration: a ? 380 : 340, easing: 'cubic-bezier(.2,.9,.25,1.06)' });
  }
  neu.forEach(e => { e._neu = false; });
  if (erstes && daten.geladen) { erstes = false; eingang(); }
}

function eingang() {
  if (ruhig() || document.documentElement.dataset.ohneEingang) return;
  $$('#feld>*').forEach(x => {
    const r = x.getBoundingClientRect(); if (r.top > innerHeight) return;
    x.animate([{ opacity: 0, transform: 'scale(.82) translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 440, delay: r.x * .1 + r.y * .18, fill: 'backwards', easing: 'cubic-bezier(.2,.9,.25,1.15)' });
  });
  $('#dock').animate([{ transform: 'translate(-50%,120px)' }, { transform: 'translate(-50%,0)' }], { duration: 560, delay: 90, fill: 'backwards', easing: 'cubic-bezier(.2,.9,.25,1)' });
}

export function baueRahmen() {
  $('.logo i').innerHTML = icon('hoch');
  $('#suchfeld').innerHTML = icon('suche') + `<span>Suchen</span><kbd>${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Strg K'}</kbd>`;
  $('#aufraeumen').innerHTML = icon('besen') + '<span>Aufräumen</span>';
  $('#mehr').innerHTML = icon('mehr');
  $('#dock').innerHTML = `<div class="dock-apps"></div><hr><div class="dock-r"><button type="button" class="hoch" id="hoch" aria-label="Hochladen">${icon('hoch')}<span>Hochladen</span></button><div class="eimer" id="eimer" aria-hidden="true">${icon('eimer')}<span>Papierkorb</span></div></div>`;
  $('#abwurf-sym').innerHTML = huelle({ id: 'x', title: '', subdomain: '', icon: { kind: 'glyph', glyph: 'hoch', bg: '#ffd034', fg: '#231b00' } });
}

setInterval(() => { if (!ruhig() && !ebenen.length && !document.hidden && !$('.fenster:hover,.fenster:focus-within') && !document.body.matches('.zieht,.waehlt')) blaettern(); }, 7000);
// Die nächsten großen Bilder liegen schon bereit, wenn man auf ein Symbol zeigt oder tippt
let vt; for (const typ of ['pointerover', 'pointerdown', 'focusin']) document.addEventListener(typ, e => {
  const k = e.target.closest?.('[data-app]'); clearTimeout(vt); if (!k) return;
  const a = daten.apps.find(x => x.id === k.dataset.app); if (a) { if (typ === 'pointerdown') vorladen(a); else vt = setTimeout(vorladen, 90, a); }
}, { passive: true });
