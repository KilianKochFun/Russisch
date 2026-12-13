// Gespräche als eigener Lernpfad (Kilian, 13.12.2026).
//
// Ein Level ist ein Bereich (Grundlagen, Convenience Store, Essen bestellen,
// Sich vorstellen …; Daten: data/mandarin/dialoge.json). Darin:
//   1. Muster  — typische Sätze mit Lücke, Karten mit SRS (vorn Deutsch)
//   2. Wörter  — die Wörter des Bereichs, Karten mit SRS (vorn Deutsch)
//   3. Dialog  — Gespräche als Chat, ohne SRS
// Jede Stufe wird frei, wenn ⌈90 %⌉ der vorigen einmal Guru waren. Das Level
// ist geschafft nach 3 ganzen Gesprächen mit mindestens 80 % der eigenen
// Zeilen gewusst; dann wird das nächste Level frei (Logik: js/dialoge.js).
//
// Chat: links spricht die andere Person (Ton zuerst oder Text zuerst, dann
// Deutsch), rechts steht oben auf Deutsch, was du sagen willst — überlegen,
// B deckt das Mandarin auf, dann selbst bewerten: A gewusst, C nicht gewusst.
// Bei der anderen Person: A alles zeigen, B weiter, C nochmal hören.
// „Muster & Kontext“ ist das Schema-Blatt eines Bereichs zum Nachlesen.

import { escapeHtml as e } from './html.js';
import { SPRACHEN } from './sprachen.js';
import { spiele, stopp, vorladen } from './audio.js';
import { starteLektionen, starteWiederholung } from './lernen.js';
import { faellig } from './freischalten.js';
import { aufraeumen } from './karte.js';
import { einstellung, speichereEinstellungen } from './daten.js';
import { zhuyinAusPinyin } from './zhuyin.js';
import { anzeigeHtml } from './sprachen.js';
import { STUFEN } from './srs.js';
import { stufenAnteil } from './statistik.js';
import { erzeugeGespraech, szenenUebung, stufen, schemaBeispiele, lernpfad, gespraechGeschafft, ERFOLGE_NOETIG, QUOTE_NOETIG } from './dialoge.js';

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

export function hatGespraeche(items) { return items.some(i => i.typ === 'muster' || i.typ === 'gwort'); }

const erfolgeVon = () => einstellung().gespraechErfolge || {};
const prozentBalken = (n, von, typ) => `<div class="balken duenn"><div class="typ-bg-${typ}" style="width:${von ? 100 * Math.min(n, von) / von : 100}%"></div></div>`;

// ── Übersicht: ein Kärtchen je Level, antippen öffnet das Level ──────────────

