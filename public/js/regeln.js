// Sortierregeln anwenden. Reines Modul: der Server sortiert damit, das Hochlade-Fenster zeigt damit den Ordner vorher an.
// Eine Regel ist { folder, words }. Ein Wort bis drei Buchstaben muss genau vorkommen (jam), ein längeres auch am
// Anfang oder Ende eines Wortes (spiel findet spielplatz und rennspiele). Groß und klein, Umlaute und Bindestriche sind egal.
export const glatt = s => ` ${String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

// Hier steckt das Wort nur zufällig am Ende
const FALLEN = ['beispiel', 'protest', 'attest', 'detest', 'contest', 'latest', 'greatest', 'fastest', 'shortest', 'smartest', 'hottest', 'cutest', 'manifest', 'workshop', 'bishop'];
const ENDUNG = /^(e|en|er|ern|es|n|s)?$/;

export function trifft(wort, text) {
  const w = glatt(wort), kern = w.trim(), n = kern.length, t = glatt(text);
  if (n <= 3) return n > 0 && t.includes(w);
  if (t.includes(w.slice(0, -1))) return true;
  return !kern.includes(' ') && t.trim().split(' ').some(x => {
    const i = x.lastIndexOf(kern);
    return i > 0 && ENDUNG.test(x.slice(i + n)) && !FALLEN.some(f => f.length > n && f.endsWith(kern) && x.includes(f));
  });
}

/** Erste Regel, bei der ein Wort in einem der Texte (Name, Adresse, Seitentitel) steckt: { folder, word } oder null. */
export function passendeRegel(regeln, texte) {
  for (const r of regeln || []) {
    const word = r.words.find(w => texte.some(t => t && trifft(w, t)));
    if (word) return { folder: r.folder, word };
  }
  return null;
}
