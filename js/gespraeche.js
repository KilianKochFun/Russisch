// Gespräche nach Bereichen (Convenience Store, Bestellen, Vorstellen …).
//
// Pro Bereich: die Sätze lernen (laufen im selben SRS wie Zeichen und Wörter,
// Frage: Was heißt das? selbst bewertet) und das Gespräch üben.
//
// Üben als Chat (Kilian, 13.12.2026), für Bereiche mit Szenen in
// data/mandarin/dialoge.json: links spricht die andere Person (Ton zuerst
// oder Text zuerst, dann Deutsch), rechts steht auf Deutsch, was du sagen
// willst — überlegen, B, dann kommt das Mandarin. „Gespräch starten“ nimmt
// einen zufälligen Weg durch die Szenen (js/dialoge.js), jede Szene lässt
// sich auch einzeln üben. Pedale: A alles zeigen, B weiter, C nochmal hören.
// Bereiche ohne Szenen behalten die alte Dialogansicht.

import { escapeHtml as e } from './html.js';
import { SPRACHEN } from './sprachen.js';
import { spiele, stopp, vorladen } from './audio.js';
import { starteLektionen } from './lernen.js';
import { aufraeumen } from './karte.js';
import { einstellung, speichereEinstellungen } from './daten.js';
import { zhuyinAusPinyin } from './zhuyin.js';
import { erzeugeGespraech, szenenUebung, stufen, schemaBeispiele } from './dialoge.js';

// Szenen der Bereiche (nur Mandarin), einmal geladen.
let szenenDaten = null;
async function ladeSzenen(lang) {
  if (lang !== 'chinese-tw') return [];
  if (szenenDaten) return szenenDaten;
  try {
    const r = await fetch('data/mandarin/dialoge.json');
    if (!r.ok) return [];
    szenenDaten = (await r.json()).bereiche;
    return szenenDaten;
  } catch { return []; }
}

