// Gespräche nach Bereichen (Convenience Store, Bestellen, Vorstellen …).
//
// Pro Bereich: den Dialog ansehen und anhören — erst nur hören, Lesung und
// Deutsch lassen sich zuschalten — und die Sätze lernen. Gelernte Sätze laufen
// im selben SRS wie Zeichen und Wörter (Frage: Was heißt das? selbst bewertet).

import { escapeHtml as e } from './html.js';
import { SPRACHEN } from './sprachen.js';
import { spiele, stopp, vorladen } from './audio.js';
import { starteLektionen } from './lernen.js';
import { aufraeumen } from './karte.js';

function bereiche(items) {
  const m = new Map();
  for (const i of items.filter(i => i.typ === 'satz')) {
    if (!m.has(i.d.bereich)) m.set(i.d.bereich, { nr: i.d.bereich, titel: i.d.titel, situation: i.d.situation, saetze: [] });
    m.get(i.d.bereich).saetze.push(i);
  }
  for (const b of m.values()) b.saetze.sort((a, b) => a.position - b.position);
  return [...m.values()].sort((a, b) => a.nr - b.nr);
}

export function hatGespraeche(items) { return items.some(i => i.typ === 'satz'); }

// ctx: wie in lernen.js, dazu zurueck() zum Überblick
export function zeigeGespraeche(ziel, ctx) {
  aufraeumen();
  const liste = bereiche(ctx.items);
  ziel.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Überblick</button><span class="leise">${e(SPRACHEN[ctx.lang].name)}</span></div>
    <h1>Gespräche</h1>
    <div style="display:grid;gap:12px">
      ${liste.map(b => {
        const gelernt = b.saetze.filter(s => ctx.stand.get(s.key)?.started_at).length;
        return `<div class="kachel">
          <div class="zeile zwischen"><b>${b.nr}. ${e(b.titel)}</b><span class="leise">${gelernt} / ${b.saetze.length} Sätze gelernt</span></div>
          <div class="leise" style="margin:6px 0 10px">${e(b.situation)}</div>
          <div class="zeile">
            <button data-dialog="${b.nr}">▶ Dialog</button>
            <button class="haupt" data-lernen="${b.nr}" ${gelernt < b.saetze.length ? '' : 'disabled'}>Sätze lernen (${b.saetze.length - gelernt})</button>
          </div></div>`;
      }).join('')}
    </div>`;
  ziel.querySelector('[data-a=zurueck]').onclick = ctx.zurueck;
  const zurueckHier = { ...ctx, zurueck: () => zeigeGespraeche(ziel, ctx) };
  ziel.querySelectorAll('[data-dialog]').forEach(k => k.onclick = () => zeigeDialog(ziel, zurueckHier, liste.find(b => b.nr === Number(k.dataset.dialog))));
  ziel.querySelectorAll('[data-lernen]').forEach(k => k.onclick = () => {
    const b = liste.find(x => x.nr === Number(k.dataset.lernen));
    starteLektionen(ziel, zurueckHier, () => b.saetze.filter(s => !ctx.stand.get(s.key)?.started_at));
  });
}

function zeigeDialog(ziel, ctx, b) {
  aufraeumen();
  const sprache = SPRACHEN[ctx.lang].audio;
  // Standard: erst nur hören und lesen — Lesung und Deutsch zuschaltbar.
  ziel.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Gespräche</button><span class="leise">${e(b.titel)}</span></div>
    <h1>${e(b.titel)}</h1>
    <p class="leise">${e(b.situation)}</p>
    <div class="zeile" style="margin-bottom:12px">
      <button class="haupt" data-a="alle">▶ Alles abspielen</button>
      <button data-a="lesung">Lesung zeigen</button>
      <button data-a="de">Deutsch zeigen</button>
    </div>
    <div class="dialog ohne-lesung ohne-de" id="dialog">
      ${b.saetze.map((s, i) => `
        <div class="z ${s.d.rolle === 'du' ? 'du' : 'andere'}" data-i="${i}">
          <div class="wer">${s.d.rolle === 'du' ? 'Du' : e(s.d.rolle)}${s.d.dialog ? '' : ' · nützlich'}</div>
          <div class="zh">${e(s.d.zh)}</div>
          <button class="klein" data-zeile="${i}" data-ton-text="${e(s.d.zh)}" aria-label="Anhören">🔊</button>
          <div class="lesung">${e(s.d.zhuyin)}</div>
          <div class="de">${e(s.d.de)}</div>
        </div>`).join('')}
    </div>
    <p class="leise" id="audioHinweis"></p>`;
  const dialog = ziel.querySelector('#dialog');
  vorladen(b.saetze.map(s => s.d.zh), sprache);   // alle Zeilen schon im Hintergrund laden
  let laeuft = 0;
  const markiere = i => dialog.querySelectorAll('.z').forEach(z => z.classList.toggle('spielt', Number(z.dataset.i) === i));
  const spieleZeile = async (i, bisEnde = false) => {
    markiere(i);
    const ok = await spiele(b.saetze[i].d.zh, sprache, { bisEnde });
    if (!ok) ziel.querySelector('#audioHinweis').textContent = 'Für manche Sätze gibt es noch keine Aufnahme (scripts/audio_zh.js).';
    return ok;
  };
  ziel.querySelector('[data-a=zurueck]').onclick = () => { laeuft++; stopp(); ctx.zurueck(); };
  ziel.querySelectorAll('[data-zeile]').forEach(k => k.onclick = () => { laeuft++; spieleZeile(Number(k.dataset.zeile)); });
  ziel.querySelector('[data-a=lesung]').onclick = ev => { dialog.classList.toggle('ohne-lesung'); ev.target.textContent = dialog.classList.contains('ohne-lesung') ? 'Lesung zeigen' : 'Lesung ausblenden'; };
  ziel.querySelector('[data-a=de]').onclick = ev => { dialog.classList.toggle('ohne-de'); ev.target.textContent = dialog.classList.contains('ohne-de') ? 'Deutsch zeigen' : 'Deutsch ausblenden'; };
  ziel.querySelector('[data-a=alle]').onclick = async () => {
    const meiner = ++laeuft;
    for (let i = 0; i < b.saetze.length && meiner === laeuft; i++) {
      await spieleZeile(i, true);
      await new Promise(r => setTimeout(r, 700));   // kurze Pause zwischen den Sprechern
    }
    if (meiner === laeuft) markiere(-1);
  };
}
