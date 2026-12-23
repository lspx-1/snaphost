// Reiter „Aussehen“: Hintergrund für Hell und Dunkel aussuchen, eigene Bilder hochladen, abdunkeln, löschen.
import { q, qa, esc, zeichen, ruf, sende, melde, frage, wahl, schalter } from './werkzeug.js';
import { dunkel, jetzt, waehle, zeigDim, zeigSeite, uebernimm, vorholen } from './wand.js';
import { daten, lade, optimistisch } from './zustand.js';
import { aendere } from './api.js';

const GRUPPEN = [['oled', 'OLED', 'echtes Schwarz, nur im dunklen Modus'], ['snow', 'Schnee', ''], ['own', 'Deine Bilder', '']];
let liste = null, grenzen = { own: 20, bytes: 25 * 1024 * 1024 };
const seite = () => dunkel() ? 'dunkel' : 'hell';

/* ---------- eigenes Bild vorbereiten ---------- */
// Der Browser verkleinert: eine Fassung für den Bildschirm, eine fürs Handy, eine Kachel. Dabei fallen auch Ort und Kamera aus den Bilddaten weg.
async function istBild(datei) {
  const b = new Uint8Array(await datei.slice(0, 16).arrayBuffer()), t = String.fromCharCode(...b);
  return t.startsWith('\x89PNG') || (b[0] === 255 && b[1] === 216) || (t.startsWith('RIFF') && t.slice(8, 12) === 'WEBP') || (t.slice(4, 8) === 'ftyp' && /avi[fs]|mif1/.test(t.slice(8, 12)));
}
function male(bild, b, h, von, bis) { // Seitenverhältnis auf von…bis zuschneiden, dann so klein, dass b x h noch gefüllt wird
  const w0 = bild.width, h0 = bild.height, v = Math.min(bis, Math.max(von, w0 / h0));
  const sb = Math.min(w0, h0 * v), sh = Math.min(h0, w0 / v), z = Math.min(1, Math.max(b / sb, h / sh));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(sb * z)); c.height = Math.max(1, Math.round(sh * z));
  const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high';
  x.drawImage(bild, (w0 - sb) / 2, (h0 - sh) / 2, sb, sh, 0, 0, c.width, c.height);
  return c;
}
const alsDatei = async (c, guete) => {
  const f = t => new Promise(r => c.toBlob(r, t, guete)); let d = await f('image/webp');
  if (d?.type !== 'image/webp') d = await f('image/jpeg'); // Safari schreibt kein WebP
  if (!d) throw new Error('Das Bild ließ sich nicht umwandeln.'); return d;
};
export function messe(c) {
  const k = document.createElement('canvas'); k.width = k.height = 48; const x = k.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, 48, 48);
  const d = x.getImageData(0, 0, 48, 48).data, l = [], m = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) { l.push((.2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2]) / 255); for (let j = 0; j < 3; j++) m[j] += d[i + j]; }
  l.sort((a, b) => a - b);
  return { low: l[Math.floor(l.length * .1)].toFixed(3), high: l[Math.floor(l.length * .9)].toFixed(3), color: '#' + m.map(v => Math.round(v / l.length).toString(16).padStart(2, '0')).join('') };
}
async function bereite(datei) {
  if (datei.size > grenzen.bytes) throw new Error(`„${datei.name}“ ist zu groß (höchstens 25 MB).`);
  if (!await istBild(datei)) throw new Error(`„${datei.name}“ geht nicht. Nimm ein Bild als PNG, JPEG, WebP oder AVIF.`);
  let bild; try { bild = await createImageBitmap(datei); } catch { throw new Error(`„${datei.name}“ lässt sich nicht öffnen.`); }
  const gross = male(bild, 2560, 1440, 1.2, 2.4), hoch = male(bild, 1290, 2796, .42, .62), kachel = male(bild, 480, 300, 1.6, 1.6); bild.close();
  const f = new FormData();
  f.append('name', datei.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 60)); for (const [k, v] of Object.entries(messe(gross))) f.append(k, v);
  f.append('bild', await alsDatei(gross, .86), 'bild'); f.append('hoch', await alsDatei(hoch, .86), 'hoch'); f.append('kachel', await alsDatei(kachel, .82), 'kachel');
  return f;
}

