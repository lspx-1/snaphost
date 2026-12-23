// Die Seite, die Besucher sehen, wenn ein Projekt nicht da ist. Jeder Fall hat ein eigenes Bild und eigene Worte.
// Technische Einzelheiten stehen nie hier, sondern nur in SnapHost selbst: Diese Seite sieht jeder.
//
// sendeFehler(req, res, art, slug)   art: weg | abgelaufen | aus | bau | kaputt | stumm | leer | pfad | passwort
import { config } from '../config.js';
import { escapeHtml } from './html.js';

// 503 statt 502, denn für 502 zeigt Cloudflare eine eigene Seite.
// lage: wo am PC der Text steht, passend zur dunklen Fläche des Bildes. hub: so viel Prozent rückt das Bild am Handy nach oben,
// damit Rakete, Hütte und Clawd über dem Text zu sehen sind. neu: die Seite versucht es von selbst weiter
const FAELLE = {
  weg: { status: 404, bild: 'tiefsee', lage: 'links', titel: 'Hier unten ist nichts.', text: 'Unter dieser Adresse gibt es kein Projekt. Vielleicht ist nur ein Tippfehler drin.', adresse: true },
  abgelaufen: { status: 410, bild: 'startspur', hub: 30, lage: 'unten', titel: 'Schon abgehoben.', text: 'Dieses Projekt war nur für eine bestimmte Zeit online. Die ist jetzt vorbei.', eigen: 'Dein Projekt? In SnapHost verlängern' },
  aus: { status: 503, bild: 'nachthuegel', hub: 33, lage: 'unten breit rechts', titel: 'Macht gerade Pause.', text: 'Dieses Projekt wurde angehalten. Schau später noch einmal vorbei.', knopf: 'Noch einmal versuchen', eigen: 'Dein Projekt? In SnapHost starten' },
  bau: { status: 503, bild: 'punktwellen', lage: 'oben', titel: 'Gleich fertig.', text: 'Das Projekt wird gerade gebaut. Die Seite öffnet sich von selbst, sobald es so weit ist.', neu: true, eigen: 'Dein Projekt? In SnapHost zusehen' },
  kaputt: { status: 500, bild: 'serverstadt', hub: 33, lage: 'mitte rechts', titel: 'Hier klemmt was.', text: 'Das Projekt konnte nicht starten. An dir liegt es nicht.', knopf: 'Noch einmal versuchen', eigen: 'Dein Projekt? Grund in SnapHost ansehen' },
  stumm: { status: 503, bild: 'serverstadt', hub: 33, lage: 'mitte rechts', titel: 'Keine Antwort.', text: 'Das Projekt startet gerade oder hängt. Die Seite versucht es von selbst weiter.', neu: true, eigen: 'Dein Projekt? In SnapHost nachsehen' },
  leer: { status: 404, bild: 'erdrand', lage: 'oben', titel: 'Noch nichts da.', text: 'Das Projekt gibt es, aber es enthält noch keine Seite.', eigen: 'Dein Projekt? In SnapHost öffnen' },
  pfad: { status: 404, bild: 'erdrand', lage: 'oben', titel: 'Falsch abgebogen.', text: 'Diese Seite gibt es in dem Projekt nicht.', start: true },
  passwort: { status: 401, bild: 'ringe', lage: 'unten', titel: 'Nur mit Passwort.', text: 'Diese Seite ist geschützt. Der Benutzername ist egal, nur das Passwort zählt.', knopf: 'Passwort eingeben' }
};

const lokal = config.rootDomain === 'localhost';
const VERWALTUNG = lokal ? `http://localhost:${config.port}` : `https://${config.adminSubdomain ? `${config.adminSubdomain}.` : ''}${config.rootDomain}`;
const ENDUNG = lokal ? `.localhost:${config.port}` : `.${config.rootDomain}`;
const FASSUNG = 1; // hochzählen, wenn sich ein Bild ändert

