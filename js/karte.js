// Eine Lernkarte: zeigt eine Frage (Bedeutung oder Lesung) zu einem Item und
// nimmt die Antwort entgegen — getippt oder per Pedal selbst bewertet.
//
// Der Knopf oben rechts wechselt zwischen den Modi, ohne dass die Frage
// verbraucht wird. Tastatur: Im Tippmodus Enter = abschicken/weiter. Im
// Pedalmodus die drei belegten Tasten (richtig, anhören, falsch); vorn deckt
// jede davon auf.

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
      <div style="position:absolute;right:10px;top:8px">${kopfRechts}</div>
      <div class="zeichen ${klasse}">${anzeigeHtml(item)}</div>
    </div>
    <div class="frage ${frage}">${e(frageTitel)}?</div>`;
}

// opt: { item, frage, lang, alle, modus, oben (HTML über der Karte),
//        onAntwort(richtig) → { fertig? }, onDochRichtig(), onWeiter(), onModus(neu) }
export function zeigeKarte(ziel, opt) {
  const { item, frage, lang, alle } = opt;
  const ein = einstellung();
  // Sätze werden immer selbst bewertet; der Knopf zeigt das nur an.
  const modus = item.selbstBewerten ? 'pedal' : opt.modus;
  const modusKnopf = item.selbstBewerten
    ? '<span class="modus-label" title="Sätze werden immer selbst bewertet">selbst bewerten</span>'
    : `<button class="klein" data-a="modus" title="Eingabe umschalten">${modus === 'tippen' ? '⌨ Tippen' : '🦶 Pedal'}</button>`;
  const ton = audioText(item, lang);
  const sprich = () => ton && spiele(ton, SPRACHEN[lang].audio);
  const taste = k => `<span class="taste">${e(ein.pedal[k].toUpperCase())}</span>`;
  const tasteVon = ev => (ev.key.length === 1 ? ev.key.toLowerCase() : ev.key);
  let beantwortet = false;

  const loesungHtml = () => `
    <div class="loesung">${e(erwartet(item, frage))}</div>
    <div class="info">${infoHtml(item, alle)}</div>`;

  ziel.innerHTML = `
    ${opt.oben || ''}
    <div class="karte typ-${item.typ}">
      ${vorderseite(item, lang, frage, modusKnopf)}
      <div class="antwort" id="antwort"></div>
    </div>`;
  const feld = ziel.querySelector('#antwort');
  const modusKnopfEl = ziel.querySelector('[data-a=modus]');
  if (modusKnopfEl) modusKnopfEl.onclick = () => { if (!beantwortet) opt.onModus(modus === 'tippen' ? 'pedal' : 'tippen'); };
  // Nach der Antwort ist die Frage verbraucht — Umschalten erst wieder auf der nächsten Karte.
  const antworten = richtig => { beantwortet = true; if (modusKnopfEl) modusKnopfEl.disabled = true; opt.onAntwort(richtig); };

  if (modus === 'tippen') tippmodus(); else pedalmodus();
  // Ein Satz wird gleich vorgespielt: erst hören, dann verstehen.
  if (item.typ === 'satz' && ein.audioAuto) sprich();

  // ── Tippen ────────────────────────────────────────────────────────────────
  function tippmodus() {
    feld.innerHTML = `
      <input type="text" id="eingabe" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
             placeholder="${frage === 'bedeutung' ? 'Bedeutung …' : 'Lesung …'}">
      <div class="hinweis" id="hinweis"></div>
      <div id="danach"></div>
      <div class="knoepfe" id="knoepfe"><button class="haupt" data-a="los">Prüfen ↵</button></div>`;
    const eingabe = feld.querySelector('#eingabe');
    const hinweis = feld.querySelector('#hinweis');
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
      eingabe.readOnly = true;
      feld.classList.add(richtig ? 'richtig' : 'falsch');
      hinweis.textContent = r.hinweis || '';
      antworten(richtig);
      if (frage === 'lesung' && ein.audioAuto) sprich();
      const danach = feld.querySelector('#danach');
      if (!richtig) danach.innerHTML = loesungHtml();
      const knoepfe = feld.querySelector('#knoepfe');
      knoepfe.className = 'reihe';
      // Nach der Antwort gehen auch hier die Pedale: A Weiter, B Doch richtig
      // (bei falsch) bzw. Anhören, C Info.
      knoepfe.innerHTML = `
        ${richtig ? `<button data-a="info">Info ${taste('falsch')}</button>` : `<button data-a="doch" title="Tippfehler o. Ä.: doch als richtig zählen">Doch richtig ${taste('anhoeren')}</button>`}
        ${ton ? `<button data-a="hoeren" title="Anhören">🔊${richtig ? ' ' + taste('anhoeren') : ''}</button>` : ''}
        <button class="haupt" data-a="los">Weiter ↵ ${taste('richtig')}</button>`;
      verdrahte();
    };

    function verdrahte() {
      feld.querySelectorAll('[data-a]').forEach(k => {
        k.onclick = () => {
          const a = k.dataset.a;
          if (a === 'los') abschicken();
          else if (a === 'hoeren') sprich();
          else if (a === 'info') { feld.querySelector('#danach').innerHTML = loesungHtml(); k.remove(); }
          else if (a === 'doch') {
            opt.onDochRichtig();
            feld.classList.remove('falsch'); feld.classList.add('richtig');
            k.remove();
          }
        };
      });
    }
    verdrahte();

    tastenHandler = ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); abschicken(); return; }
      if (!beantwortet) return;                       // vorher wird getippt
      const k = tasteVon(ev), p = ein.pedal;
      if (k === p.richtig) { ev.preventDefault(); opt.onWeiter(); }
      else if (k === p.anhoeren) { ev.preventDefault(); (feld.querySelector('[data-a=doch]') || feld.querySelector('[data-a=hoeren]'))?.click(); }
      else if (k === p.falsch) { ev.preventDefault(); feld.querySelector('[data-a=info]')?.click(); }
    };
  }

  // ── Pedal ─────────────────────────────────────────────────────────────────
  function pedalmodus() {
    const p = ein.pedal;
    feld.innerHTML = `
      <div class="knoepfe"><button class="haupt" data-a="auf">Aufdecken ${taste('richtig')}</button></div>`;
    let aufgedeckt = false;
    let wartetNachFalsch = false;

    const aufdecken = () => {
      aufgedeckt = true;
      if (frage === 'lesung' && ein.audioAuto) sprich();
      // Drei feste Spalten in Pedal-Reihenfolge (links, Mitte, rechts) — auch
      // ohne Aufnahme bleibt die Mitte frei, damit die Knöpfe nicht springen.
      feld.innerHTML = `${loesungHtml()}
        <div class="pedal3">
          <button class="ok" data-a="ja">Richtig ${taste('richtig')}</button>
          ${ton ? `<button data-a="hoeren">🔊 ${taste('anhoeren')}</button>` : '<span></span>'}
          <button class="nein" data-a="nein">Falsch ${taste('falsch')}</button>
        </div>`;
      verdrahte();
    };
    const bewerte = richtig => {
      if (beantwortet) return;
      antworten(richtig);
      if (richtig) return opt.onWeiter();
      // Falsch: kurz stehen lassen, damit ein Fehlgriff korrigierbar ist.
      wartetNachFalsch = true;
      feld.querySelector('.pedal3').innerHTML = `
        <button class="haupt" data-a="weiter">Weiter ${taste('richtig')}</button>
        <button data-a="doch">Doch richtig ${taste('anhoeren')}</button>
        <span></span>`;
      verdrahte();
    };
    const doch = () => { opt.onDochRichtig(); opt.onWeiter(); };

    function verdrahte() {
      feld.querySelectorAll('[data-a]').forEach(k => {
        k.onclick = () => ({
          auf: aufdecken, ja: () => bewerte(true), nein: () => bewerte(false),
          hoeren: sprich, doch, weiter: () => opt.onWeiter(),
        })[k.dataset.a]();
      });
    }
    verdrahte();

    tastenHandler = ev => {
      const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
      const welche = Object.keys(p).find(n => p[n] === k);
      const enter = ev.key === 'Enter' || ev.key === ' ';
      if (!welche && !enter) return;
      ev.preventDefault();
      if (wartetNachFalsch) {
        if (welche === 'anhoeren') doch(); else opt.onWeiter();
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
