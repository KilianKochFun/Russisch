// Beispielsätze: welche zu einer Karte gehören, woher jeder kommt, und das Ein- und
// Ausblenden der deutschen Übersetzungen.
//
// In der Datenbank ist jeder Satz eine Zeile (item_type 'beispielsatz', gepflegt mit
// scripts/inhalte.mjs): { zh, zy, de, q, fuer: [Zeichen und Wörter], eintrag?, nr? }.
// q sagt, woher er ist. Von der KI geschriebene Sätze heißen überall schlicht „KI“
// (Kilian, 30.12.2026).

import { escapeHtml as e } from './html.js';

const url = encodeURIComponent;
const link = (ziel, text) => `<a href="${e(ziel)}" target="_blank" rel="noopener">${text}</a>`;

// Lizenz der beiden Wörterbücher (CC BY-ND 3.0 TW): Urheber, Titel, Version, Adresse
// und Nutzungsbedingungen nennen, den Satz nicht verändern.
const ministerium = (titel, version, adresse, bedingungen) => s =>
  `${link(adresse(s.eintrag), `中華民國教育部（Ministry of Education, R.O.C.）。《${titel}》（版本編號：${version}）, Eintrag „${e(s.eintrag)}“`)} (${link(`quellen/${bedingungen}`, 'Nutzungsbedingungen')})`;

export const SATZ_QUELLEN = {
  moe: ministerium('國語辭典簡編本', '2014_20260929', w => `https://dict.concised.moe.edu.tw/search.jsp?md=1&word=${url(w)}`, 'conciseddict_10312.pdf'),
  mini: ministerium('國語小字典', '2019_20260929', w => `https://dict.mini.moe.edu.tw/SearchIndex/searchResult?dictSearchField=${url(w)}&searchType=one`, 'minidict_10312.pdf'),
  // Die amtliche Seite hat nur eine Suche; auf die genaue Zeile zeigt die Abschrift bei
  // GitHub (fester Stand, damit die Zeilennummer stimmt).
  naer: s => `國家教育研究院, ${link(`https://github.com/ivankra/tocfl/blob/1fb4a6ba132bacba4742cfdfeb13e12d0730e4ea/tbcl-grammar.csv?plain=1#L${s.nr + 1}`, `Grammatikliste der Bildungsakademie Taiwan, Nr. ${s.nr}`)} (${link('https://bcoct.naer.edu.tw/MTSS/grammar/', 'amtliche Seite')})`,
  ki: () => 'KI',
};

// Was nicht aus der Quelle stammt: nur das kleine Wörterbuch druckt das Zhuyin mit ab.
const ERGAENZT = { moe: ' · Zhuyin und Übersetzung: KI', naer: ' · Zhuyin und Übersetzung: KI', mini: ' · Übersetzung: KI' };

export const quelleHtml = s => `Quelle: ${SATZ_QUELLEN[s.q](s)}${s.gespraech ? ` · aus deinem Gespräch „${e(s.gespraech)}“` : ''}${ERGAENZT[s.q] || ''}`;

// Die Sätze an ihre Karten hängen (d.saetze), in der Reihenfolge der Datenbank.
export function verteileSaetze(items, saetze) {
  const karten = new Map();
  for (const i of items) if (i.typ === 'character' || i.typ === 'word') {
    i.d.saetze = [];
    karten.set(i.d.zeichen, [...(karten.get(i.d.zeichen) || []), i]);
  }
  for (const s of saetze) for (const f of s.fuer) for (const i of karten.get(f) || []) i.d.saetze.push(s);
  return items;
}

// Alle Beispielsätze einer Karte. Zwei Sätze aus Kilians Gesprächen stehen vorn (die
// kennt er schon), dann die übrigen von leicht nach schwer.
export function beispielListe(item, alle) {
  const text = item.d.zeichen;
  if (!text || !item.d.saetze) return [];
  const gespraech = alle.filter(i => i.typ === 'muster')
    .flatMap(i => (i.d.beispiele || []).map(b => ({ zh: b.zh, zy: b.zhuyin, de: b.de, q: 'ki', gespraech: i.d.titel })))
    .filter((s, n, l) => s.zh.includes(text) && l.findIndex(x => x.zh === s.zh) === n);
  const eigene = item.d.saetze.filter(s => !gespraech.some(g => g.zh === s.zh));
  return [...gespraech.slice(0, 2), ...eigene, ...gespraech.slice(2, 5)];
}