const CSS = `
@font-face{font-family:Onest;font-weight:400 900;font-display:swap;src:url(${VERWALTUNG}/bilder/onest-latin.woff2) format("woff2")}
*{box-sizing:border-box;margin:0}
html{background:#000;color-scheme:dark}
body{min-height:100vh;min-height:100svh;display:flex;flex-direction:column;justify-content:flex-end;overflow-x:hidden;color:#f6f6f7;font:400 18px/1.5 Onest,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent;padding:clamp(28px,6vw,88px);padding-bottom:max(clamp(28px,6vw,88px),env(safe-area-inset-bottom))}
.bild{position:fixed;inset:-2.5%;z-index:-2;background:var(--quer) var(--wo,center)/cover no-repeat;transform:translate3d(var(--x,0),var(--y,0),0);transition:transform .9s cubic-bezier(.2,.8,.2,1);animation:auf 1.8s cubic-bezier(.16,.8,.2,1) both}
.schatten{position:fixed;inset:0;z-index:-1;background:radial-gradient(120% 90% at 0 100%,rgba(0,0,0,.82),rgba(0,0,0,.45) 42%,transparent 68%)}
main{width:min(100%,620px);animation:hoch .9s .12s cubic-bezier(.16,.8,.2,1) both}
.name{display:block;margin-bottom:14px;font-size:17px;font-weight:600;color:#c3c4c9;overflow-wrap:anywhere}
h1{font-size:clamp(46px,7.4vw,104px);line-height:.98;letter-spacing:-.045em;font-weight:800;text-wrap:balance}
p{margin-top:20px;max-width:30em;color:#d0d1d5;text-wrap:pretty}
.tun{display:flex;flex-wrap:wrap;align-items:center;gap:14px 26px;margin-top:32px}
.kn{display:inline-flex;align-items:center;justify-content:center;min-height:54px;padding:0 26px;border:0;border-radius:18px;background:#ffd034;color:#231b00;font:700 17px/1 Onest,system-ui,sans-serif;text-decoration:none;cursor:pointer;transition:transform .2s cubic-bezier(.2,.9,.3,1.3),background .2s}
.kn:hover{background:#ffda5e}.kn:active{transform:scale(.96)}
.eigen{display:inline-flex;align-items:center;min-height:44px;color:#c3c4c9;font-size:16px;text-decoration:underline;text-decoration-color:rgba(255,255,255,.3);text-underline-offset:5px}
.eigen:hover{color:#fff;text-decoration-color:#fff}
:focus-visible{outline:3px solid #8fc0ff;outline-offset:3px}
form{display:flex;gap:8px;margin-top:32px;padding:8px;border-radius:26px;background:rgba(24,25,28,.86);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);transition:box-shadow .2s}
form:focus-within{box-shadow:inset 0 0 0 2px #ffd034}
label{flex:1;min-width:0;display:flex;align-items:center;padding-left:16px;font-size:19px;font-weight:600;cursor:text}
input{flex:0 1 auto;width:100%;min-width:3ch;max-width:var(--b,100%);padding:12px 0;border:0;outline:0;background:none;color:#fff;font:inherit;text-align:left}
label span{color:#9c9da3;white-space:nowrap}
.lauf{display:flex;align-items:center;gap:14px;min-height:54px;font-weight:600;color:#e6e6e9}
.lauf i{width:22px;height:22px;border-radius:50%;border:3px solid rgba(255,255,255,.2);border-top-color:#ffd034;animation:dreh 1s linear infinite}
@keyframes auf{from{opacity:0;scale:1.07}}
@keyframes hoch{from{opacity:0;translate:0 26px}}
@keyframes dreh{to{rotate:1turn}}
@media (min-width:760px) and (orientation:landscape){
  .oben{justify-content:flex-start}.links{justify-content:center}
  .mitte{justify-content:flex-start;align-items:center;text-align:center;padding-top:15vh}
  .mitte p{margin-inline:auto}.mitte .tun{justify-content:center}
  .oben .schatten{background:linear-gradient(180deg,rgba(0,0,0,.6),transparent 62%)}
  .links .schatten{background:linear-gradient(90deg,rgba(0,0,0,.8),rgba(0,0,0,.4) 42%,transparent 66%)}
  .mitte .schatten{background:none}
  .rechts .bild{--wo:right center}
  .breit main{width:min(100%,800px)}.mitte main{width:min(100%,900px)}
  .oben main{width:min(100%,900px)}
}
@media (max-height:560px) and (orientation:landscape){h1{font-size:44px}p{margin-top:10px}.tun,form{margin-top:18px}.mitte{padding-top:28px}}
@media (orientation:portrait){
  .bild{inset:calc(var(--hub)*-1) -2.5% var(--hub);background-image:var(--hoch);-webkit-mask-image:linear-gradient(#000 72%,transparent 99%);mask-image:linear-gradient(#000 72%,transparent 99%)}
  .schatten{background:linear-gradient(0deg,#000 14%,rgba(0,0,0,.86) 34%,rgba(0,0,0,.3) 56%,transparent 70%)}
}
@media (max-width:480px){body{font-size:17px}form{flex-direction:column}label{min-height:52px;padding:0 14px}.kn{padding:0 20px}.tun .kn{width:100%}}
@media (prefers-reduced-motion:reduce){.bild,main{animation:none;transition:none}.lauf i{animation-duration:3s}}`;

