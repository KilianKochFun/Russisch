// Gespräche als eigener Bereich (Kilian, 13. und 25.12.2026).
//
// Ein Level ist eine Situation (Grundlagen, Convenience Store, Essen bestellen,
// Sich vorstellen …; aus der Datenbank, ladeGespraeche in js/daten.js). Darin:
//   1. Muster  — typische Sätze mit Lücke, Karten mit SRS (vorn Deutsch)
//   2. Wörter  — die Wörter der Situation, Karten mit SRS (vorn Deutsch)
//   3. Dialog  — Gespräche als Chat, ohne SRS
// Jede Stufe wird frei, wenn ⌈90 %⌉ der vorigen einmal Guru waren. Das Level
// ist geschafft nach 3 ganzen Gesprächen mit mindestens 80 % der eigenen
// Zeilen gewusst; dann wird das nächste Level frei (Logik: js/dialoge.js).
//
// Der Überblick mit Lektionen, Wiederholungen und Level-Fortschritt ist
// derselbe wie bei den Vokabeln (app.js, widgets.js). Hier stehen die drei
// Bildschirme, die es nur bei Gesprächen gibt:
//   zeigeLesen  — alle Dialoge eines Levels zum Durchlesen, auch gesperrte
//   zeigeChat   — das Gespräch üben (sobald 90 % der Karten des Levels sitzen)
//   zeigeSchema — „Muster & Kontext“, das Schema-Blatt zum Nachlesen
//
// Chat: links spricht die andere Person (Ton zuerst oder Text zuerst, dann
// Deutsch), rechts steht oben auf Deutsch, was du sagen willst — überlegen,
// B deckt das Mandarin auf, dann selbst bewerten: A gewusst, C nicht gewusst.
// Bei der anderen Person: A alles zeigen, B weiter, C nochmal hören.

import { escapeHtml as e } from './html.js';
import { SPRACHEN } from './sprachen.js';
import { spiele, stopp, vorladen } from './audio.js';
import { aufraeumen } from './karte.js';
import { einstellung, speichereEinstellungen } from './daten.js';
import { zhuyinAusPinyin } from './zhuyin.js';
import { fragenBlock, verdrahteFragen, szeneKey } from './fragen.js';
import { hoerFortschritt } from './hoeren.js';
import { deutschHtml, deutschSchalter } from './saetze.js';
import { erzeugeGespraech, szenenUebung, leseSzenen, stufen, schemaBeispiele, lernpfad, gespraechGeschafft, ERFOLGE_NOETIG, QUOTE_NOETIG } from './dialoge.js';

// Tasten nur, solange der Chat zu sehen ist.
let chatTasten = null;
addEventListener('keydown', ev => {
  if (!chatTasten || ev.defaultPrevented) return;
  if (!chatTasten.el.isConnected) { chatTasten = null; return; }
  chatTasten.f(ev);
});

const erfolgeVon = () => einstellung().gespraechErfolge || {};
// Der Lernpfad aus dem aktuellen Stand; `z`: { szenen, stuecke, items, stand }
export const pfadVon = z => lernpfad(z.szenen, z.items, z.stand, erfolgeVon(), hoerFortschritt(z.stuecke), einstellung().gespraechLevel || 1);
const zhuyinKnopf = () => (einstellung().dialogZhuyin ? 'ㄅㄆㄇ an' : 'ㄅㄆㄇ aus');

// ── Dialoge durchlesen ───────────────────────────────────────────────────────