// ctx: wie in lernen.js, dazu zurueck() zum Überblick
export async function zeigeGespraeche(ziel, ctx) {
  aufraeumen();
  const szenen = await ladeSzenen(ctx.lang);
  const pfad = lernpfad(szenen, ctx.items, ctx.stand, erfolgeVon());
  const aktuell = pfad.find(p => p.aktuell);
  const mini = (name, n, von, typ, zu) => `<div class="level-mini-teil${zu ? ' zu' : ''}"><span>${name}</span><b>${zu ? '🔒' : `${n} / ${von}`}</b>${prozentBalken(zu ? 0 : n, von, typ)}</div>`;
  ziel.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Überblick</button><span class="leise">${e(SPRACHEN[ctx.lang].name)}</span></div>
    <h1>Gespräche${aktuell ? ` · Level ${aktuell.nr}` : ''}</h1>
    <p class="leise">Je Level erst die Muster, dann die Wörter, dann der Dialog. Antippen öffnet das Level.</p>
    <div class="level-liste">
      ${pfad.map(p => p.frei ? `
        <button class="kachel level-karte" data-level="${p.nr}">
          <div class="zeile zwischen"><b>Level ${p.nr} · ${e(p.titel)}</b><span class="leise klein-text">${p.geschafft ? '✓ geschafft' : 'aktuell'}</span></div>
          <div class="level-mini">
            ${mini('Muster', p.muster.guru, p.muster.gesamt, 'muster', false)}
            ${mini('Wörter', p.woerter.guru, p.woerter.gesamt, 'gwort', !p.woerterFrei)}
            ${mini('Dialog', p.erfolge, ERFOLGE_NOETIG, 'dialog', !p.dialogFrei)}
          </div>
        </button>` : `
        <div class="kachel gesperrt-level"><b>🔒 Level ${p.nr} · ${e(p.titel)}</b>
          <div class="leise klein-text">wird frei, wenn Level ${p.nr - 1} geschafft ist</div></div>`).join('')}
    </div>`;
  ziel.querySelector('[data-a=zurueck]').onclick = ctx.zurueck;
  ziel.querySelectorAll('[data-level]').forEach(k => k.onclick = () => zeigeLevel(ziel, ctx, Number(k.dataset.level)));
}

// ── Ein Level: Kästen mit Balken und Kacheln wie das Level-Widget ────────────

async function zeigeLevel(ziel, ctx, nr) {
  aufraeumen();
  const szenen = await ladeSzenen(ctx.lang);
  const b = szenen.find(x => x.nr === nr);
  const p = lernpfad(szenen, ctx.items, ctx.stand, erfolgeVon()).find(x => x.nr === nr);
  const naechstes = szenen.filter(x => x.nr > nr).sort((x, y) => x.nr - y.nr)[0];
  const liste = typ => ctx.items.filter(i => i.typ === typ && i.d.bereich === nr).sort((x, y) => x.position - y.position);
  // Kachel wie im Überblick: Balken bis Guru; wer einmal Guru war, ist fertig.
  const kachel = (i, frei) => {
    const st = ctx.stand.get(i.key);
    const klasse = !frei ? 'gesperrt' : st?.burned_at ? 'gebrannt' : st?.passed_at != null ? 'bestanden' : st?.started_at ? 'stufe' : 'frei';
    const titel = st?.started_at ? STUFEN[st.srs].name : frei ? 'Lektion offen' : 'gesperrt';
    return `<button class="mini typ-${i.typ} ${klasse}" data-key="${e(i.key)}" title="${e(titel)} · ${e(i.d.de)}"${klasse === 'stufe' ? ` style="--s:${stufenAnteil(st)}"` : ''}>${anzeigeHtml(i)}</button>`;
  };
  const kasten = (typ, name, n, von, zu) => `<div class="kasten typ-rand-${typ}"><span>${name}</span><b>${zu ? '🔒' : `${n} / ${von}`}</b>${prozentBalken(zu ? 0 : n, von, typ)}</div>`;
  const status = !p.woerterFrei ? `Noch <b>${p.muster.noetig - p.muster.guru}</b> Muster auf Guru, dann kommen die Wörter.`
    : !p.dialogFrei ? `Noch <b>${p.woerter.noetig - p.woerter.guru}</b> Wörter auf Guru, dann kommt der Dialog.`
    : !p.geschafft ? `Noch <b>${ERFOLGE_NOETIG - p.erfolge}</b> ${ERFOLGE_NOETIG - p.erfolge === 1 ? 'Gespräch' : 'Gespräche'} mit mindestens ${Math.round(QUOTE_NOETIG * 100)} %${naechstes ? ` bis Level ${naechstes.nr}` : ''}.`
    : 'Geschafft — üben kannst du jederzeit weiter.';
  const punkte = Array.from({ length: ERFOLGE_NOETIG }, (_, k) => `<i class="${k < p.erfolge ? 'voll' : ''}"></i>`).join('');
  // Muster und Wörter sind normale Karten: oben Lektionen und Wiederholungen
  // wie auf der Startseite (nur dieses Level). Der Dialog hat seinen eigenen Block.
  const levelItems = ctx.items.filter(i => (i.typ === 'muster' || i.typ === 'gwort') && i.d.bereich === nr);
  const neu = () => {
    const q = lernpfad(szenen, ctx.items, ctx.stand, erfolgeVon()).find(x => x.nr === nr);
    return [...q.muster.neu, ...(q.woerterFrei ? q.woerter.neu : [])];
  };
  const nLekt = neu().length;
  const nWdh = faellig(levelItems, ctx.stand, Date.now()).length;
  const lektHinweis = !p.woerterFrei ? `<small>Wörter kommen nach ${p.muster.noetig} Mustern auf Guru</small>` : '';
  const abschnitt = (titel, rechts = '') => `<div class="level-abschnitt"><h4>${titel}</h4>${rechts}</div>`;
  const wartet = text => `<span class="leise klein-text">🔒 ${text}</span>`;
  ziel.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Gespräche</button>
      ${b.schema ? '<button class="klein" data-a="schema">📋 Muster &amp; Kontext</button>' : ''}</div>
    <h1>Level ${nr} · ${e(b.titel)}</h1>
    <p class="leise">${e(b.situation)}</p>
    <section class="kachel widget breit lernen level-lernen">
      <div class="zahlen">
        <button class="zahl lektion" data-a="lekt" ${nLekt ? '' : 'disabled'}><b>${nLekt}</b>Lektionen${lektHinweis}</button>
        <button class="zahl wdh" data-a="wdh" ${nWdh ? '' : 'disabled'}><b>${nWdh}</b>Wiederholungen</button>
      </div>
    </section>
    <section class="kachel widget level-seite">
      <div class="kaesten">
        ${kasten('muster', '句型 Muster', p.muster.guru, p.muster.gesamt, false)}
        ${kasten('gwort', '生詞 Wörter', p.woerter.guru, p.woerter.gesamt, !p.woerterFrei)}
        ${kasten('dialog', '對話 Dialog', p.erfolge, ERFOLGE_NOETIG, !p.dialogFrei)}
      </div>
      <p class="klein-text">${status}</p>
      ${abschnitt('句型 Muster')}
      <div class="kacheln">${liste('muster').map(i => kachel(i, true)).join('')}</div>
      ${abschnitt('生詞 Wörter', p.woerterFrei ? '' : wartet('nach den Mustern'))}
      <div class="kacheln">${liste('gwort').map(i => kachel(i, p.woerterFrei)).join('')}</div>
    </section>
    <section class="kachel widget level-seite">
      ${abschnitt('對話 Dialog', p.dialogFrei ? '' : wartet('nach den Wörtern'))}
      ${p.dialogFrei ? '<button class="haupt breit-knopf level-dialog-knopf" data-a="chat">▶ Gespräch starten</button>' : ''}
      <div class="dialog-punkte"><span class="punkte">${punkte}</span><span class="leise klein-text">${p.erfolge} / ${ERFOLGE_NOETIG} Gespräche mit ≥ ${Math.round(QUOTE_NOETIG * 100)} %</span></div>
      ${p.dialogFrei ? `<div class="szenen-liste"><span class="leise klein-text">Szenen einzeln üben:</span>
        ${b.szenen.map(s => `<button class="klein" data-szene="${e(s.id)}">${e(s.titel)}</button>`).join('')}</div>` : ''}
    </section>`;
  const hier = { ...ctx, zurueck: () => zeigeLevel(ziel, ctx, nr) };
  ziel.querySelector('[data-a=zurueck]').onclick = () => zeigeGespraeche(ziel, ctx);
  ziel.querySelector('[data-a=chat]')?.addEventListener('click', () => zeigeChat(ziel, hier, b));
  ziel.querySelector('[data-a=schema]')?.addEventListener('click', () => zeigeSchema(ziel, hier, b));
  ziel.querySelectorAll('[data-szene]').forEach(k => k.onclick = () => zeigeChat(ziel, hier, b, k.dataset.szene));
  ziel.querySelectorAll('.kacheln [data-key]').forEach(k => k.onclick = () => ctx.oeffne?.(k.dataset.key));
  // Lektionen: erst die Muster, dann (wenn frei) die Wörter — immer frisch gerechnet.
  ziel.querySelector('[data-a=lekt]').onclick = () => starteLektionen(ziel, hier, neu);
  // Wiederholungen: nur die fälligen Karten dieses Levels (laufen auch in den normalen mit).
  ziel.querySelector('[data-a=wdh]').onclick = () => starteWiederholung(ziel, { ...hier, items: levelItems });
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
    <div class="kopf"><button class="klein" data-a="zurueck">← Gespräche</button><span class="leise">Level ${bereich.nr} · ${e(bereich.titel)}${szene ? ' · ' + e(szene.titel) : ''}</span></div>
    <div class="chat-optionen">
      <button class="klein" data-a="reihenfolge" title="Wie die andere Person zuerst erscheint"></button>
      <button class="klein" data-a="zhuyin" title="Zhuyin unter dem Mandarin"></button>
      <span class="leise klein-text" id="stand"></span>
    </div>
    <div class="chat" id="chat"></div>
    <div class="chat-leiste pedal3" id="leiste"></div>
    <p class="leise klein-text" id="audioHinweis"></p>`;
  const chat = ziel.querySelector('#chat');
  const leiste = ziel.querySelector('#leiste');
  let zeilen = [], i = -1, schritte = [], gezeigt = 0, gewusst = 0, bewertet = 0;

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
  const raus = () => { stopp(); chatTasten = null; ctx.zurueck(); };
  ziel.querySelector('[data-a=zurueck]').onclick = raus;
  const standAnzeigen = () => { ziel.querySelector('#stand').textContent = bewertet ? `${gewusst} / ${bewertet} gewusst` : ''; };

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
      const urteil = z.gewusst == null ? '' : `<span class="urteil ${z.gewusst ? 'ja' : 'nein'}">${z.gewusst ? '✓ gewusst' : '✗ nicht gewusst'}</span>`;
      // Oben steht auf Deutsch, was du sagen willst; das Mandarin kommt darunter.
      return `<div class="blase du${sicht.has('zh') ? '' : ' offen'}"><div class="wer">Du willst sagen ${urteil}</div><div class="de">${e(z.de)}</div>${zh}</div>`;
    }
    const warte = !sicht.has('zh') ? `<div class="warte">${ton}<span>hör zu …</span></div>` : '';
    return `<div class="blase andere"><div class="wer">${e(bereich.andere.zh)} · ${e(bereich.andere.de)}</div>${warte}${zh}${sicht.has('de') ? `<div class="de">${e(z.de)}</div>` : ''}</div>`;
  };
  const zeichne = (k = i, rollen = true) => {
    const el = chat.querySelector(`[data-i="${k}"]`);
    el.innerHTML = innen(zeilen[k], new Set(k === i ? schritte.slice(0, gezeigt) : ['zh', 'de']), k);
    el.querySelectorAll('[data-ton]').forEach(b => b.onclick = () => sprich(zeilen[Number(b.dataset.ton)]));
    if (rollen) el.scrollIntoView({ block: 'end', behavior: 'smooth' });
  };

  // Zustand der aktuellen Zeile: andere | du-zu (nur Deutsch) | du-bewerten | ende
  const zustand = () => {
    if (i >= zeilen.length) return 'ende';
    if (zeilen[i].wer !== 'du') return 'andere';
    return gezeigt < schritte.length ? 'du-zu' : 'du-bewerten';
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
  // B: nächster Schritt — bei der anderen Person aufdecken bzw. weiter, bei dir aufdecken.
  const weiter = () => {
    const zu = zustand();
    if (zu === 'ende') return start();
    if (zu === 'du-bewerten') return sprich(zeilen[i]);  // erst bewerten; B spielt nochmal ab
    if (gezeigt < schritte.length) {
      gezeigt++;
      zeichne();
      if (zeilen[i].wer === 'du' && schritte[gezeigt - 1] === 'zh') sprich(zeilen[i]);
    } else naechsteZeile();
    knoepfe();
  };
  // A bei der anderen Person: „weiß ich“ — die ganze Zeile auf einmal zeigen.
  const alles = () => {
    if (zustand() !== 'andere' || gezeigt >= schritte.length) return;
    gezeigt = schritte.length;
    zeichne();
    knoepfe();
  };
  // Eigene Zeile selbst bewerten (A gewusst, C nicht gewusst), dann gleich weiter.
  const bewerte = ja => {
    if (zustand() !== 'du-bewerten') return;
    zeilen[i].gewusst = ja;
    bewertet++; if (ja) gewusst++;
    zeichne(i, false);
    standAnzeigen();
    naechsteZeile();
    knoepfe();
  };
  // C: die letzte Zeile nochmal hören (deine eigene erst, wenn ihr Mandarin da ist).
  const hoeren = () => {
    for (let k = Math.min(i, zeilen.length - 1); k >= 0; k--) {
      const z = zeilen[k];
      if (!z.zh || (z.wer === 'du' && k === i && zustand() === 'du-zu')) continue;
      return sprich(z);
    }
  };

  const ende = () => {
    let text = szene ? 'Alle Varianten durch.' : 'Gespräch zu Ende.';
    if (bewertet) text += ` Du wusstest ${gewusst} von ${bewertet} (${Math.round(100 * gewusst / bewertet)} %).`;
    // Nur ganze Gespräche zählen fürs Level — und erst, wenn der Dialog frei ist.
    if (!szene) {
      const p = lernpfad(szenenDaten || [], ctx.items, ctx.stand, erfolgeVon()).find(x => x.nr === bereich.nr);
      if (p?.dialogFrei && !p.geschafft) {
        if (gespraechGeschafft(gewusst, bewertet)) {
          const n = (erfolgeVon()[bereich.nr] || 0) + 1;
          speichereEinstellungen({ gespraechErfolge: { ...erfolgeVon(), [bereich.nr]: n } });
          const naechstes = (szenenDaten || []).filter(b => b.nr > bereich.nr).sort((a, b) => a.nr - b.nr)[0];
          text += n >= ERFOLGE_NOETIG
            ? ` 🎉 Level ${bereich.nr} geschafft!${naechstes ? ` Level ${naechstes.nr} (${naechstes.titel}) ist jetzt frei.` : ''}`
            : ` Geschafft: ${n} / ${ERFOLGE_NOETIG} Gespräche.`;
        } else if (bewertet) text += ` Fürs Level zählen Gespräche ab ${Math.round(QUOTE_NOETIG * 100)} %.`;
      }
    }
    chat.insertAdjacentHTML('beforeend', `<div class="chat-info ende">${e(text)}</div>`);
    chat.lastElementChild.scrollIntoView({ block: 'end', behavior: 'smooth' });
  };
  const knoepfe = () => {
    const zu = zustand();
    leiste.innerHTML = zu === 'ende'
      ? `<button class="haupt ganz" data-a="neu">${szene ? 'Nochmal' : 'Neues Gespräch'} ${T('anhoeren')}</button>`
      : zu === 'du-bewerten'
        ? `<button class="ok" data-a="ja">Gewusst ${T('richtig')}</button>
           <button data-a="selbst">🔊 ${T('anhoeren')}</button>
           <button class="nein" data-a="nein">Nicht gewusst ${T('falsch')}</button>`
        : zu === 'du-zu'
          ? `<span></span><button class="haupt" data-a="weiter">Aufdecken ${T('anhoeren')}</button><button data-a="hoeren">🔊 ${T('falsch')}</button>`
          : `<button data-a="alles">Alles ${T('richtig')}</button>
             <button class="haupt" data-a="weiter">Weiter ${T('anhoeren')}</button>
             <button data-a="hoeren">🔊 ${T('falsch')}</button>`;
    leiste.querySelectorAll('[data-a]').forEach(k => k.onclick = () => ({
      neu: start, alles, weiter, hoeren, ja: () => bewerte(true), nein: () => bewerte(false), selbst: () => sprich(zeilen[i]),
    })[k.dataset.a]());
  };
  const start = () => {
    zeilen = szene ? szenenUebung(bereich, szeneId) : erzeugeGespraech(bereich);
    vorladen(zeilen.filter(z => z.zh).map(z => z.zh), sprache);
    chat.innerHTML = szene ? '' : `<div class="chat-info ort">📍 ${e(bereich.situation)}</div>`;
    i = -1; gewusst = 0; bewertet = 0;
    standAnzeigen();
    naechsteZeile();
    knoepfe();
  };

  chatTasten = {
    el: chat,
    f: ev => {
      const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
      const zu = zustand();
      const taste = k === p.richtig ? 'A' : k === p.anhoeren || k === 'Enter' || k === ' ' || k === 'ArrowRight' ? 'B' : k === p.falsch ? 'C' : null;
      if (!taste) return;
      ev.preventDefault();
      if (zu === 'ende') { if (taste === 'B') start(); else if (taste === 'C') raus(); return; }
      if (zu === 'du-bewerten') { if (taste === 'A') bewerte(true); else if (taste === 'C') bewerte(false); else sprich(zeilen[i]); return; }
      if (taste === 'B') weiter();
      else if (taste === 'A') alles();
      else hoeren();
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
  // „Gespräch starten“ nur, wenn der Dialog dieses Levels schon frei ist.
  const dialogFrei = lernpfad(szenenDaten || [], ctx.items, ctx.stand, erfolgeVon()).find(x => x.nr === bereich.nr)?.dialogFrei;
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
    ${dialogFrei ? '<div class="knoepfe" style="margin-top:16px"><button class="haupt" data-a="chat">▶ Gespräch starten</button></div>' : ''}
    </div>`;
  vorladen([...beispiele.map(z => z.zh), ...(s.woerter || []).map(w => w.zh)], sprache);
  ziel.querySelectorAll('[data-spiel]').forEach(k => k.onclick = () => spiele(k.dataset.spiel, sprache));
  ziel.querySelector('[data-a=zurueck]').onclick = () => { stopp(); ctx.zurueck(); };
  ziel.querySelector('[data-a=chat]')?.addEventListener('click', () => zeigeChat(ziel, ctx, bereich));
  scrollTo(0, 0);
}
