// Einstieg: Daten laden, Startseite zeichnen, Klicks, Tasten und abgelegte Dateien verteilen.
import { $, $$, icon, esc, melde, kopiere, menue, menueWeg, menueOffen } from './teile.js';
import { daten, lade, ausSpeicher, vergiss, abonniere, app, ordner, wegwerfen, letzteZurueck, ORDNER_ABGELAUFEN } from './zustand.js';
import { ebenen, oberste, oben, schliesse, schliesseAlle } from './ebenen.js';
import { zeichne, baueRahmen, blaettern, behalte } from './home.js';
import { zeigOrdner, ordnerPunkte } from './ordner.js';
import { appMenue, schiebe, benenneUm } from './appmenue.js';
import { nachDemZiehen, ziehtGerade } from './ziehen.js';
import { waehltGerade, schalte, starteAuswahl, beendeAuswahl, gewaehlt, waehleAlle } from './auswahl.js';
import { sende } from './api.js';
import { zeigSuche } from './suche.js';
import { dunkel, wechsle, uebernimm, versteckeEigene, vorholen, jetzt as wandJetzt } from './wand.js';

/* Selten gebrauchte Fenster erst bei Bedarf laden, danach still vorholen */
const HOLE = {
  projekt: () => import('./projekt.js'), hochladen: () => import('./hochladen.js'), einstellungen: () => import('./einstellungen.js'),
  anmelden: () => import('./anmelden.js'), aufraeumen: () => import('./aufraeumen.js'), papierkorb: () => import('./papierkorb.js'),
  blaettern: () => import('./blaettern.js')
};
const mit = async (name, fn) => { let m; try { m = await HOLE[name](); } catch (e) { console.error(e); return melde('Das Fenster ließ sich nicht laden. Lade die Seite neu.'); } return fn(m); };

const symbolVon = id => () => { const o = oberste('ordner'), r = o ? o.el : document, s = CSS.escape(id); return $(`.app[data-app="${s}"] .huelle,.mini[data-app="${s}"] .huelle`, r) || (o ? null : $(`[data-ordner="${CSS.escape(app(id)?.status === 'expired' ? ORDNER_ABGELAUFEN : app(id)?.folderId || '')}"] .platte`)); };
export const zeigProjekt = (a, quelle) => mit('projekt', m => m.zeigProjekt(a, quelle || symbolVon(a.id)));
export const zeigHochladen = o => mit('hochladen', m => m.zeigHochladen(o || {}));
const zeigEinstellungen = t => mit('einstellungen', m => m.zeigEinstellungen(t));
addEventListener('snap:projekt', e => zeigProjekt(e.detail));
addEventListener('snap:hochladen', e => zeigHochladen(e.detail));
addEventListener('snap:ordnermenue', e => menue(ordnerPunkte(e.detail.o), e.detail.x, e.detail.y, { titel: e.detail.o.name }));

/* Zeichnen */
baueRahmen();
function alles() { nachDemZiehen(() => { zeichne(); for (const l of [...ebenen]) l.zeichne?.(); }); }
abonniere(art => { if (art === 'geladen') uebernimm(); }); // vor dem Zeichnen, damit offene Einstellungen schon die neue Wahl zeigen
abonniere(alles);
let bt, bw = innerWidth; addEventListener('resize', () => { clearTimeout(bt); bt = setTimeout(() => { if (bw !== innerWidth) { bw = innerWidth; zeichne({ bewegen: false }); } }, 90); });
setInterval(() => { if (!document.hidden && !ziehtGerade() && !ebenen.length) zeichne({ bewegen: false }); }, 60e3); // „vor 6 Min.“ bleibt richtig

// Der Hintergrund der anderen Seite kommt schon beim Zeigen auf Sonne oder Mond, sonst nie
$('#thema').addEventListener('pointerenter', () => vorholen(wandJetzt(dunkel() ? 'hell' : 'dunkel')));

function mehrMenue(k) {
  const r = k.getBoundingClientRect(); HOLE.blaettern().then(m => m.vorab()).catch(() => {}); // steht beim Antippen von „Hintergrund ändern“ schon bereit
  menue([
    { text: 'Apps auswählen', zeichen: 'wahl', tu: () => starteAuswahl() },
    { text: 'Papierkorb' + (daten.trashCount ? ` (${daten.trashCount})` : ''), zeichen: 'eimer', tu: () => mit('papierkorb', m => m.zeigPapierkorb()) },
    daten.canUndo && { text: 'Letzte Sortierung zurücknehmen', zeichen: 'undo', tu: letzteZurueck },
    { text: 'Nach Regeln sortieren', zeichen: 'ordner', tu: () => zeigEinstellungen('sortieren') },
    null,
    { text: 'Mit KI verbinden', zeichen: 'ki', tu: () => zeigEinstellungen('mcp') },
    { text: 'Einstellungen', zeichen: 'regler', tu: () => zeigEinstellungen() },
    { text: dunkel() ? 'Hell anzeigen' : 'Dunkel anzeigen', zeichen: dunkel() ? 'sonne' : 'mond', tu: wechsle },
    { text: 'Hintergrund ändern', zeichen: 'bild', tu: () => mit('blaettern', m => m.zeigBlaettern()) },
    null,
    { text: 'Abmelden', zeichen: 'raus', tu: async () => { try { await sende('/auth/logout'); } catch {} anmelden(); } }
  ], r.right - 260, r.bottom + 8);
}

