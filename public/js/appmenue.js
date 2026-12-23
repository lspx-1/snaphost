// Menü einer App: alles, was auch mit Ziehen geht, ohne Ziehen.
import { kurz, menue, kopiere, abgelaufen, online, melde, mehrzahl } from './teile.js';
import { daten, alleOrdner, inOrdner, imDock, lose, ordner, ordne, setzeAn, aufStartseite, inOrdnerTun, wegwerfen, DOCK_MAX } from './zustand.js';
import { eingabe, oberste } from './ebenen.js';
import { neuerOrdnerMit } from './ordner.js';
import { starteAuswahl } from './auswahl.js';
import { dockPlatz } from './home.js';

export function ordnerWahl(apps, danach) {
  const eins = apps.length === 1 ? apps[0] : null, da = eins && ordner(eins.folderId);
  return [
    { text: 'Neuer Ordner', zeichen: 'ordnerplus', tu: async () => { if (await neuerOrdnerMit(apps)) danach?.(); } },
    (!eins || da || eins.dock) && { text: 'Startseite', zeichen: 'haus', tu: () => { danach?.(); aufStartseite(apps); } },
    daten.folders.length > 0 && null,
    ...alleOrdner().map(o => ({ text: o.name, zeichen: 'ordner', an: o === da, tu: () => { danach?.(); if (o !== da) inOrdnerTun(apps, o.id, `${eins ? kurz(eins) + ' liegt' : mehrzahl(apps.length, 'App', 'Apps') + ' liegen'} jetzt in „${o.name}“`); } }))
  ];
}

/** Liste, in der die App gerade steht, mit ihren Geschwistern */
const reihe = (a, imDockTeil) => imDockTeil ? imDock() : ordner(a.folderId) && oberste('ordner') ? inOrdner(a.folderId) : lose(dockPlatz()).includes(a) ? lose(dockPlatz()) : ordner(a.folderId) ? inOrdner(a.folderId) : imDock();
export function schiebe(a, richtung, imDockTeil) {
  if (abgelaufen(a)) return;
  const l = reihe(a, imDockTeil), i = l.indexOf(a), j = i + richtung; if (i < 0 || j < 0 || j >= l.length) return;
  const selbst = !imDockTeil && !a.dock && !ordner(a.folderId) ? { folder: null } : {}; // zählt wie Ziehen: Sortierregeln lassen die App dann hier
  ordne({ moves: setzeAn(l, [a], richtung > 0 ? j + 1 : j, selbst) }, kurz(a) + ' verschoben');
}
export async function benenneUm(a) {
  const n = await eingabe({ titel: 'Umbenennen', wert: a.title || a.subdomain, label: 'Name' });
  if (n && n !== a.title) ordne({ moves: [{ app: a.id, title: n }] }, `Heißt jetzt „${n}“`);
}
export function insDock(a) {
  if (imDock().length >= DOCK_MAX) return melde(`Im Dock ist Platz für ${DOCK_MAX} Apps. Nimm zuerst eine heraus.`);
  ordne({ moves: setzeAn(imDock(), [a], imDock().length, { dock: true }) }, `${kurz(a)} liegt jetzt im Dock`);
}

export function appMenue(a, x, y, { imDockTeil } = {}) {
  const alt = abgelaufen(a), l = reihe(a, imDockTeil), i = l.indexOf(a);
  menue([
    { text: 'Ansehen', zeichen: 'bild', tu: () => dispatchEvent(new CustomEvent('snap:projekt', { detail: a })) },
    online(a) && { text: 'Website öffnen', zeichen: 'auf', href: a.url },
    !alt && { text: 'Link kopieren', zeichen: 'kopie', tu: () => kopiere(a.url, 'Link kopiert') },
    { text: 'Neue Version', zeichen: 'hoch', tu: () => dispatchEvent(new CustomEvent('snap:hochladen', { detail: { app: a } })) },
    null,
    !alt && { text: 'In Ordner', zeichen: 'ordner', unter: () => ordnerWahl([a]) },
    !alt && (a.dock ? { text: 'Aus dem Dock nehmen', zeichen: 'dock', tu: () => ordne({ moves: [{ app: a.id, dock: false }] }, `${kurz(a)} liegt nicht mehr im Dock`) } : { text: 'Ins Dock legen', zeichen: 'dock', tu: () => insDock(a) }),
    !alt && i > 0 && { text: 'Nach vorn', zeichen: 'zurueck', taste: 'Alt ←', tu: () => schiebe(a, -1, imDockTeil) },
    !alt && i >= 0 && i < l.length - 1 && { text: 'Nach hinten', zeichen: 'weiter', taste: 'Alt →', tu: () => schiebe(a, 1, imDockTeil) },
    null,
    { text: 'Umbenennen', zeichen: 'stift', tu: () => benenneUm(a) },
    { text: 'Auswählen', zeichen: 'wahl', tu: () => starteAuswahl(a) },
    { text: 'In den Papierkorb', zeichen: 'eimer', rot: true, taste: 'Entf', tu: () => wegwerfen([a]) }
  ], x, y, { titel: kurz(a) });
}
