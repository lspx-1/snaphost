// Anmeldeseite. zeigAnmelden() liefert ein Versprechen, das nach erfolgreicher Anmeldung erfüllt wird.
import { q, zeichen, ruf, ruhig } from './werkzeug.js';

let offen = null;
export function zeigAnmelden() {
  if (offen) return offen;
  const el = document.createElement('main');
  el.className = 'anmelden'; el.id = 'anmelden';
  el.innerHTML = `<form class="an-k" novalidate><i class="an-l">${zeichen('hoch')}</i><h1>SnapHost</h1>
    <input type="text" name="username" autocomplete="username" value="admin" hidden>
    <label class="weg" for="an-pw">Passwort</label><div class="an-f"><input class="feldein" id="an-pw" type="password" placeholder="Passwort" autocomplete="current-password" aria-describedby="an-e" enterkeyhint="go"><button class="an-los" aria-label="Anmelden">${zeichen('weiter')}</button></div>
    <div class="pruef nein" id="an-e" role="alert"></div></form>`;
  const rest = [...document.body.children].filter(x => !x.matches('script,.wand') && x.id !== 'meldung' && !x.inert);
  rest.forEach(x => { x.inert = true; }); document.body.classList.add('zugesperrt');
  document.body.append(el);
  const pw = q('#an-pw', el), k = q('form', el), los = q('.an-los', el), f = q('#an-e', el);
  if (!ruhig()) k.animate([{ opacity: 0, transform: 'scale(.94) translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.2,.9,.25,1.1)' });
  pw.focus();
  offen = new Promise(ja => {
    k.addEventListener('submit', async e => {
      e.preventDefault(); if (los.disabled) return;
      if (!pw.value) { f.textContent = 'Gib dein Passwort ein.'; return pw.focus(); }
      los.disabled = true; k.setAttribute('aria-busy', 'true'); f.textContent = '';
      try { await ruf('/auth/login', 'POST', { password: pw.value }); }
      catch (x) {
        f.textContent = x.message; los.disabled = false; k.removeAttribute('aria-busy'); pw.select(); pw.focus();
        if (!ruhig()) q('.an-f', el).animate([0, -9, 8, -5, 3, 0].map(n => ({ transform: `translateX(${n}px)` })), 360);
        return;
      }
      rest.forEach(x => { x.inert = false; }); document.body.classList.remove('zugesperrt'); offen = null;
      ja();
      if (!ruhig()) await el.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(1.06)' }], { duration: 260, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {});
      el.remove();
    });
  });
  return offen;
}