/* Klicks */
document.addEventListener('click', e => {
  const t = e.target; if (menueOffen() && !t.closest('.menue')) { menueWeg(); e.preventDefault(); return; }
  const n = s => t.closest(s);
  const a = n('[data-app]');
  if (a && a.matches('.app,.mini')) {
    if (waehltGerade() || e.ctrlKey || e.metaKey || (e.shiftKey && waehltGerade())) { e.preventDefault(); return schalte(a.dataset.app, e.shiftKey, a); }
  }
  const k = n('[data-kopie]'); if (k) return kopiere(k.dataset.kopie, /^https?:/.test(k.dataset.kopie) ? 'Link kopiert' : 'Kopiert');
  if (n('[data-blaettern]')) return blaettern();
  const b = n('[data-behalten]'); if (b) { const x = app(b.dataset.behalten); return x && behalte(x); }
  if (a) { const x = app(a.dataset.app); return x && zeigProjekt(x, a.classList.contains('bildknopf') ? () => $('[data-fenster]') : a.classList.contains('app-z') ? () => $('.huelle', a) : undefined); }
  const o = n('[data-auf]'); if (o) return zeigOrdner(o.dataset.auf);
  if (n('[data-zu]:not(#meldung)') || t.classList.contains('schleier')) return schliesse();
  if (n('#hoch,[data-hochladen]')) return zeigHochladen({});
  if (n('#suchfeld')) return zeigSuche();
  if (n('#thema')) return wechsle();
  if (n('#aufraeumen')) return mit('aufraeumen', m => m.zeigAufraeumen());
  const m = n('#mehr'); if (m) { e.stopPropagation(); mehrMenue(m); }
});
document.addEventListener('contextmenu', e => {
  const t = e.target; if (t.closest('.menue')) return e.preventDefault();
  const x = t.closest('[data-app]'), o = t.closest('.ordner [data-auf]'), el = x || o; if (!el) return;
  e.preventDefault(); const r = el.getBoundingClientRect(), px = e.clientX || r.x + r.width / 2, py = e.clientY || r.y + r.height / 2;
  if (x) { const a = app(x.dataset.app); if (a) appMenue(a, px, py, { imDockTeil: !!x.closest('#dock') }); }
  else if (ordner(o.dataset.auf)) menue(ordnerPunkte(ordner(o.dataset.auf)), px, py, { titel: ordner(o.dataset.auf).name });
});

/* Tasten */
document.addEventListener('keydown', e => {
  if (ziehtGerade() || document.body.classList.contains('zugesperrt')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return void zeigSuche(); }
  if (e.key === 'Escape') { if (menueOffen()) menueWeg(true); else if (waehltGerade()) beendeAuswahl(); else if (ebenen.length) schliesse(); return; }
  const tippt = e.target.closest?.('input,select,textarea,[contenteditable]'); if (tippt) return;
  const auf = !ebenen.length || oberste('ordner');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && waehltGerade()) { e.preventDefault(); return waehleAlle($$('.app[data-app]', oben() === document.body ? $('#feld') : oben()).map(x => app(x.dataset.app)).filter(Boolean)); }
  const k = document.activeElement, a = auf && k?.matches?.('.app[data-app],.mini[data-app]') ? app(k.dataset.app) : null;
  if (e.altKey && a && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); return schiebe(a, e.key === 'ArrowLeft' ? -1 : 1, !!k.closest('#dock')); }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (auf && (e.key === 'Delete' || e.key === 'Backspace')) { const l = waehltGerade() ? gewaehlt() : a ? [a] : []; if (l.length) { e.preventDefault(); if (a) naechsterFokus(k); if (waehltGerade()) beendeAuswahl(); wegwerfen(l); } return; }
  if (e.key === 'F2') { if (a) { e.preventDefault(); benenneUm(a); } return; }
  if (e.key === ' ' && a && waehltGerade()) return; // Leertaste drückt den Knopf und wählt damit aus
  if (e.key === '/') { e.preventDefault(); return void zeigSuche(); }
  if (auf && !menueOffen() && e.key.length === 1 && /[\p{L}\p{N}$]/u.test(e.key)) { e.preventDefault(); return void zeigSuche(e.key); }
  if (/^Arrow/.test(e.key) && auf && !e.target.closest('.menue,[role=tablist],[role=toolbar]')) {
    const l = $$('[data-app],button[data-auf],#hoch,.kopf button', ebenen.length ? oben() : document).filter(x => x.offsetParent && !x.closest('[inert]')), m = x => { const r = x.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    if (!l.includes(k)) { if (k === document.body && l.length) { e.preventDefault(); $('#feld [data-app],#feld [data-auf]')?.focus(); } return; }
    e.preventDefault(); const [x, y] = m(k), q = e.key.slice(5), h = q === 'Left' || q === 'Right', v = q === 'Left' || q === 'Up' ? -1 : 1; let b, bd = 1e9;
    for (const z of l) { if (z === k) continue; const [c, d] = m(z), p = (h ? c - x : d - y) * v, s = Math.abs(h ? d - y : c - x); if (p < 6) continue; const w = p + s * 2.5; if (w < bd) { bd = w; b = z; } }
    b?.focus();
  }
});
const naechsterFokus = k => { const l = $$('[data-app]', k.closest('.o-feld,#feld,#dock')), n = l[l.indexOf(k) + 1] || l[l.indexOf(k) - 1], id = n?.dataset.app; if (id) setTimeout(() => $(`[data-app="${CSS.escape(id)}"].${n.classList[0]}`)?.focus()); };

