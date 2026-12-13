// Eine Lernkarte: zeigt eine Frage (Bedeutung oder Lesung) zu einem Item und
// nimmt die Antwort entgegen — getippt oder per Pedal selbst bewertet.
//
// Der Knopf oben rechts wechselt zwischen den Modi, ohne dass die Frage
// verbraucht wird. Tastatur: Im Tippmodus Enter = abschicken/weiter. Im
// Pedalmodus die drei belegten Tasten (richtig, anhören, falsch); vorn deckt
// jede davon auf.
//
// Die Knöpfe stehen immer an derselben Stelle: eine Reihe direkt unter der
// Frage bzw. dem Eingabefeld, Lösung und Info kommen darunter. So bleibt beim
// Antippen alles an seinem Platz (Aufdecken → Richtig/🔊/Falsch → Weiter).
// Links → rechts entspricht Pedal A, B, C.
//
// Nach einer falschen Antwort steht oben rechts „↩ Zurück“ (Pedal C): nimmt
// die Antwort zurück, die Frage ist wieder offen (Tippfehler, falsches Pedal).

import { escapeHtml as e } from './html.js';
import { SPRACHEN, FRAGE_TITEL, anzeigeHtml, zeichenKlasse, typName } from './sprachen.js';
import { pruefe, erwartet } from './pruefen.js';
import { tippeZhuyin } from './zhuyin.js';
import { infoHtml, audioText } from './info.js';
import { spiele, stopp } from './audio.js';
import { einstellung } from './daten.js';

let tastenHandler = null;
addEventListener('keydown', ev => { if (tastenHandler && !ev.defaultPrevented) tastenHandler(ev); });
export function tastenAus() { tastenHandler = null; }

const istMandarinLesung = (item, frage) => frage === 'lesung' && (item.typ === 'character' || item.typ === 'word');

function vorderseite(item, lang, frage, kopfRechts) {
  const typTitel = typName(lang, item.typ);
  const klasse = zeichenKlasse(item);
  const frageTitel = item.typ === 'alfabe' ? 'Aussprache' : FRAGE_TITEL[frage];
  return `
    <div class="vorn">
      <span class="typ">${e(typTitel)}</span>
      <div class="kopf-rechts">${kopfRechts}</div>
      <div class="zeichen ${klasse}">${anzeigeHtml(item)}</div>
    </div>
    <div class="frage ${frage}">${e(frageTitel)}?</div>`;
}