// Tasten nur, solange der Chat zu sehen ist.
let chatTasten = null;
addEventListener('keydown', ev => {
  if (!chatTasten || ev.defaultPrevented) return;
  if (!chatTasten.el.isConnected) { chatTasten = null; return; }
  chatTasten.f(ev);
});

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
export async function zeigeGespraeche(ziel, ctx) {
  aufraeumen();
  const liste = bereiche(ctx.items);
  const szenen = await ladeSzenen(ctx.lang);
  const szenenVon = b => szenen.find(x => x.nr === b.nr);
  ziel.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Überblick</button><span class="leise">${e(SPRACHEN[ctx.lang].name)}</span></div>
    <h1>Gespräche</h1>
    <div style="display:grid;gap:12px">
      ${liste.map(b => {
        const gelernt = b.saetze.filter(s => ctx.stand.get(s.key)?.started_at).length;
        return `<div class="kachel">
          <div class="zeile zwischen"><b>${b.nr}. ${e(b.titel)}</b><span class="leise">${gelernt} / ${b.saetze.length} Sätze gelernt</span></div>
          <div class="leise" style="margin:6px 0 10px">${e(b.situation)}</div>
          ${szenenVon(b) ? `
          <div class="zeile">
            ${szenenVon(b).schema ? `<button data-schema="${b.nr}">📋 Muster & Kontext</button>` : ''}
            <button class="haupt" data-chat="${b.nr}">▶ Gespräch starten</button>
            <button data-lernen="${b.nr}" ${gelernt < b.saetze.length ? '' : 'disabled'}>Sätze lernen (${b.saetze.length - gelernt})</button>
          </div>
          <div class="szenen-liste"><span class="leise klein-text">Szenen einzeln:</span>
            ${szenenVon(b).szenen.map(s => `<button class="klein" data-szene="${b.nr}" data-id="${e(s.id)}">${e(s.titel)}</button>`).join('')}
          </div>` : `
          <div class="zeile">
            <button data-dialog="${b.nr}">▶ Dialog</button>
            <button class="haupt" data-lernen="${b.nr}" ${gelernt < b.saetze.length ? '' : 'disabled'}>Sätze lernen (${b.saetze.length - gelernt})</button>
          </div>`}</div>`;
      }).join('')}
    </div>`;
  ziel.querySelector('[data-a=zurueck]').onclick = ctx.zurueck;
  const zurueckHier = { ...ctx, zurueck: () => zeigeGespraeche(ziel, ctx) };
  ziel.querySelectorAll('[data-dialog]').forEach(k => k.onclick = () => zeigeDialog(ziel, zurueckHier, liste.find(b => b.nr === Number(k.dataset.dialog))));
  ziel.querySelectorAll('[data-schema]').forEach(k => k.onclick = () => zeigeSchema(ziel, zurueckHier, szenen.find(x => x.nr === Number(k.dataset.schema))));
  ziel.querySelectorAll('[data-chat]').forEach(k => k.onclick = () => zeigeChat(ziel, zurueckHier, szenen.find(x => x.nr === Number(k.dataset.chat))));
  ziel.querySelectorAll('[data-szene]').forEach(k => k.onclick = () => zeigeChat(ziel, zurueckHier, szenen.find(x => x.nr === Number(k.dataset.szene)), k.dataset.id));
  ziel.querySelectorAll('[data-lernen]').forEach(k => k.onclick = () => {
    const b = liste.find(x => x.nr === Number(k.dataset.lernen));
    starteLektionen(ziel, zurueckHier, () => b.saetze.filter(s => !ctx.stand.get(s.key)?.started_at));
  });
}

function zeigeDialog(ziel, ctx, b) {
  aufraeumen();
  b = { ...b, saetze: b.saetze.filter(s => !s.d.muster) };   // Satzmuster sind keine Dialogzeilen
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
    const h = !ok && dialog.isConnected && ziel.querySelector('#audioHinweis');
    if (h) h.textContent = 'Für manche Sätze gibt es noch keine Aufnahme (scripts/audio_zh.js).';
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

// ── Gespräch als Chat ────────────────────────────────────────────────────────

function zeigeChat(ziel, ctx, bereich, szeneId = null) {
  aufraeumen();
  stopp();
  const sprache = SPRACHEN[ctx.lang].audio;
  const ein = () => einstellung();
  const p = ein().pedal;
  const T = k => `<span class="taste">${e(p[k].toUpperCase())}</span>`;
  const szene = szeneId ? bereich.szenen.find(s => s.id === szeneId) : null;
  ziel.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Gespräche</button><span class="leise">${e(bereich.titel)}${szene ? ' · ' + e(szene.titel) : ''}</span></div>
    <div class="chat-optionen">
      <button class="klein" data-a="reihenfolge" title="Wie die andere Person zuerst erscheint"></button>
      <button class="klein" data-a="zhuyin" title="Zhuyin unter dem Mandarin"></button>
    </div>
    <div class="chat" id="chat"></div>
    <div class="chat-leiste pedal3" id="leiste"></div>
    <p class="leise klein-text" id="audioHinweis"></p>`;
  const chat = ziel.querySelector('#chat');
  const leiste = ziel.querySelector('#leiste');
  let zeilen = [], i = -1, schritte = [], gezeigt = 0;

  const optionen = () => {
    ziel.querySelector('[data-a=reihenfolge]').textContent = ein().dialogReihenfolge === 'ton' ? '🎧 Ton zuerst' : '👁 Text zuerst';
    ziel.querySelector('[data-a=zhuyin]').textContent = ein().dialogZhuyin ? 'ㄅㄆㄇ an' : 'ㄅㄆㄇ aus';
    chat.classList.toggle('ohne-zhuyin', !ein().dialogZhuyin);
  };
  optionen();
  ziel.querySelector('[data-a=reihenfolge]').onclick = () => {
    speichereEinstellungen({ dialogReihenfolge: ein().dialogReihenfolge === 'ton' ? 'text' : 'ton' }); optionen();
  };
  ziel.querySelector('[data-a=zhuyin]').onclick = () => { speichereEinstellungen({ dialogZhuyin: !ein().dialogZhuyin }); optionen(); };
  ziel.querySelector('[data-a=zurueck]').onclick = () => { stopp(); chatTasten = null; ctx.zurueck(); };

  const sprich = async z => {
    if (await spiele(z.zh, sprache)) return;
    const h = chat.isConnected && ziel.querySelector('#audioHinweis');   // Chat evtl. schon verlassen
    if (h) h.textContent = 'Für diesen Satz gibt es noch keine Aufnahme.';
  };

  // Inhalt einer Blase; `sicht` = welche Stufen schon zu sehen sind.
  const innen = (z, sicht, nr) => {
    if (z.wer === 'info') return `<div class="chat-info${z.trenner ? ' trenner' : ''}">${e(z.de)}</div>`;
    const ton = `<button class="klein" data-ton="${nr}" aria-label="Anhören">🔊</button>`;
    const zh = sicht.has('zh') ? `<div class="zh"><span>${e(z.zh)}</span>${ton}</div><div class="zy">${e(zhuyinAusPinyin(z.py))}</div>` : '';
    if (z.wer === 'du') {
      // Oben steht auf Deutsch, was du sagen willst; das Mandarin kommt darunter.
      return `<div class="blase du${sicht.has('zh') ? '' : ' offen'}"><div class="wer">Du willst sagen</div><div class="de">${e(z.de)}</div>${zh}</div>`;
    }
    const warte = !sicht.has('zh') ? `<div class="warte">${ton}<span>hör zu …</span></div>` : '';
    return `<div class="blase andere"><div class="wer">${e(bereich.andere.zh)} · ${e(bereich.andere.de)}</div>${warte}${zh}${sicht.has('de') ? `<div class="de">${e(z.de)}</div>` : ''}</div>`;
  };
  const zeichne = () => {
    const el = chat.querySelector(`[data-i="${i}"]`);
    el.innerHTML = innen(zeilen[i], new Set(schritte.slice(0, gezeigt)), i);
    el.querySelectorAll('[data-ton]').forEach(k => k.onclick = () => sprich(zeilen[Number(k.dataset.ton)]));
    el.scrollIntoView({ block: 'end', behavior: 'smooth' });
  };

  const naechsteZeile = () => {
    i++;
    if (i >= zeilen.length) return ende();
    const z = zeilen[i];
    chat.insertAdjacentHTML('beforeend', `<div class="chat-zeile wer-${z.wer}" data-i="${i}"></div>`);
    schritte = stufen(z, ein().dialogReihenfolge);
    gezeigt = schritte.length ? 1 : 0;
    zeichne();
    if (z.wer === 'andere') sprich(z);
    if (!schritte.length) naechsteZeile();             // Info: gleich die nächste Zeile dazu
  };
  const weiter = () => {
    if (i >= zeilen.length) return start();
    if (gezeigt < schritte.length) {
      gezeigt++;
      zeichne();
      if (zeilen[i].wer === 'du' && schritte[gezeigt - 1] === 'zh') sprich(zeilen[i]);
      return;
    }
    naechsteZeile();
  };
  // A: „weiß ich“ — die ganze Zeile auf einmal zeigen.
  const alles = () => {
    if (i >= zeilen.length || gezeigt >= schritte.length) return;
    const zhSchonDa = schritte.slice(0, gezeigt).includes('zh');
    gezeigt = schritte.length;
    zeichne();
    if (zeilen[i].wer === 'du' && !zhSchonDa) sprich(zeilen[i]);
  };
  // C: die letzte Zeile nochmal hören (deine eigene erst, wenn ihr Mandarin da ist).
  const hoeren = () => {
    for (let k = Math.min(i, zeilen.length - 1); k >= 0; k--) {
      const z = zeilen[k];
      if (!z.zh || (z.wer === 'du' && k === i && !schritte.slice(0, gezeigt).includes('zh'))) continue;
      return sprich(z);
    }
  };
  const ende = () => {
    chat.insertAdjacentHTML('beforeend', `<div class="chat-info ende">${szene ? 'Alle Varianten durch.' : 'Gespräch zu Ende.'}</div>`);
    chat.lastElementChild.scrollIntoView({ block: 'end', behavior: 'smooth' });
    knoepfe();
  };
  const knoepfe = () => {
    leiste.innerHTML = i >= zeilen.length
      ? `<button class="haupt ganz" data-a="neu">${szene ? 'Nochmal' : 'Neues Gespräch'} ${T('anhoeren')}</button>`
      : `<button data-a="alles">Alles ${T('richtig')}</button>
         <button class="haupt" data-a="weiter">Weiter ${T('anhoeren')}</button>
         <button data-a="hoeren">🔊 ${T('falsch')}</button>`;
    leiste.querySelectorAll('[data-a]').forEach(k => k.onclick = () => ({ neu: start, alles, weiter, hoeren })[k.dataset.a]());
  };
  const start = () => {
    zeilen = szene ? szenenUebung(bereich, szeneId) : erzeugeGespraech(bereich);
    vorladen(zeilen.filter(z => z.zh).map(z => z.zh), sprache);
    chat.innerHTML = szene ? '' : `<div class="chat-info ort">📍 ${e(bereich.situation)}</div>`;
    i = -1;
    naechsteZeile();
    knoepfe();
  };

  chatTasten = {
    el: chat,
    f: ev => {
      const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
      if (k === p.anhoeren || k === 'Enter' || k === ' ' || k === 'ArrowRight') { ev.preventDefault(); weiter(); }
      else if (k === p.richtig) { ev.preventDefault(); alles(); }
      else if (k === p.falsch) {
        ev.preventDefault();
        if (i >= zeilen.length) { stopp(); chatTasten = null; ctx.zurueck(); } else hoeren();
      }
    },
  };
  start();
}

