// 聽力 Hören (Kilian, 29.12.2026): ein kurzes Gespräch ohne Text hören, eine
// Frage dazu beantworten, danach Text, Zhuyin und Deutsch sehen. Eigener
// Bereich auf der Startseite, von Anfang an offen, ohne Level und ohne SRS.
//
// Pedale: beim Hören und nach der Antwort A langsam · B weiter · C nochmal;
// bei der Frage sind A, B, C die drei Antworten.

import { escapeHtml as e } from './html.js';
import { SPRACHEN } from './sprachen.js';
import { spiele, stopp, vorladen, entsperre } from './audio.js';
import { aufraeumen } from './karte.js';
import { einstellung, speichereEinstellungen } from './daten.js';
import { zhuyinAusPinyin } from './zhuyin.js';
import { fragenBlock, verdrahteFragen } from './fragen.js';
import { tipptGerade } from './itemseite.js';
import { AM_TAG, tagVon, baueStuecke, baueRunde, merkeAntwort, mischeAntworten, hoerUebersicht, heuteGehoert } from './hoerlogik.js';

const LANGSAM = 0.7;
const PAUSE = 350;            // ms zwischen zwei Sätzen
const PERSON = { 1: 'Besucher', 2: 'Kunde', 3: 'Gast', 4: 'Kilian' };   // die „du“-Rolle, von außen gehört

let stueckeDaten = null;
async function ladeStuecke(ctx) {
  if (stueckeDaten) return stueckeDaten;
  const r = await fetch('data/mandarin/hoeren.json');
  if (!r.ok) throw new Error('hoeren.json: ' + r.status);
  stueckeDaten = baueStuecke((await r.json()).stuecke, ctx.szenen);
  return stueckeDaten;
}

export const hoerZeile = () => {
  const n = heuteGehoert(einstellung().hoeren, tagVon());
  return n >= AM_TAG ? `Heute ${n} gehört ✓` : `Heute <b>${n}</b> von ${AM_TAG}`;
};
export const hoerKey = id => `hoeren:${id}`;

// Tasten nur, solange die Runde zu sehen ist.
let tasten = null;
addEventListener('keydown', ev => {
  if (!tasten || ev.defaultPrevented || ev.repeat || tipptGerade()) return;
  if (!tasten.el.isConnected) { tasten = null; return; }
  const p = einstellung().pedal;
  const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  const t = k === p.richtig ? 'A' : k === p.anhoeren || k === 'Enter' || k === ' ' || k === 'ArrowRight' ? 'B' : k === p.falsch ? 'C' : null;
  if (!t) return;
  // Enter und Leertaste gehören dem ausgewählten Knopf, wenn die Seite sie nicht braucht.
  if (tasten.f(t, k !== 'Enter' && k !== ' ' && k !== 'ArrowRight') !== false) ev.preventDefault();
});

const taste = k => `<span class="taste">${e(einstellung().pedal[k].toUpperCase())}</span>`;
const nameVon = (bereich, wer) => (wer === 'du' ? PERSON[bereich.nr] || 'Du' : bereich.andere.de);

// Das ganze Gespräch abspielen. `beiZeile(i)` meldet, welcher Satz läuft (-1 = fertig).
let lauf = 0;
function halt() { lauf++; stopp(); }
async function spieleAlles(el, zeilen, sprache, tempo, beiZeile) {
  halt();
  const meiner = lauf;
  const gilt = () => meiner === lauf && el.isConnected;
  for (let i = 0; i < zeilen.length; i++) {
    beiZeile(i);
    await spiele(zeilen[i].zh, sprache, { bisEnde: true, tempo, dauerhaft: true });
    if (!gilt()) return;
    await new Promise(r => setTimeout(r, PAUSE));
    if (!gilt()) return;
  }
  beiZeile(-1);
}