// opt: { item, frage, lang, alle, modus, oben (HTML über der Karte),
//        onAntwort(richtig), onZurueck() → true, wenn zurückgenommen,
//        onWeiter(), onModus(neu) }
export function zeigeKarte(ziel, opt) {
  const { item, frage, lang, alle } = opt;
  const ein = einstellung();
  // Sätze werden immer selbst bewertet; der Knopf zeigt das nur an.
  const modus = item.selbstBewerten ? 'pedal' : opt.modus;
  const taste = k => `<span class="taste">${e(ein.pedal[k].toUpperCase())}</span>`;
  const modusKnopf = item.selbstBewerten
    ? '<span class="modus-label" title="Sätze werden immer selbst bewertet">selbst bewerten</span>'
    : `<button class="klein" data-a="modus" title="Eingabe umschalten">${modus === 'tippen' ? '⌨ Tippen' : '🦶 Pedal'}</button>`;
  const zurueckKnopf = `<button class="klein" data-a="zurueck" hidden title="Antwort zurücknehmen und neu beantworten">↩ Zurück ${taste('falsch')}</button>`;
  const ton = audioText(item, lang);
  const sprich = () => ton && spiele(ton, SPRACHEN[lang].audio);
  const tasteVon = ev => (ev.key.length === 1 ? ev.key.toLowerCase() : ev.key);
  let beantwortet = false;

  const loesungHtml = () => `
    <div class="loesung">${e(erwartet(item, frage))}</div>
    <div class="info">${infoHtml(item, alle)}</div>`;

  ziel.innerHTML = `
    ${opt.oben || ''}
    <div class="karte typ-${item.typ}">
      ${vorderseite(item, lang, frage, modusKnopf + zurueckKnopf)}
      <div class="antwort" id="antwort"></div>
    </div>`;
  const feld = ziel.querySelector('#antwort');
  const modusEl = ziel.querySelector('.kopf-rechts > :first-child');
  const modusKnopfEl = ziel.querySelector('[data-a=modus]');
  const zurueckEl = ziel.querySelector('[data-a=zurueck]');
  if (modusKnopfEl) modusKnopfEl.onclick = () => { if (!beantwortet) opt.onModus(modus === 'tippen' ? 'pedal' : 'tippen'); };
  // Nach der Antwort ist die Frage verbraucht — Umschalten erst wieder auf der
  // nächsten Karte (oder nach „Zurück“).
  const antworten = richtig => { beantwortet = true; if (modusKnopfEl) modusKnopfEl.disabled = true; opt.onAntwort(richtig); };
  // Oben rechts: nach einer falschen Antwort „Zurück“ statt des Modus-Knopfs.
  const zeigeZurueck = an => {
    zurueckEl.hidden = !an;
    modusEl.hidden = an;
    if (!an && modusKnopfEl) modusKnopfEl.disabled = false;
  };
  let zurueckAktion = () => {};
  zurueckEl.onclick = () => zurueckAktion();

  if (modus === 'tippen') tippmodus(); else pedalmodus();
  // Ein Satz wird gleich vorgespielt: erst hören, dann verstehen.
  if (item.typ === 'satz' && ein.audioAuto) sprich();

  // ── Tippen ────────────────────────────────────────────────────────────────
  function tippmodus() {
    feld.innerHTML = `
      <input type="text" id="eingabe" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
             placeholder="${frage === 'bedeutung' ? 'Bedeutung …' : 'Lesung …'}">
      <div class="hinweis" id="hinweis"></div>
      <div class="pedal3" id="knoepfe"></div>
      <div id="danach"></div>`;
    const eingabe = feld.querySelector('#eingabe');
    const hinweis = feld.querySelector('#hinweis');
    const knoepfe = feld.querySelector('#knoepfe');
    const danach = feld.querySelector('#danach');
    let warFalsch = false;
    const pruefenKnopf = () => { knoepfe.innerHTML = '<button class="haupt ganz" data-a="los">Prüfen ↵</button>'; verdrahte(); };
    pruefenKnopf();
    setTimeout(() => eingabe.focus(), 30);

    // Pinyin wird nur angenommen, nie angezeigt: jede Silbe wird zu Zhuyin,
    // sobald ihre Tonzahl getippt ist.
    eingabe.oninput = ev => {
      hinweis.textContent = '';
      if (!istMandarinLesung(item, frage) || ev.isComposing) return;
      const neu = tippeZhuyin(eingabe.value);
      if (neu !== eingabe.value) { eingabe.value = neu; eingabe.setSelectionRange(neu.length, neu.length); }
    };

    const abschicken = () => {
      if (beantwortet) return opt.onWeiter();
      const r = pruefe(item, frage, eingabe.value);
      if (r.ergebnis === 'leer' || r.ergebnis === 'warnung') {
        hinweis.textContent = r.hinweis || '';
        feld.classList.remove('wackeln'); void feld.offsetWidth; feld.classList.add('wackeln');
        eingabe.focus();
        return;
      }
      const richtig = r.ergebnis === 'richtig';
      warFalsch = !richtig;
      eingabe.readOnly = true;
      feld.classList.add(richtig ? 'richtig' : 'falsch');
      hinweis.textContent = r.hinweis || '';
      antworten(richtig);
      if (frage === 'lesung' && ein.audioAuto) sprich();
      if (!richtig) danach.innerHTML = loesungHtml();
      // Nach der Antwort gehen auch hier die Pedale: A Weiter, B Anhören,
      // C Info (richtig) bzw. Zurück (falsch, Knopf oben rechts).
      knoepfe.innerHTML = `
        <button class="haupt" data-a="los">Weiter ↵ ${taste('richtig')}</button>
        ${ton ? `<button data-a="hoeren" title="Anhören">🔊 ${taste('anhoeren')}</button>` : '<span></span>'}
        ${richtig ? `<button data-a="info">Info ${taste('falsch')}</button>` : '<span></span>'}`;
      if (!richtig) zeigeZurueck(true);
      verdrahte();
    };

    // Falsche Antwort zurücknehmen: Feld wieder offen, Eingabe bleibt zum Verbessern.
    zurueckAktion = () => {
      if (!beantwortet || !warFalsch || !opt.onZurueck()) return;
      beantwortet = false; warFalsch = false;
      eingabe.readOnly = false;
      feld.classList.remove('richtig', 'falsch');
      hinweis.textContent = '';
      danach.innerHTML = '';
      zeigeZurueck(false);
      pruefenKnopf();
      eingabe.focus();
    };

    function verdrahte() {
      knoepfe.querySelectorAll('[data-a]').forEach(k => {
        k.onclick = () => {
          const a = k.dataset.a;
          if (a === 'los') abschicken();
          else if (a === 'hoeren') sprich();
          else if (a === 'info') { danach.innerHTML = loesungHtml(); k.replaceWith(document.createElement('span')); }
        };
      });
    }

    tastenHandler = ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); abschicken(); return; }
      if (!beantwortet) return;                       // vorher wird getippt
      const k = tasteVon(ev), p = ein.pedal;
      if (k === p.richtig) { ev.preventDefault(); opt.onWeiter(); }
      else if (k === p.anhoeren) { ev.preventDefault(); sprich(); }
      else if (k === p.falsch) { ev.preventDefault(); if (warFalsch) zurueckAktion(); else knoepfe.querySelector('[data-a=info]')?.click(); }
    };
  }

  // ── Pedal ─────────────────────────────────────────────────────────────────
  function pedalmodus() {
    const p = ein.pedal;
    feld.innerHTML = `
      <div class="pedal3" id="knoepfe"><button class="haupt ganz" data-a="auf">Aufdecken ${taste('richtig')}</button></div>
      <div id="danach"></div>`;
    const knoepfe = feld.querySelector('#knoepfe');
    const danach = feld.querySelector('#danach');
    let aufgedeckt = false;
    let wartetNachFalsch = false;

    // Drei feste Spalten in Pedal-Reihenfolge (links, Mitte, rechts) — auch
    // ohne Aufnahme bleibt die Mitte frei, damit die Knöpfe nicht springen.
    const bewertenKnoepfe = () => {
      knoepfe.innerHTML = `
        <button class="ok" data-a="ja">Richtig ${taste('richtig')}</button>
        ${ton ? `<button data-a="hoeren">🔊 ${taste('anhoeren')}</button>` : '<span></span>'}
        <button class="nein" data-a="nein">Falsch ${taste('falsch')}</button>`;
      verdrahte();
    };
    const aufdecken = () => {
      aufgedeckt = true;
      if (frage === 'lesung' && ein.audioAuto) sprich();
      danach.innerHTML = loesungHtml();
      bewertenKnoepfe();
    };
    const bewerte = richtig => {
      if (beantwortet) return;
      antworten(richtig);
      if (richtig) return opt.onWeiter();
      // Falsch: Weiter über die ganze Reihe; ein Fehlgriff lässt sich oben
      // mit „Zurück“ korrigieren.
      wartetNachFalsch = true;
      knoepfe.innerHTML = `<button class="haupt ganz" data-a="weiter">Weiter ${taste('richtig')}</button>`;
      zeigeZurueck(true);
      verdrahte();
    };
    zurueckAktion = () => {
      if (!wartetNachFalsch || !opt.onZurueck()) return;
      wartetNachFalsch = false; beantwortet = false;
      zeigeZurueck(false);
      bewertenKnoepfe();
    };

    function verdrahte() {
      knoepfe.querySelectorAll('[data-a]').forEach(k => {
        k.onclick = () => ({
          auf: aufdecken, ja: () => bewerte(true), nein: () => bewerte(false),
          hoeren: sprich, weiter: () => opt.onWeiter(),
        })[k.dataset.a]();
      });
    }
    verdrahte();

    tastenHandler = ev => {
      const k = tasteVon(ev);
      const welche = Object.keys(p).find(n => p[n] === k);
      const enter = ev.key === 'Enter' || ev.key === ' ';
      if (!welche && !enter) return;
      ev.preventDefault();
      if (wartetNachFalsch) {
        if (welche === 'falsch') zurueckAktion();
        else if (welche === 'anhoeren') sprich();
        else opt.onWeiter();
        return;
      }
      if (!aufgedeckt) { if (welche === 'anhoeren') return; aufdecken(); return; }
      if (welche === 'richtig' || enter) bewerte(true);
      else if (welche === 'falsch') bewerte(false);
      else if (welche === 'anhoeren') sprich();
    };
  }
}

export function aufraeumen() { tastenHandler = null; stopp(); }
