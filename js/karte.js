// Eine Lernkarte: zeigt eine Frage (Bedeutung oder Lesung) zu einem Item und
// nimmt die Antwort entgegen — getippt oder per Pedal selbst bewertet.
//
// Der Knopf oben rechts wechselt zwischen den Modi, ohne dass die Frage
// verbraucht wird.
//
// Die Knöpfe stehen immer an derselben Stelle: eine Reihe direkt unter der
// Frage bzw. dem Eingabefeld, Lösung und Info kommen darunter. Links → rechts
// entspricht Pedal A, B, C; „Weiter“ (Aufdecken, Weiter nach dem Tippen) liegt
// immer auf B.
//
// Pedal (Kilian, 13.12.2026): B deckt auf, dann A richtig / B anhören /
// C falsch — Bewerten geht sofort zur nächsten Karte, ohne Weiter. Solange
// die neue Karte noch zu ist, steht oben rechts „↩ Zurück“ (C): holt die
// letzte Karte zurück, um sie neu zu bewerten. Nach dem Aufdecken ist es weg.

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

// Satzmuster-Karten (Gespräche, Schema-Blatt) gehen andersherum: vorn das
// Deutsche, gefragt ist das Mandarin (Kilian, 13.12.2026).
const istMuster = item => !!item.d?.muster;

function vorderseite(item, lang, frage, kopfRechts) {
  const typTitel = istMuster(item) ? '句型 Satzmuster' : typName(lang, item.typ);
  const klasse = zeichenKlasse(item);
  const frageTitel = item.typ === 'alfabe' ? 'Aussprache' : istMuster(item) ? 'Auf Mandarin' : FRAGE_TITEL[frage];
  return `
    <div class="vorn">
      <span class="typ">${e(typTitel)}</span>
      <div class="kopf-rechts">${kopfRechts}</div>
      ${istMuster(item) ? `<div class="zeichen satz muster">${e(item.d.de)}</div>` : `<div class="zeichen ${klasse}">${anzeigeHtml(item)}</div>`}
    </div>
    <div class="frage ${frage}">${e(frageTitel)}?</div>`;
}