// ── Schema-Blatt: Satzmuster, Wörter, Kontext eines Bereichs ─────────────────
// Zum Lesen und Anhören vor dem Gespräch (Kilian, 13.12.2026). Die Muster
// gibt es zusätzlich als Karten bei „Sätze lernen“ (vorn Deutsch).

function zeigeSchema(ziel, ctx, bereich) {
  aufraeumen();
  stopp();
  const sprache = SPRACHEN[ctx.lang].audio;
  const s = bereich.schema;
  const zy = py => e(zhuyinAusPinyin(py));
  const ton = zh => `<button class="klein" data-spiel="${e(zh)}" aria-label="Anhören">🔊</button>`;
  const beispiele = s.muster.flatMap(m => schemaBeispiele(bereich, m));
  ziel.innerHTML = `
    <div class="schema-seite">
    <div class="kopf"><button class="klein" data-a="zurueck">← Gespräche</button><span class="leise">${e(bereich.titel)}</span></div>
    <h1>Muster &amp; Kontext</h1>
    <p class="leise">${e(s.einleitung || '')}</p>
    <div class="kachel schema-regel">${e(s.regel || '')}</div>
    <h2>Satzmuster</h2>
    <div class="schema-muster">${s.muster.map(m => `
      <div class="kachel">
        <div class="schema-kopf"><span class="cjk">${e(m.zh)}</span><span class="zy">${zy(m.py)}</span></div>
        <div><b>${e(m.de)}</b></div>
        ${m.antwort ? `<div class="leise">Antwort: <span class="cjk">${e(m.antwort)}</span></div>` : ''}
        ${schemaBeispiele(bereich, m).map(z => `
          <div class="schema-bsp"><span class="cjk">${e(z.zh)}</span> ${ton(z.zh)}
            <div class="zy">${zy(z.py)}</div><div class="leise">${e(z.de)}</div></div>`).join('')}
      </div>`).join('')}</div>
    <h2>Wörter</h2>
    <div>${(s.woerter || []).map(w => `
      <div class="schema-wort"><div><span class="cjk">${e(w.zh)}</span> ${ton(w.zh)}<div class="zy">${zy(w.py)}</div></div><div>${e(w.de)}</div></div>`).join('')}</div>
    <h2>Gut zu wissen</h2>
    <div style="display:grid;gap:10px">${(s.kontext || []).map(k => `<div class="kachel schema-kontext"><b>${e(k.titel)}</b><p>${e(k.text)}</p></div>`).join('')}</div>
    <div class="knoepfe" style="margin-top:16px"><button class="haupt" data-a="chat">▶ Gespräch starten</button></div>
    </div>`;
  vorladen([...beispiele.map(z => z.zh), ...(s.woerter || []).map(w => w.zh)], sprache);
  ziel.querySelectorAll('[data-spiel]').forEach(k => k.onclick = () => spiele(k.dataset.spiel, sprache));
  ziel.querySelector('[data-a=zurueck]').onclick = () => { stopp(); ctx.zurueck(); };
  ziel.querySelector('[data-a=chat]').onclick = () => zeigeChat(ziel, ctx, bereich);
  scrollTo(0, 0);
}