// Das Gespräch zum Lesen (nach der Antwort).
const textHtml = (stueck, bereich) => `<div class="chat hoer-text">${stueck.zeilen.map((z, i) => `
  <div class="chat-zeile"><div class="blase ${z.wer}" data-z="${i}">
    <div class="wer">${e(nameVon(bereich, z.wer))}</div>
    <div class="zh"><span>${e(z.zh)}</span><button class="klein" data-ton data-spiel="${e(z.zh)}" aria-label="Anhören">🔊</button></div>
    <div class="zy">${e(zhuyinAusPinyin(z.py))}</div>
    <div class="de">${e(z.de)}</div></div></div>`).join('')}</div>`;

const markiere = (wurzel, i) => wurzel.querySelectorAll('.blase[data-z]').forEach(b => b.classList.toggle('spielt', Number(b.dataset.z) === i));

// ── Übersicht ────────────────────────────────────────────────────────────────

export async function zeigeHoeren(ziel, ctx) {
  aufraeumen();
  halt();
  let stuecke;
  try { stuecke = await ladeStuecke(ctx); if (!stuecke.length) throw new Error('leer'); }
  catch {
    ziel.innerHTML = `<div class="kopf"><button class="klein" data-a="zurueck">← Zurück</button></div>
      <p>Die Gespräche ließen sich nicht laden. Prüfe die Verbindung und versuche es noch einmal.</p>
      <button class="haupt" data-a="neu">Nochmal versuchen</button>`;
    ziel.querySelector('[data-a=zurueck]').onclick = ctx.zurueck;
    ziel.querySelector('[data-a=neu]').onclick = () => zeigeHoeren(ziel, ctx);
    return;
  }
  const stand = einstellung().hoeren;
  const n = heuteGehoert(stand, tagVon());
  const titel = nr => ctx.szenen.find(b => b.nr === nr)?.titel || '';
  ziel.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Zurück</button></div>
    <h1>聽力 Hören</h1>
    <p class="leise">Du hörst ein kurzes Gespräch ohne Text und beantwortest danach eine Frage. Dann siehst du, was gesagt wurde. Was du falsch hattest, kommt am nächsten Tag zuerst wieder.</p>
    <div class="kachel hoer-heute">
      <div class="zeile zwischen"><b>Heute</b><span>${n} von ${AM_TAG}${n >= AM_TAG ? ' ✓' : ''}</span></div>
      <div class="balken"><div style="width:${Math.min(100, 100 * n / AM_TAG)}%"></div></div>
      <button class="haupt breit-knopf" data-a="start">▶ ${n >= AM_TAG ? `Noch ${AM_TAG} hören` : 'Hören'} ${taste('anhoeren')}</button>
    </div>
    <h2>Nur eine Situation</h2>
    <div class="hoer-liste">${hoerUebersicht(stuecke, stand).map(b => `
      <button class="kachel" data-nur="${b.bereich}">
        <span class="zeile zwischen"><b>${e(titel(b.bereich))}</b><span class="leise">${b.verstanden} von ${b.gesamt} verstanden</span></span>
        <span class="balken duenn"><div style="width:${100 * b.verstanden / b.gesamt}%"></div></span></button>`).join('')}</div>`;
  const los = bereich => { entsperre(); zeigeRunde(ziel, ctx, stuecke, bereich); };
  ziel.querySelector('[data-a=zurueck]').onclick = ctx.zurueck;
  ziel.querySelector('[data-a=start]').onclick = () => los(null);
  ziel.querySelectorAll('[data-nur]').forEach(k => k.onclick = () => los(Number(k.dataset.nur)));
  tasten = { el: ziel.querySelector('.hoer-heute'), f: (t, pedal) => { if (t === 'B' && pedal) los(null); else if (t === 'A') ctx.zurueck(); else return false; } };
  scrollTo(0, 0);
}

// ── Runde ────────────────────────────────────────────────────────────────────

function zeigeRunde(ziel, ctx, stuecke, nurBereich) {
  aufraeumen();
  halt();
  const sprache = SPRACHEN[ctx.lang].audio;
  const runde = baueRunde(stuecke, einstellung().hoeren, tagVon(), { bereich: nurBereich });
  vorladen(runde.flatMap(s => s.zeilen.map(z => z.zh)), sprache);
  const zurueck = () => { halt(); tasten = null; zeigeHoeren(ziel, ctx); };
  ziel.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Hören</button><span class="leise" id="stand"></span></div>
    <div id="hoer"></div>`;
  ziel.querySelector('[data-a=zurueck]').onclick = zurueck;
  const feld = ziel.querySelector('#hoer');
  const falsche = [];
  let i = -1, phase = '', antworten = [], stueck = null, bereich = null, gewaehlt = null, laeuft = -1;

  const zeigeLaufende = () => {
    markiere(feld, laeuft);
    const wer = laeuft < 0 ? null : stueck.zeilen[laeuft].wer;
    feld.querySelectorAll('[data-wer]').forEach(p => p.classList.toggle('spricht', p.dataset.wer === wer));
  };
  const ab = tempo => spieleAlles(feld, stueck.zeilen, sprache, tempo, k => { laeuft = k; zeigeLaufende(); });

  const personen = () => `<div class="hoer-personen">${[...new Set(stueck.zeilen.map(z => z.wer))].map(w =>
    `<div data-wer="${w}"><span class="hoer-kreis" aria-hidden="true">🔊</span><span>${e(nameVon(bereich, w))}</span></div>`).join('')}</div>`;
  const ort = () => `<div class="chat-info ort">📍 ${e(bereich.titel)}</div>`;
  const leiste = weiter => `<div class="chat-leiste pedal3">
    <button data-a="langsam">🐢 Langsam ${taste('richtig')}</button>
    <button class="haupt" data-a="weiter">${weiter} ${taste('anhoeren')}</button>
    <button data-a="hoeren">🔊 Nochmal ${taste('falsch')}</button></div>`;
  const klein = () => `<div class="hoer-nochmal"><button class="klein" data-a="langsam">🐢 Langsam</button><button class="klein" data-a="hoeren">🔊 Nochmal</button></div>`;

  const zeichne = () => {
    ziel.querySelector('#stand').textContent = `${i + 1} von ${runde.length}`;
    if (phase === 'hoeren') {
      feld.innerHTML = `${ort()}${personen()}<p class="leise hoer-satz">Hör zu. Worum geht es?</p>${leiste('Zur Frage')}`;
    } else {
      const fertig = phase === 'fertig';
      const knoepfe = antworten.map((a, k) => {
        const art = !fertig ? '' : a.richtig ? ' ok' : k === gewaehlt ? ' nein' : ' blass';
        const zeichen = !fertig ? taste(['richtig', 'anhoeren', 'falsch'][k]) : a.richtig ? '<span aria-label="richtig">✓</span>' : k === gewaehlt ? '<span aria-label="falsch">✗</span>' : '<span></span>';
        return `<button class="hoer-antwort${art}" data-antwort="${k}" ${fertig ? 'disabled' : ''}>${zeichen}<span>${e(a.text)}</span></button>`;
      }).join('');
      feld.innerHTML = `${ort()}${fertig ? '' : personen()}<h2 class="hoer-frage">${e(stueck.frage)}</h2>
        <div class="hoer-antworten">${knoepfe}</div>
        ${fertig ? `${textHtml(stueck, bereich)}${fragenBlock(ctx, hoerKey(stueck.id))}${leiste(i + 1 < runde.length ? 'Weiter' : 'Ergebnis')}` : klein()}`;
    }
    feld.querySelectorAll('[data-a=langsam]').forEach(k => k.onclick = () => ab(LANGSAM));
    feld.querySelectorAll('[data-a=hoeren]').forEach(k => k.onclick = () => ab(1));
    feld.querySelectorAll('[data-a=weiter]').forEach(k => k.onclick = weiter);
    feld.querySelectorAll('[data-antwort]').forEach(k => k.onclick = () => antworte(Number(k.dataset.antwort)));
    feld.querySelectorAll('[data-spiel]').forEach(k => k.onclick = () => { halt(); laeuft = -1; zeigeLaufende(); spiele(k.dataset.spiel, sprache); });
    zeigeLaufende();
  };

  const naechstes = () => {
    i++;
    if (i >= runde.length) return ende();
    stueck = runde[i];
    bereich = ctx.szenen.find(b => b.nr === stueck.bereich);
    antworten = mischeAntworten(stueck);
    gewaehlt = null;
    phase = 'hoeren';
    zeichne();
    scrollTo(0, 0);
    ab(1);
  };
  const weiter = () => {
    if (phase === 'hoeren') { phase = 'frage'; zeichne(); }   // der Ton läuft weiter
    else if (phase === 'fertig') naechstes();
  };
  const antworte = k => {
    if (phase !== 'frage' || !antworten[k]) return;
    halt();
    laeuft = -1;
    gewaehlt = k;
    phase = 'fertig';
    const richtig = antworten[k].richtig;
    if (!richtig) falsche.push(stueck);
    speichereEinstellungen({ hoeren: merkeAntwort(einstellung().hoeren, stueck.id, richtig, tagVon()) });
    zeichne();
  };

  const ende = () => {
    phase = 'ende';
    halt();
    const gut = runde.length - falsche.length;
    ziel.querySelector('#stand').textContent = '';
    feld.innerHTML = `
      <h1>${gut} von ${runde.length} verstanden</h1>
      ${falsche.length ? `<p class="leise">${falsche.length === 1 ? 'Dieses Gespräch kommt' : 'Diese Gespräche kommen'} am nächsten Tag zuerst wieder.</p>
        ${falsche.map(s => `<section class="kachel hoer-falsch"><b>${e(s.frage)}</b><div>${e(s.antworten[0])}</div>${textHtml(s, ctx.szenen.find(b => b.nr === s.bereich))}</section>`).join('')}`
      : '<p>Alles richtig.</p>'}
      <div class="chat-leiste pedal3">
        <button data-a="fertig">← Fertig ${taste('richtig')}</button><span></span>
        <button class="haupt" data-a="neu">Noch ${AM_TAG} ${taste('falsch')}</button></div>`;
    feld.querySelector('[data-a=fertig]').onclick = zurueck;
    feld.querySelector('[data-a=neu]').onclick = () => zeigeRunde(ziel, ctx, stuecke, nurBereich);
    feld.querySelectorAll('[data-spiel]').forEach(k => k.onclick = () => spiele(k.dataset.spiel, sprache));
    scrollTo(0, 0);
  };

  verdrahteFragen(feld, ctx, () => `Hören: ${stueck.zeilen.map(z => z.zh).join(' ')}`);
  tasten = {
    el: feld,
    f: (t, pedal) => {
      if (phase === 'frage') { if (!pedal) return false; antworte('ABC'.indexOf(t)); return; }
      if (phase === 'ende') { if (t === 'A') zurueck(); else if (t === 'C') zeigeRunde(ziel, ctx, stuecke, nurBereich); else return false; return; }
      if (t === 'B') weiter(); else ab(t === 'A' ? LANGSAM : 1);
    },
  };
  naechstes();
}

// ── Ein Stück ansehen (aus der Fragenliste) ──────────────────────────────────

export async function zeigeStueck(ziel, ctx, id) {
  aufraeumen();
  halt();
  const stueck = (await ladeStuecke(ctx).catch(() => [])).find(s => s.id === id);
  if (!stueck) return ctx.zurueck();
  const sprache = SPRACHEN[ctx.lang].audio;
  const bereich = ctx.szenen.find(b => b.nr === stueck.bereich);
  ziel.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Zurück</button><span class="leise">Hören · ${e(bereich.titel)}</span></div>
    <h2 class="hoer-frage">${e(stueck.frage)}</h2><p>${e(stueck.antworten[0])}</p>
    <div id="stueck">${textHtml(stueck, bereich)}${fragenBlock(ctx, hoerKey(id))}</div>`;
  ziel.querySelector('[data-a=zurueck]').onclick = () => { halt(); ctx.zurueck(); };
  ziel.querySelectorAll('[data-spiel]').forEach(k => k.onclick = () => spiele(k.dataset.spiel, sprache));
  verdrahteFragen(ziel.querySelector('#stueck'), ctx, () => `Hören: ${stueck.zeilen.map(z => z.zh).join(' ')}`);
  scrollTo(0, 0);
}