// Alle Szenen mit allen Varianten, ganz aufgedeckt. Zählt nicht fürs Level und
// geht deshalb auch, solange das Level noch gesperrt ist (Kilian, 25.12.2026).
// `szeneId`: dorthin springen (aus der Fragenliste).
export function zeigeLesen(ziel, ctx, bereich, szeneId = null) {
  aufraeumen();
  stopp();
  const sprache = SPRACHEN[ctx.lang].audio;
  const szenen = leseSzenen(bereich);
  const blase = z => {
    if (z.wer === 'info') return `<div class="chat-zeile"><div class="chat-info">${e(z.de)}</div></div>`;
    const wer = z.wer === 'du' ? 'Du' : `${e(bereich.andere.zh)} · ${e(bereich.andere.de)}`;
    return `<div class="chat-zeile"><div class="blase ${z.wer}">
      <div class="wer">${wer}${z.beispiel ? ' · Beispiel, wechselt je nach Einkauf' : ''}</div>
      <div class="zh"><span>${e(z.zh)}</span><button class="klein" data-ton data-spiel="${e(z.zh)}" aria-label="Anhören">🔊</button></div>
      <div class="zy">${e(zhuyinAusPinyin(z.py))}</div>
      ${deutschHtml(z.de, 'de')}</div></div>`;
  };
  ziel.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Zurück</button>
      <span class="kopf-schalter">${deutschSchalter()}<button class="klein" data-a="zhuyin" title="Zhuyin unter dem Mandarin">${zhuyinKnopf()}</button></span></div>
    <h1>Level ${bereich.nr} · ${e(bereich.titel)}</h1>
    <p class="leise">${e(bereich.situation)} Beim Üben kommt aus jeder Szene zufällig eine Variante, manche Szenen fallen auch weg.</p>
    <p class="leise quelle-kopf">Quelle: KI, Gespräche und Übersetzungen</p>
    <div class="szenen-liste">${szenen.map(s => `<button class="klein" data-hin="${e(s.id)}">${e(s.titel)}</button>`).join('')}</div>
    <div class="lesen${einstellung().dialogZhuyin ? '' : ' ohne-zhuyin'}">${szenen.map(s => `
      <section class="kachel" data-lese-szene="${e(s.id)}">
        <h2>${e(s.titel)}</h2>
        ${s.varianten.map((v, n) => `${s.varianten.length > 1 ? `<div class="lese-variante leise klein-text">Variante ${n + 1}</div>` : ''}
          <div class="chat">${v.map(blase).join('')}</div>`).join('')}
        ${fragenBlock(ctx, szeneKey(bereich.nr, s.id))}
      </section>`).join('')}</div>`;
  const lesen = ziel.querySelector('.lesen');
  const hin = id => lesen.querySelector(`[data-lese-szene="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'start' });
  ziel.querySelector('[data-a=zurueck]').onclick = () => { stopp(); ctx.zurueck(); };
  ziel.querySelector('[data-a=zhuyin]').onclick = ev => {
    speichereEinstellungen({ dialogZhuyin: !einstellung().dialogZhuyin });
    ev.target.textContent = zhuyinKnopf();
    lesen.classList.toggle('ohne-zhuyin', !einstellung().dialogZhuyin);
  };
  ziel.querySelectorAll('[data-hin]').forEach(k => k.onclick = () => hin(k.dataset.hin));
  lesen.addEventListener('click', ev => { const k = ev.target.closest('[data-spiel]'); if (k) spiele(k.dataset.spiel, sprache); });
  verdrahteFragen(lesen, ctx, key => `${bereich.titel}: ${szenen.find(s => szeneKey(bereich.nr, s.id) === key)?.titel || ''}`);
  scrollTo(0, 0);
  if (szeneId) hin(szeneId);
}

// ── Gespräch als Chat ────────────────────────────────────────────────────────

export function zeigeChat(ziel, ctx, bereich, szeneId = null) {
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
    ziel.querySelector('[data-a=zhuyin]').textContent = zhuyinKnopf();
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
    // Nur ganze Gespräche zählen fürs Level.
    if (!szene) {
      const p = pfadVon(ctx).find(x => x.nr === bereich.nr);
      if (p?.dialogeFrei && p.erfolge < ERFOLGE_NOETIG) {
        if (gespraechGeschafft(gewusst, bewertet)) {
          const n = (erfolgeVon()[bereich.nr] || 0) + 1;
          speichereEinstellungen({ gespraechErfolge: { ...erfolgeVon(), [bereich.nr]: n } });
          text += ` Geschafft: ${n} / ${ERFOLGE_NOETIG} Gespräche${n >= ERFOLGE_NOETIG ? ' ✓' : ''}.`;
          ctx.nachSpeichern?.();                      // meldet, wenn damit das Level geschafft ist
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
// gibt es zusätzlich als Karten (vorn Deutsch).

export function zeigeSchema(ziel, ctx, bereich) {
  aufraeumen();
  stopp();
  const sprache = SPRACHEN[ctx.lang].audio;
  const s = bereich.schema;
  const zy = py => e(zhuyinAusPinyin(py));
  const ton = zh => `<button class="klein" data-spiel="${e(zh)}" aria-label="Anhören">🔊</button>`;
  const beispiele = s.muster.flatMap(m => schemaBeispiele(bereich, m));
  // „Gespräch starten“ nur, wenn die Dialoge dieses Levels schon offen sind.
  const frei = pfadVon(ctx).find(x => x.nr === bereich.nr)?.dialogeFrei;
  ziel.innerHTML = `
    <div class="schema-seite">
    <div class="kopf"><button class="klein" data-a="zurueck">← Gespräche</button><span class="leise">${e(bereich.titel)}</span></div>
    <h1>Muster &amp; Kontext</h1>
    <p class="leise">${e(s.einleitung || '')}</p>
    <p class="leise quelle-kopf">Quelle: KI, außer wo etwas anderes steht</p>
    <div class="kachel schema-regel">${e(s.regel || '')}</div>
    <div class="satz-kopf"><h2>Satzmuster</h2>${deutschSchalter()}</div>
    <div class="schema-muster">${s.muster.map(m => `
      <div class="kachel">
        <div class="schema-kopf"><span class="cjk">${e(m.zh)}</span><span class="zy">${zy(m.py)}</span></div>
        <div><b>${e(m.de)}</b></div>
        ${m.antwort ? `<div class="leise">Antwort: <span class="cjk">${e(m.antwort)}</span></div>` : ''}
        ${schemaBeispiele(bereich, m).map(z => `
          <div class="schema-bsp"><span class="cjk">${e(z.zh)}</span> ${ton(z.zh)}
            <div class="zy">${zy(z.py)}</div>${deutschHtml(z.de)}</div>`).join('')}
      </div>`).join('')}</div>
    <h2>Wörter</h2>
    <div>${(s.woerter || []).map(w => `
      <div class="schema-wort"><div><span class="cjk">${e(w.zh)}</span> ${ton(w.zh)}<div class="zy">${zy(w.py)}</div></div><div>${e(w.de)}</div></div>`).join('')}</div>
    <h2>Gut zu wissen</h2>
    <div style="display:grid;gap:10px">${(s.kontext || []).map(k => `<div class="kachel schema-kontext"><b>${e(k.titel)}</b><p>${e(k.text)}</p>
      <p class="leise satz-quelle">Quelle: ${k.quelle ? `<a href="${e(k.quelle.url)}" target="_blank" rel="noopener">${e(k.quelle.name)}</a>` : 'KI'}</p></div>`).join('')}</div>
    ${frei ? '<div class="knoepfe" style="margin-top:16px"><button class="haupt" data-a="chat">▶ Gespräch starten</button></div>' : ''}
    </div>`;
  vorladen([...beispiele.map(z => z.zh), ...(s.woerter || []).map(w => w.zh)], sprache);
  ziel.querySelectorAll('[data-spiel]').forEach(k => k.onclick = () => spiele(k.dataset.spiel, sprache));
  ziel.querySelector('[data-a=zurueck]').onclick = () => { stopp(); ctx.zurueck(); };
  ziel.querySelector('[data-a=chat]')?.addEventListener('click', () => zeigeChat(ziel, ctx, bereich));
  scrollTo(0, 0);
}