/* Dateien vom Rechner ablegen */
const aw = $('#abwurf'), mitDatei = e => [...e.dataTransfer?.types || []].includes('Files'); let raus;
document.addEventListener('dragover', e => {
  if (!mitDatei(e) || document.body.classList.contains('zugesperrt')) return; e.preventDefault(); clearTimeout(raus); raus = setTimeout(() => { aw.hidden = true; $$('.ordner.ziel').forEach(x => x.classList.remove('ziel')); }, 260);
  if (oberste('upload')) { $('.ablage')?.classList.add('ueber'); return; }
  const p = oberste('projekt'); $('#abwurf-text').textContent = ebenen.at(-1)?.nimmText || (p && app(p.app) ? 'Loslassen für eine neue Version' : oberste('ordner') && ordner(oberste('ordner').ordner) ? `Loslassen für „${ordner(oberste('ordner').ordner).name}“` : 'Loslassen zum Hochladen');
  aw.hidden = false;
});
document.addEventListener('drop', e => {
  if (!mitDatei(e)) return; e.preventDefault(); aw.hidden = true; const datei = e.dataTransfer.files[0], l = ebenen.at(-1); $('.ablage')?.classList.remove('ueber');
  if (!datei || document.body.classList.contains('zugesperrt')) return;
  if (l?.nimm) return l.nimm(datei, [...e.dataTransfer.files]);
  const a = l?.art === 'projekt' && app(l.app), o = l?.art === 'ordner' ? ordner(l.ordner)?.name : undefined;
  zeigHochladen({ datei, ...(a ? { app: a } : {}), ...(o ? { ordner: o } : {}) });
});

/* Anmelden und Laden */
let beimAnmelden = null;
function leereSeite() { $('#feld').innerHTML = ''; const d = $('#dock .dock-apps'); if (d) d.innerHTML = d._html = ''; } // nach dem Abmelden bleibt nichts lesbar
function anmelden() {
  if (beimAnmelden) return beimAnmelden;
  schliesseAlle(); beendeAuswahl(); vergiss(); leereSeite(); versteckeEigene();
  return beimAnmelden = mit('anmelden', m => m.zeigAnmelden()).then(() => { beimAnmelden = null; return laden(); });
}
addEventListener('snap:abgemeldet', () => anmelden());
async function laden() {
  try { await lade(); uebernimm(); if (!daten.apps.length && !$('#feld>*')) zeichne(); document.body.classList.add('bereit'); }
  catch (e) { if (e.status === 401) return anmelden(); if (!daten.geladen) $('#feld').classList.add('leer'), $('#feld').innerHTML = `<div class="platte anfang"><h2>Gerade keine Verbindung</h2><p>${esc(e.message)}</p><button type="button" class="kn fest" id="nochmal">Noch einmal versuchen</button></div>`, $('#nochmal').onclick = () => { $('#feld').innerHTML = ''; laden(); }; else melde(e.message); }
}
if (ausSpeicher()) { document.documentElement.dataset.ohneEingang = '1'; zeichne(); }
await laden();

// Adresse beim Öffnen: #<subdomain>, alte Form #app/<id>, #aufraeumen, #papierkorb
function adresse() {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, '')); if (!h || !daten.geladen) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (h === 'aufraeumen') return mit('aufraeumen', m => m.zeigAufraeumen()); if (h === 'papierkorb') return mit('papierkorb', m => m.zeigPapierkorb());
  const a = app(h.replace(/^(app|apps|site)\//, '').split('/')[0]); if (a) zeigProjekt(a);
}
adresse(); addEventListener('hashchange', adresse);

// Änderungen von außen (AI-Agent, anderes Gerät) erscheinen von allein
const frisch = () => { if (!document.hidden && !ziehtGerade() && !beimAnmelden) lade().catch(() => {}); };
addEventListener('focus', frisch); document.addEventListener('visibilitychange', frisch); setInterval(frisch, 5e3);

(window.requestIdleCallback || (f => setTimeout(f, 600)))(() => { for (const n of ['projekt', 'hochladen', 'aufraeumen']) HOLE[n]().catch(() => {}); });