/* ---------- Reiter ---------- */
export function aussehen(b, l) {
  b.innerHTML = `<h3>Aussehen</h3><p class="hin oben0">Hell und Dunkel haben je einen eigenen Hintergrund. Deine Wahl gilt am PC und auf dem Handy.</p>
    <div class="au-k">${wahl('au-seite', [['hell', 'Hell'], ['dunkel', 'Dunkel']], seite(), 'Hell oder dunkel')}<button type="button" class="kn klein fest" data-voll>${zeichen('schirm')} Im Vollbild durchblättern</button><button type="button" class="kn klein" data-neu>${zeichen('bild')} Eigenes Bild</button></div>
    <input type="file" id="au-datei" accept="image/png,image/jpeg,image/webp,image/avif" multiple hidden>
    <section class="au-g" aria-label="Kacheln auf der Startseite"><h4>Kacheln auf der Startseite</h4><div class="au-s">${schalter('au-recent', true, 'Zuletzt besucht')}${schalter('au-expiring', true, 'Läuft bald ab')}</div></section><div id="au-l" class="stapel"></div><p class="hin au-q"><a href="/bilder/quellen.html" target="_blank" rel="noopener">Bildquellen</a></p>`;
  qa('[name=au-seite]', b).forEach(x => { x.nextElementSibling.insertAdjacentHTML('afterbegin', zeichen(x.value === 'hell' ? 'sonne' : 'mond')); });
  const kasten = q('#au-l', b), wahlFeld = q('#au-datei', b); let laeuft = [];

  const kachel = w => {
    const an = jetzt().id === w.id, andere = jetzt(dunkel() ? 'hell' : 'dunkel').id === w.id;
    return `<div class="wk"><button type="button" data-w="${esc(w.id)}" aria-pressed="${an}"><span class="wk-b"${w.color ? ` style="--f:${esc(w.color)}"` : ''}>${w.thumb ? `<img src="${esc(w.thumb)}" alt="" loading="lazy" decoding="async" draggable="false">` : ''}${an ? `<span class="wk-m">${zeichen('haken')}</span>` : andere ? `<span class="wk-m andere" title="${dunkel() ? 'Im hellen Modus' : 'Im dunklen Modus'}">${zeichen(dunkel() ? 'sonne' : 'mond')}</span>` : ''}</span><span class="wk-n">${esc(w.name)}</span></button>${w.kind === 'own' ? `<button type="button" class="wk-x" data-weg="${esc(w.id)}" aria-label="${esc(w.name)} löschen">${zeichen('eimer')}</button>` : ''}</div>`;
  };
  const mal = () => {
    for (const k of ['recent', 'expiring']) q('#au-' + k, b).checked = daten.tiles?.[k] !== false;
    if (!liste || !b.isConnected || q('#au-dim:active', b)) return; // nicht unter dem Finger am Regler neu zeichnen
    const k = document.activeElement, fokus = k?.dataset?.w, amRegler = k?.id === 'au-dim', w = jetzt(), dim = w.dim || 0;
    const html = GRUPPEN.map(([k, titel, dazu]) => {
      const x = liste.filter(y => y.kind === k), own = k === 'own';
      return `<section class="au-g" aria-label="${titel}"><h4>${titel}${dazu ? `<small>${dazu}</small>` : own && x.length ? `<small>${x.length} von ${grenzen.own}</small>` : ''}</h4>${own && w.kind === 'own' ? `<div class="au-d"><label for="au-dim">Abdunkeln</label><input type="range" id="au-dim" min="0" max="80" value="${dim}"><output for="au-dim">${dim} %</output></div>` : ''}<div class="au-r">${x.map(kachel).join('')}${own ? laeuft.map(u => `<div class="wk laedt-hoch" data-lauf="${u.nr}"><span class="wk-b"><img src="${u.url}" alt=""><span class="wk-p" style="--p:${u.p}"><i></i></span></span><span class="wk-n">${esc(u.name)}</span></div>`).join('') + (x.length + laeuft.length < grenzen.own ? `<div class="wk wk-neu"><button type="button" data-neu><span class="wk-b">${zeichen('plus')}<span>Bild wählen<br>oder hierher ziehen</span></span></button></div>` : '') : ''}</div></section>`;
    }).join('');
    q(`[name=au-seite][value=${seite()}]`, b).checked = true;
    if (kasten._html === html) return; kasten.innerHTML = kasten._html = html;
    if (amRegler) q('#au-dim', b)?.focus({ preventScroll: true });
    if (fokus) q(`[data-w="${CSS.escape(fokus)}"]`, b)?.focus({ preventScroll: true });
  };
  const hole = async () => { const j = await ruf('/api/wallpapers'); liste = j.wallpapers; grenzen = j.limits; mal(); };
  const nimm = w => { waehle(w.modes.includes(seite()) ? seite() : w.modes[0], w); mal(); };

  async function hochladen(dateien) {
    const platz = grenzen.own - (liste || []).filter(w => w.kind === 'own').length - laeuft.length;
    if (dateien.length > platz) melde(platz > 0 ? `Es passen nur noch ${platz} Bilder dazu.` : `Mehr als ${grenzen.own} eigene Bilder gehen nicht. Lösch zuerst eins.`);
    const neu = dateien.slice(0, Math.max(0, platz)).map(d => ({ datei: d, name: d.name.replace(/\.[a-z0-9]+$/i, ''), nr: Math.random(), url: URL.createObjectURL(d), p: 0 })); if (!neu.length) return;
    laeuft.push(...neu); mal(); q('.laedt-hoch', b)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    let erstes = null;
    for (const u of neu) {
      try {
        const { fertig } = sende('/api/wallpapers', await bereite(u.datei), p => { u.p = p; q(`[data-lauf="${u.nr}"] .wk-p`, b)?.style.setProperty('--p', p); });
        const w = (await fertig).wallpaper; liste = [...(liste || []), w]; erstes ??= w;
      } catch (e) { melde(e.message); }
      laeuft = laeuft.filter(x => x !== u); URL.revokeObjectURL(u.url); mal();
    }
    if (erstes) nimm(erstes);
  }

  const voll = () => import('./blaettern.js');
  q('[data-voll]', b).addEventListener('pointerenter', () => voll().then(m => m.vorab()).catch(() => {}));
  b.addEventListener('pointerdown', e => { const w = liste?.find(x => x.id === e.target.closest('[data-w]')?.dataset.w); if (w) vorholen(w); });
  b.addEventListener('click', async e => {
    const t = e.target.closest('[data-w]'), weg = e.target.closest('[data-weg]');
    if (t) return nimm(liste.find(x => x.id === t.dataset.w));
    if (e.target.closest('[data-neu]')) return wahlFeld.click();
    if (e.target.closest('[data-voll]')) return voll().then(m => m.zeigBlaettern(), () => melde('Das Fenster ließ sich nicht laden. Lade die Seite neu.'));
    if (!weg) return;
    const w = liste.find(x => x.id === weg.dataset.weg), benutzt = [jetzt('hell').id, jetzt('dunkel').id].includes(w.id);
    if (!await frage({ titel: 'Bild löschen?', text: benutzt ? `„${w.name}“ ist gerade dein Hintergrund. Danach liegt dort wieder Schnee.` : `„${w.name}“ wird vom Server gelöscht.`, knopf: 'Löschen', rot: true })) return;
    try { const r = await ruf('/api/wallpapers/' + encodeURIComponent(w.id), 'DELETE'); liste = liste.filter(x => x !== w); uebernimm(r.current); mal(); lade().catch(() => {}); } catch (x) { melde(x.message); }
  });
  b.addEventListener('input', e => { if (e.target.id === 'au-dim') { e.stopPropagation(); zeigDim(+e.target.value); q('.au-d output', b).textContent = e.target.value + ' %'; } });
  b.addEventListener('change', e => {
    const kachelArt = /^au-(recent|expiring)$/.exec(e.target.id)?.[1], an = e.target.checked;
    if (kachelArt) optimistisch(() => { daten.tiles = { ...daten.tiles, [kachelArt]: an }; }, () => aendere('/api/home-settings', { tiles: { [kachelArt]: an } })).catch(() => {});
    if (e.target.name === 'au-seite') { zeigSeite(e.target.value); mal(); }
    if (e.target.id === 'au-dim') { const n = +e.target.value, w = liste.find(x => x.id === jetzt().id) || jetzt(); w.dims = { ...w.dims, [seite()]: n }; waehle(seite(), w, n); }
    if (e.target === wahlFeld) { hochladen([...wahlFeld.files]); wahlFeld.value = ''; }
  });
  l.zeichne = mal; l.nimm = (d, alle) => { hochladen(alle || [d]); }; l.nimmText = 'Loslassen für einen eigenen Hintergrund';
  mal(); hole().catch(e => { if (!liste) kasten.innerHTML = `<p class="hin">${esc(e.message)}</p>`; });
}