// Für die kurze Ansicht: möglichst einer aus dem Gespräch und einer von außerhalb.
export function kurzeListe(liste, n = 2) {
  const erster = liste[0], anderer = liste.find(s => !!s.gespraech !== !!erster?.gespraech);
  return [...new Set([erster, anderer, ...liste])].filter(Boolean).slice(0, n);
}

// ── Deutsch ein- und ausblenden ──────────────────────────────────────────────
// Jede Übersetzung ist ein Knopf: antippen blendet sie aus oder wieder ein. Der
// Schalter darüber gilt für alle und wird gemerkt (Einstellung `satzDeutsch`).

let anAus = () => true;
const schalterText = () => (anAus() ? 'Deutsch ausblenden' : 'Deutsch einblenden');

export const deutschHtml = (de, klasse = '') => `<button type="button" class="deutsch${klasse ? ` ${klasse}` : ''}${anAus() ? '' : ' zu'}" data-deutsch aria-expanded="${anAus()}">` +
  `<span class="de-text">${e(de)}</span><span class="de-zu">Deutsch zeigen</span></button>`;
export const deutschSchalter = () => `<button type="button" class="klein deutsch-alle" data-deutsch-alle>${schalterText()}</button>`;

const stelle = (k, offen) => { k.classList.toggle('zu', !offen); k.setAttribute('aria-expanded', offen); };

// Ein Zuhörer für die ganze Seite, gleich beim Laden der App. `lies` sagt, ob Deutsch
// gerade gezeigt wird, `merke(an)` speichert es.
export function verdrahteDeutsch(lies, merke, dok = document) {
  anAus = lies;
  dok.addEventListener('click', ev => {
    const eins = ev.target.closest?.('[data-deutsch]');
    if (eins) { stelle(eins, eins.classList.contains('zu')); eins.blur(); return; }
    const alle = ev.target.closest?.('[data-deutsch-alle]');
    if (!alle) return;
    merke(!anAus());
    dok.querySelectorAll('[data-deutsch]').forEach(k => stelle(k, anAus()));
    dok.querySelectorAll('[data-deutsch-alle]').forEach(k => { k.textContent = schalterText(); });
    alle.blur();
  });
}

// ── Anzeige ──────────────────────────────────────────────────────────────────

export const satzHtml = (s, { ton = true } = {}) => `<div class="is-satz${s.q === 'ki' ? ' ki' : ''}">
  <div><span class="cjk">${e(s.zh)}</span>${ton ? ` <button class="klein" data-spiel="${e(s.zh)}" aria-label="Anhören">🔊</button>` : ''}</div>
  ${s.zy ? `<div class="cjk leise zy">${e(s.zy)}</div>` : ''}${deutschHtml(s.de)}
  <div class="leise satz-quelle">${quelleHtml(s)}</div></div>`;

// ── Prüfen (scripts/inhalte.mjs, npm test) ───────────────────────────────────

const HAN = /\p{Script=Han}/gu;
export function pruefeSaetze(saetze) {
  const fehler = [], gesehen = new Set();
  for (const s of saetze) {
    const f = t => fehler.push(`Beispielsatz „${s.zh}“: ${t}`);
    if (!s.zh || !s.de?.trim()) f('Satz oder Übersetzung fehlt');
    if (gesehen.has(s.zh)) f('doppelt');
    gesehen.add(s.zh);
    if (!SATZ_QUELLEN[s.q]) f(`Quelle „${s.q}“ unbekannt`);
    if ((s.q === 'moe' || s.q === 'mini') && !s.eintrag) f('Eintrag im Wörterbuch fehlt');
    if (s.q === 'naer' && !Number.isInteger(s.nr)) f('Nummer in der Grammatikliste fehlt');
    if (!s.zy) f('Zhuyin fehlt (seed_mandarin.mjs --zhuyin)');
    if (s.zy && s.zy.trim().split(/\s+/).length !== (s.zh.match(HAN) || []).length) f('Zhuyin hat nicht so viele Silben wie der Satz Zeichen');
    if (!s.fuer?.length) f('keiner Karte zugeordnet');
    for (const w of s.fuer || []) if (!s.zh.includes(w)) f(`„${w}“ kommt nicht vor`);
  }
  return fehler;
}
