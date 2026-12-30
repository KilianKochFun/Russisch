// Woher die Wörter und Bedeutungen kommen: macht die Namen der Listen in
// `data.herkunft` und `data.herkunft_de` zu Links. Bei Wortlisten springt der Link
// direkt zum Eintrag. Ausführlich steht alles in QUELLEN.md.

import { escapeHtml as e } from './html.js';

const LESBAR = 'https://ivankra.github.io/tocfl/';
const LISTEN = [
  ['TOCFL-Wortliste 2024', (wort, nr) => `${LESBAR}tocfl.html${nr ? `#${nr}` : ''}`],
  ['TOCFL-Wortliste 2018', wort => `${LESBAR}tocfl-20180419.html#${encodeURIComponent(wort)}`],
  ['Wortliste der Bildungsakademie Taiwan 2022', wort => `${LESBAR}tbcl.html#${encodeURIComponent(wort)}`],
  ['Wortbildungsliste der Bildungsakademie Taiwan', () => 'https://github.com/ivankra/tocfl/blob/master/tbcl-affix.csv'],
  ['Grammatikliste der Bildungsakademie Taiwan', () => 'https://github.com/ivankra/tocfl/blob/master/tbcl-grammar.csv'],
  ['Wörterbuch des Bildungsministeriums', wort => `https://dict.concised.moe.edu.tw/search.jsp?md=1&word=${encodeURIComponent(wort)}`],
  ['HanDeDict', wort => `https://handedict.zydeo.net/de/search/${encodeURIComponent(wort)}`],
  ['CC-CEDICT', wort => `https://www.mdbg.net/chinese/dictionary?page=worddict&wdrst=1&wdqb=${encodeURIComponent(wort)}`],
  ['JMdict', () => 'https://www.edrdg.org/jmdict/j_jmdict.html'],
  ['WaniKani-Radical', () => 'https://www.wanikani.com/radicals'],
  ['WaniKani-Kanji', () => 'https://www.wanikani.com/kanji'],
  ['Unicode-Radikal', () => 'https://www.unicode.org/charts/PDF/U2F00.pdf'],
  ['CNS11643 全字庫', () => 'https://www.cns11643.gov.tw/'],
];

// Japanische Wörter einer Karte (d.ja = [{ w, l?, s? }] aus scripts/japanisch.mjs): jedes mit
// Lesung und Link zu seinem JMdict-Eintrag bei Jisho; s ist der Suchtext dafür.
export const japanischHtml = ja => (ja || []).map(({ w, l, s }) =>
  `<a class="ja" lang="ja" href="https://jisho.org/search/${encodeURIComponent(s || (l ? `${w} ${l}` : w))}" target="_blank" rel="noopener">${e(l ? `${w}（${l}）` : w)}</a>`).join(' · ');

// Woher die Zuordnung Chinesisch → Japanisch kommt: aus dem japanischen Wiktionary oder,
// wo es keinen passenden Eintrag hat, von der KI. Die Lesungen stehen im JMdict.
export const japanischQuelle = d => (d.ja_wikt
  ? `<span class="leise"><a href="https://ja.wiktionary.org/wiki/${encodeURIComponent(d.ja_wikt)}#${encodeURIComponent('中国語')}" target="_blank" rel="noopener">Japanisches Wiktionary</a></span>`
  : '<span class="leise">KI</span>');

export function quellenHtml(text, d = {}) {
  if (!text) return '';
  // Bei Zeichen zählt das Wort, für das es gebraucht wird
  const wort = text.match(/^gebraucht für ([^:]+):/)?.[1] || d.zeichen || '';
  // Merknamen von Bausteinen hat die KI vergeben
  let html = e(text.replace('Merkname', 'KI (Merkname)'));
  for (const [name, url] of LISTEN) html = html.replaceAll(name, `<a href="${e(url(wort, d.tocfl_nr))}" target="_blank" rel="noopener">${name}</a>`);
  return `<span class="leise">${html}</span>`;
}