// Bild folgt der Maus ein wenig, das Adressfeld wächst mit, und wer warten muss, wartet nicht umsonst
const SKRIPT = `(function(){
var d=document,b=d.querySelector('.bild'),f=d.querySelector('form'),l=d.querySelector('.lauf'),k=d.querySelector('[data-neu]');
if(matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches)addEventListener('pointermove',function(e){b.style.setProperty('--x',(.5-e.clientX/innerWidth)*1.6+'vw');b.style.setProperty('--y',(.5-e.clientY/innerHeight)*1.6+'vh')},{passive:true});
if(k)k.onclick=function(){location.reload()};
if(f){var i=f.elements[0],m=d.createElement('canvas').getContext('2d'),g=function(){m.font=getComputedStyle(i).font;i.style.setProperty('--b',Math.ceil(m.measureText(i.value||'name').width)+3+'px')};
i.oninput=g;g();if(d.fonts)d.fonts.ready.then(g);
f.onsubmit=function(e){e.preventDefault();var v=i.value.trim().toLowerCase().replace(/^https?:\\/\\//,'').split(/[./:]/)[0].replace(/[^a-z0-9-]/g,'');if(!v){i.focus();return}location.href=location.protocol+'//'+v+f.dataset.endung+'/'}}
if(l){var n=0,s=Date.now(),t=function(){if(d.hidden){setTimeout(t,2000);return}
fetch(location.href,{method:'HEAD',cache:'no-store'}).then(function(r){return r.status<500},function(){return false}).then(function(ok){if(ok){location.reload();return}
if(Date.now()-s>9e5){l.innerHTML='<button class="kn" type="button">Noch einmal versuchen</button>';l.firstChild.onclick=function(){location.reload()};return}
setTimeout(t,Math.min(15000,3000+500*n++))})};setTimeout(t,3000)}
})()`;

export function fehlerseite(art, slug) {
  const f = FAELLE[art], name = escapeHtml(slug), adresse = name + escapeHtml(ENDUNG);
  const bild = (seite) => `url("${VERWALTUNG}/bilder/waende/${f.bild}-${seite}.avif?v=f${FASSUNG}")`;
  const tun = [
    f.neu ? '<div class="lauf" role="status"><i aria-hidden="true"></i>Einen Moment noch</div>' : '',
    f.knopf ? `<button class="kn" type="button" data-neu>${f.knopf}</button>` : '',
    f.start ? '<a class="kn" href="/">Zur Startseite</a>' : '',
    f.eigen ? `<a class="eigen" href="${VERWALTUNG}/#/app/${encodeURIComponent(slug)}">${f.eigen}</a>` : ''
  ].join('');
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#000000">
<title>${f.titel.replace(/\.$/, '')} · ${name}</title>
<style>${CSS}
:root{--quer:${bild('quer')};--hoch:${bild('hoch')};--hub:${f.hub || 9}%}</style>
</head>
<body class="${f.lage}">
<div class="bild" aria-hidden="true"></div><div class="schatten" aria-hidden="true"></div>
<main>
${f.adresse ? '' : `<span class="name">${adresse}</span>\n`}<h1>${f.titel}</h1>
<p>${f.text}</p>
${f.adresse ? `<form data-endung="${escapeHtml(ENDUNG)}"><label><input value="${name}" aria-label="Adresse verbessern" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go"><span>${escapeHtml(ENDUNG)}</span></label><button class="kn">Öffnen</button></form>` : ''}${tun ? `<div class="tun">${tun}</div>` : ''}
</main>
<script>${SKRIPT}</script>
</body>
</html>`;
}

/** Menschen bekommen die Seite. Skripte, Bilder und Programme nur einen kurzen Satz. */
export function sendeFehler(req, res, art, slug) {
  const f = FAELLE[art], mensch = /text\/html/i.test(req.headers.accept || '');
  res.statusCode = f.status;
  res.setHeader('Content-Type', `text/${mensch ? 'html' : 'plain'}; charset=utf-8`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Accept');
  if (f.neu) res.setHeader('Retry-After', '5');
  res.end(req.method === 'HEAD' ? undefined : mensch ? fehlerseite(art, slug) : `${f.titel} ${f.text}\n`);
}
