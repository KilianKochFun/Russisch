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
  ['Wörterbuch des Bildungsministeriums', () => 'https://dict.concised.moe.edu.tw/'],
  ['HanDeDict', () => 'https://handedict.zydeo.net/'],
  ['CC-CEDICT', () => 'https://www.mdbg.net/chinese/dictionary?page=cc-cedict'],
];

export function quellenHtml(text, d) {
  if (!text) return '';
  // Bei Zeichen zählt das Wort, für das es gebraucht wird
  const wort = text.match(/^gebraucht für ([^:]+):/)?.[1] || d.zeichen || '';
  let html = e(text);
  for (const [name, url] of LISTEN) html = html.replaceAll(name, `<a href="${e(url(wort, d.tocfl_nr))}" target="_blank" rel="noopener">${name}</a>`);
  return `<span class="leise">${html}</span>`;
}
