// Reiter „Sortieren“: Regeln (Ordner und Wörter), Wünsche in Worten für die KI, Vorschau und „Jetzt sortieren“.
// Gespeichert wird sofort. Die Vorschau rechnet der Server, damit sie genau das zeigt, was der Knopf dann tut.
import { q, qa, esc, zeichen, ruf, melde, kurz, eingabe } from './werkzeug.js';
import { menue, mehrzahl } from './teile.js';
import { huelle } from './symbole.js';
import { app, ordner, alleOrdner, optimistisch } from './zustand.js';

const gleich = (a, b) => a.toLocaleLowerCase('de') === b.toLocaleLowerCase('de');
const projekte = n => mehrzahl(n, 'Projekt', 'Projekte');

export function sortieren(b, l) {
  b.innerHTML = `<h3>Sortieren</h3><p class="hin oben0">Neue Projekte landen nach diesen Regeln von selbst im richtigen Ordner. Was du selbst irgendwo hinziehst, bleibt dort.</p>
    <div class="so-l" role="list" aria-label="Regeln"></div>
    <div class="so-n"><button type="button" class="kn klein" data-neu aria-haspopup="menu">${zeichen('plus')} Regel</button><p class="hin">Wörter mit Komma trennen, „spiel“ findet auch „Rennspiele“. Gesucht wird in Name, Adresse und Seitentitel. Passen mehrere Regeln, zählt die oberste.</p></div>
    <div class="fg"><label for="so-w">Wünsche in Worten</label><textarea class="feldein so-w" id="so-w" maxlength="2000" rows="3" placeholder="Jam-Spiele immer nach Spiele, Tests nicht ins Dock" aria-describedby="so-wh"></textarea><p class="hin" id="so-wh">Das liest deine KI, bevor sie sortiert.</p></div>
    <h3 class="so-k">Vorschau <button type="button" class="kn klein fest" data-los disabled>Jetzt sortieren</button></h3><div class="so-v" aria-live="polite"><p class="hin">Wird geladen</p></div>`;
  const liste = q('.so-l', b), vor = q('.so-v', b), los = q('[data-los]', b), wunsch = q('#so-w', b);
  let regeln = [], neu = null, wuensche = '', kette = Promise.resolve(), nr = 0, uhr; // neu: Ordner einer Regel, die noch keine Wörter hat

  const zeile = (r, i) => `<div class="so-r" role="listitem" data-r="${esc(r.folder)}"><strong>${zeichen('ordner')}<span>${esc(r.folder)}</span></strong>
      <input class="feldein" value="${esc(r.words.join(', '))}" placeholder="jam, game, spiel" aria-label="Wörter für ${esc(r.folder)}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="2000">
      <button type="button" class="zu" data-hoch aria-label="Regel ${esc(r.folder)} nach oben" data-tip="Nach oben" ${i > 0 && r.words.length ? '' : 'disabled'}>${zeichen('hoch')}</button><button type="button" class="zu" data-weg aria-label="Regel ${esc(r.folder)} löschen" data-tip="Regel löschen">${zeichen('eimer')}</button>
      ${r.paused ? '<p class="hin">Ruht, weil du den Ordner gelöscht hast. <button type="button" data-wieder>Wieder benutzen</button></p>' : ''}</div>`;
  const mal = () => {
    const alle = neu ? [...regeln, { folder: neu, words: [] }] : regeln;
    const html = alle.map(zeile).join('') || '<p class="hin so-leer">Noch keine Regel. Leg zum Beispiel fest, dass alles mit „jam“ im Ordner Spiele landet.</p>';
    if (liste._html !== html) liste.innerHTML = liste._html = html;
    if (document.activeElement !== wunsch) wunsch.value = wuensche;
  };
  const feld = name => q('input', qa('.so-r', liste).find(z => z.dataset.r === name) || b);

  const reihe = (id, name, dazu, frisch) => { const a = app(id); return a ? `<div class="so-a">${huelle(a)}<div><strong>${esc(kurz(a))}</strong><small>${dazu}</small></div>${frisch ? '<em>neu</em>' : ''}</div>` : ''; };
  const malVorschau = v => {
    const n = v.moved.length, k = v.keptInPlace.length;
    los.disabled = !n;
    vor.innerHTML = `<p class="hin">${n ? `${projekte(n)} ${n === 1 ? 'zieht' : 'ziehen'} von der Startseite in ${n === 1 ? 'einen Ordner' : 'Ordner'}.` : 'Gerade gibt es nichts zu verschieben.'}${k ? ` ${projekte(k)} hast du selbst auf die Startseite gelegt, ${k === 1 ? 'es bleibt' : 'sie bleiben'} dort.` : ''}</p>
      ${n ? `<div class="so-g">${v.moved.map(m => reihe(m.id, m.title, `nach ${esc(m.folder)}, wegen „${esc(m.word)}“`, m.new)).join('')}</div>` : ''}
      ${v.left.length ? `<details class="mehr-i"><summary>${projekte(v.left.length)} ohne passende Regel</summary><div class="so-g">${v.left.map(m => reihe(m.id, m.title, esc(m.pageTitle || m.app), m.new)).join('')}</div></details>` : ''}`;
  };
  const lies = async () => {
    const n = ++nr;
    try {
      const [r, v] = await Promise.all([ruf('/api/sort-rules'), ruf('/api/sort-home', 'POST', { dry_run: true })]);
      if (n !== nr || !b.isConnected) return;
      const auf = q('details', vor)?.open; malVorschau(v); if (auf && q('details', vor)) q('details', vor).open = true;
      if (liste.contains(document.activeElement) && document.activeElement.matches('input')) return; // nicht unter den Fingern neu zeichnen
      regeln = r.rules; wuensche = r.wishes; if (neu && regeln.some(x => gleich(x.folder, neu))) neu = null; mal();
    } catch (e) { if (n === nr && b.isConnected) { los.disabled = true; vor.innerHTML = `<p class="hin">${esc(e.message)}</p>`; } }
  };
  /** Nacheinander speichern. Der Knopf „Jetzt sortieren“ wartet darauf. */
  const speichere = daten => kette = kette.then(async () => {
    try { const r = await ruf('/api/sort-rules', 'PATCH', daten); regeln = r.rules; wuensche = r.wishes; if (neu && regeln.some(x => gleich(x.folder, neu))) neu = null; return true; }
    catch (e) { melde(e.message); return false; }
  }).then(async ok => { const k = document.activeElement, name = ok && liste.contains(k) && k.closest('.so-r')?.dataset.r, art = k?.matches?.('input') ? 'input' : k?.matches?.('[data-hoch]') ? '[data-hoch]' : null; if (ok && art !== 'input') { mal(); if (name && art) qa('.so-r', liste).find(z => z.dataset.r === name)?.querySelector(art)?.focus(); } await lies(); return ok; });

  const lege = name => {
    const da = regeln.find(r => gleich(r.folder, name)); if (!da) { neu = name; mal(); }
    feld(da ? da.folder : name)?.focus();
  };
  b.addEventListener('click', async e => {
    const t = e.target, z = t.closest('.so-r'), name = z?.dataset.r, k = t.closest('[data-neu]');
    if (k) {
      e.stopPropagation(); const r = k.getBoundingClientRect();
      return menue([{ text: 'Neuer Ordner', zeichen: 'ordnerplus', tu: async () => { const n = await eingabe({ titel: 'Regel für neuen Ordner', label: 'Name des Ordners', knopf: 'Weiter', laenge: 40 }); if (n) setTimeout(() => lege(ordner(n)?.name || n), 60); } }, null,
        ...alleOrdner().map(o => ({ text: o.name, zeichen: 'ordner', an: regeln.some(x => gleich(x.folder, o.name)), tu: () => lege(o.name) }))], r.x, r.bottom + 6, { titel: 'Regel für Ordner' });
    }
    if (t.closest('[data-weg]')) {
      if (neu === name && !regeln.some(r => r.folder === name)) { neu = null; mal(); return q('[data-neu]', b).focus(); }
      const alt = regeln.find(r => r.folder === name), folge = regeln.map(r => r.folder);
      if (await speichere({ rules: [{ folder: name, words: [] }] })) { q('[data-neu]', b)?.focus({ preventScroll: true }); melde(`Regel für „${name}“ gelöscht`, 'Rückgängig', () => speichere({ rules: [alt], order: folge.filter(f => f === name || regeln.some(r => r.folder === f)) })); }
    }
    if (t.closest('[data-hoch]')) { const f = regeln.map(r => r.folder), i = f.indexOf(name); if (i > 0) { [f[i - 1], f[i]] = [f[i], f[i - 1]]; speichere({ order: f }); } }
    if (t.closest('[data-wieder]')) speichere({ rules: [{ folder: name, words: regeln.find(r => r.folder === name).words }] });
    if (t.closest('[data-los]')) {
      los.disabled = true; await kette; let erg;
      try { await optimistisch(null, async () => { erg = await ruf('/api/sort-home', 'POST', {}); }); } catch { return lies(); }
      const n = erg.moved.length; lies();
      if (!erg.undoId) return melde('Es war schon alles sortiert');
      melde(`${projekte(n)} sortiert`, 'Rückgängig', () => optimistisch(null, () => ruf('/api/organize/undo', 'POST', { id: erg.undoId })).then(() => { melde('Zurückgenommen'); if (b.isConnected) lies(); }, () => {}));
    }
  });
  b.addEventListener('change', e => {
    const x = e.target;
    if (x === wunsch) return void speichere({ wishes: x.value }).then(ok => ok && melde('Wünsche gespeichert'));
    const name = x.closest('.so-r')?.dataset.r; if (!name) return;
    const alt = regeln.find(r => r.folder === name);
    if (!x.value.replace(/[,;\s]/g, '')) { if (alt) { x.value = alt.words.join(', '); melde('Eine Regel braucht mindestens ein Wort. Zum Entfernen nimm den Papierkorb daneben.'); } return; }
    speichere({ rules: [{ folder: name, words: x.value }] }).then(ok => ok && melde('Regel gespeichert'));
  });
  b.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.so-r input')) e.target.blur(); });
  l.zeichne = () => { clearTimeout(uhr); uhr = setTimeout(() => { if (b.isConnected) kette.then(lies); }, 250); }; // Änderungen von außen
  lies();
}