// opt: { item, frage, lang, alle, modus, oben (HTML über der Karte),
//        wiederholt (zurückgeholte Karte: im Pedalmodus gleich aufgedeckt),
//        onAntwort(richtig), onZurueck (null = keine letzte Karte),
//        onWeiter(), onModus(neu) }
export function zeigeKarte(ziel, opt) {
  const { item, frage, lang, alle } = opt;
  const ein = einstellung();
  const p = ein.pedal;
  // Sätze werden immer selbst bewertet; der Knopf zeigt das nur an.
  const modus = item.selbstBewerten ? 'pedal' : opt.modus;
  const taste = k => `<span class="taste">${e(p[k].toUpperCase())}</span>`;
  const modusKnopf = item.selbstBewerten
    ? '<span class="modus-label" title="Sätze werden immer selbst bewertet">selbst bewerten</span>'
    : `<button class="klein" data-a="modus" title="Eingabe umschalten">${modus === 'tippen' ? '⌨ Tippen' : '🦶 Pedal'}</button>`;
  const zurueckKnopf = opt.onZurueck
    ? `<button class="klein" data-a="zurueck" title="Letzte Karte zurückholen und neu bewerten">↩ Zurück${modus === 'pedal' ? ' ' + taste('falsch') : ''}</button>` : '';
  const ton = audioText(item, lang);
  const sprich = () => ton && spiele(ton, SPRACHEN[lang].audio);
  const tasteVon = ev => (ev.key.length === 1 ? ev.key.toLowerCase() : ev.key);
  let beantwortet = false;

  const loesungHtml = () => `
    <div class="loesung">${istMuster(item) ? `<span class="cjk">${e(item.d.zh)}</span>` : e(erwartet(item, frage))}</div>
    <div class="info">${infoHtml(item, alle)}</div>`;

  ziel.innerHTML = `
    ${opt.oben || ''}
    <div class="karte typ-${item.typ}">
      ${vorderseite(item, lang, frage, zurueckKnopf + modusKnopf)}
      <div class="antwort" id="antwort"></div>
    </div>`;
  const feld = ziel.querySelector('#antwort');
  const modusKnopfEl = ziel.querySelector('[data-a=modus]');
  const zurueckEl = ziel.querySelector('[data-a=zurueck]');
  if (modusKnopfEl) modusKnopfEl.onclick = () => { if (!beantwortet) opt.onModus(modus === 'tippen' ? 'pedal' : 'tippen'); };
  if (zurueckEl) zurueckEl.onclick = () => zurueck();
  // Zurück geht nur, solange die neue Karte noch zu ist.
  let zurueckOffen = !!opt.onZurueck;
  const zurueck = () => { if (zurueckOffen) { zurueckOffen = false; opt.onZurueck(); } };
  const zurueckWeg = () => { zurueckOffen = false; zurueckEl?.remove(); };
  // Nach der Antwort ist die Frage verbraucht — Umschalten erst wieder auf der nächsten Karte.
  const antworten = richtig => { beantwortet = true; if (modusKnopfEl) modusKnopfEl.disabled = true; opt.onAntwort(richtig); };

  if (modus === 'tippen') tippmodus(); else pedalmodus();
  // Ein Satz wird gleich vorgespielt: erst hören, dann verstehen.
  if (item.typ === 'satz' && !istMuster(item) && ein.audioAuto) sprich();

  // ── Tippen ────────────────────────────────────────────────────────────────
  function tippmodus() {
    feld.innerHTML = `
      <input type="text" id="eingabe" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
             placeholder="${frage === 'bedeutung' ? 'Bedeutung …' : 'Lesung …'}">
      <div class="hinweis" id="hinweis"></div>
      <div class="pedal3" id="knoepfe"><button class="haupt ganz" data-a="los">Prüfen ↵</button></div>
      <div id="danach"></div>`;
    const eingabe = feld.querySelector('#eingabe');
    const hinweis = feld.querySelector('#hinweis');
    const knoepfe = feld.querySelector('#knoepfe');
    const danach = feld.querySelector('#danach');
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
      zurueckWeg();
      eingabe.readOnly = true;
      feld.classList.add(richtig ? 'richtig' : 'falsch');
      hinweis.textContent = r.hinweis || '';
      antworten(richtig);
      if (frage === 'lesung' && ein.audioAuto) sprich();
      if (!richtig) danach.innerHTML = loesungHtml();
      // Ergebnis ansehen, dann Weiter auf B (Mitte, auch Enter); A anhören, C Info.
      knoepfe.innerHTML = `
        ${ton ? `<button data-a="hoeren" title="Anhören">🔊 ${taste('richtig')}</button>` : '<span></span>'}
        <button class="haupt" data-a="los">Weiter ↵ ${taste('anhoeren')}</button>
        ${richtig ? `<button data-a="info">Info ${taste('falsch')}</button>` : '<span></span>'}`;
      verdrahte();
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
    verdrahte();

    tastenHandler = ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); abschicken(); return; }
      if (!beantwortet) return;                       // vorher wird getippt
      const k = tasteVon(ev);
      if (k === p.anhoeren) { ev.preventDefault(); opt.onWeiter(); }
      else if (k === p.richtig) { ev.preventDefault(); sprich(); }
      else if (k === p.falsch) { ev.preventDefault(); knoepfe.querySelector('[data-a=info]')?.click(); }
    };
  }

  // ── Pedal ─────────────────────────────────────────────────────────────────
  function pedalmodus() {
    feld.innerHTML = `
      <div class="pedal3" id="knoepfe"><button class="haupt ganz" data-a="auf">Aufdecken ${taste('anhoeren')}</button></div>
      <div id="danach"></div>`;
    const knoepfe = feld.querySelector('#knoepfe');
    const danach = feld.querySelector('#danach');
    let aufgedeckt = false;

    // Drei feste Spalten in Pedal-Reihenfolge (links, Mitte, rechts) — auch
    // ohne Aufnahme bleibt die Mitte frei, damit die Knöpfe nicht springen.
    const aufdecken = () => {
      aufgedeckt = true;
      zurueckWeg();
      if ((frage === 'lesung' || istMuster(item)) && ein.audioAuto && !opt.wiederholt) sprich();
      danach.innerHTML = loesungHtml();
      knoepfe.innerHTML = `
        <button class="ok" data-a="ja">Richtig ${taste('richtig')}</button>
        ${ton ? `<button data-a="hoeren">🔊 ${taste('anhoeren')}</button>` : '<span></span>'}
        <button class="nein" data-a="nein">Falsch ${taste('falsch')}</button>`;
      verdrahte();
    };
    // Bewerten geht sofort zur nächsten Karte; ein Fehlgriff lässt sich dort
    // mit „Zurück“ korrigieren.
    const bewerte = richtig => {
      if (beantwortet) return;
      antworten(richtig);
      opt.onWeiter();
    };

    function verdrahte() {
      knoepfe.querySelectorAll('[data-a]').forEach(k => {
        k.onclick = () => ({
          auf: aufdecken, ja: () => bewerte(true), nein: () => bewerte(false), hoeren: sprich,
        })[k.dataset.a]();
      });
    }
    verdrahte();
    // Zurückgeholte Karte: Lösung war schon zu sehen, gleich neu bewerten.
    if (opt.wiederholt) aufdecken();

    tastenHandler = ev => {
      const k = tasteVon(ev);
      const welche = Object.keys(p).find(n => p[n] === k);
      const enter = ev.key === 'Enter' || ev.key === ' ';
      if (!welche && !enter) return;
      ev.preventDefault();
      if (!aufgedeckt) {
        if (welche === 'anhoeren' || enter) aufdecken();
        else if (welche === 'falsch') zurueck();
        return;
      }
      if (welche === 'richtig' || enter) bewerte(true);
      else if (welche === 'falsch') bewerte(false);
      else if (welche === 'anhoeren') sprich();
    };
  }
}

export function aufraeumen() { tastenHandler = null; stopp(); }
