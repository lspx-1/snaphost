/**
 * Begrenzt, wie viele Arbeiten gleichzeitig laufen. `allein` wartet, bis nichts anderes mehr läuft, und hält alles andere so lange auf.
 * nimm() liefert eine Funktion, die den Platz wieder freigibt.
 */
export class Plaetze {
  #zahl; #belegt = 0; #allein = false; #warten = [];

  constructor(zahl) { this.#zahl = zahl; }

  /** vor: vor allen Wartenden ohne Vorrang. frist: nach so vielen Millisekunden aufgeben. */
  nimm({ allein = false, vor = false, frist = 0 } = {}) {
    return new Promise((ok, nein) => {
      const w = { allein, vor, ok };
      const i = vor ? this.#warten.findIndex((x) => !x.vor) : -1;
      if (i >= 0) this.#warten.splice(i, 0, w); else this.#warten.push(w);
      if (frist) w.uhr = setTimeout(() => { this.#warten.splice(this.#warten.indexOf(w), 1); nein(new Error('Kein Platz frei')); this.#weiter(); }, frist);
      this.#weiter();
    });
  }

  #weiter() {
    while (this.#warten.length) {
      const w = this.#warten[0];
      if (w.allein ? this.#belegt > 0 : this.#allein || this.#belegt >= this.#zahl) return;
      this.#warten.shift();
      clearTimeout(w.uhr);
      this.#belegt++;
      this.#allein = w.allein;
      let frei = false;
      w.ok(() => { if (frei) return; frei = true; this.#belegt--; if (w.allein) this.#allein = false; this.#weiter(); });
    }
  }
}
