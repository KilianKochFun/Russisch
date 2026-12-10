// Details zu einem Item: in der Lektion, nach dem Antworten und im Level-Überblick.

import { escapeHtml as e } from './html.js';
import { SPRACHEN } from './sprachen.js';
import { zeigePinyin } from './pruefen.js';

function zeile(titel, wert) {
  return wert ? `<dt>${e(titel)}</dt><dd>${wert}</dd>` : '';
}

// `alle` = alle Items der Sprache, für „steckt in …“ und die Namen der Bausteine.
export function infoHtml(item, alle = []) {
  const d = item.d;
  let html = '';
  switch (item.typ) {
    case 'component': {
      const drin = alle.filter(i => i.typ === 'character' && i.voraus.includes(item.key)).slice(0, 12);
      html += zeile('Name', e(d.name));
      if (drin.length) html += zeile('steckt in', `<span class="cjk">${drin.map(i => e(i.d.zeichen)).join(' ')}</span>`);
      break;
    }
    case 'character':
    case 'word': {
      const mehr = (d.defs_de || []).slice(1).join(' · ');
      html += zeile('Bedeutung', e(d.de || d.meaning));
      if (mehr) html += zeile('auch', e(mehr));
      // CC-CEDICT hängt Querverweise an („十天干[shi2 tian1 gan1]“, „CL:個|个[ge4]“) — für die Anzeige weg damit.
      const englisch = [d.meaning, ...(d.defs || []).slice(1)]
        .filter(x => x && !/^CL:/.test(x))
        .map(x => x.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim());
      if (englisch.length) html += zeile('Englisch', e([...new Set(englisch)].join(' · ')));
      html += zeile('Lesung', `<span class="cjk">${e(d.zhuyin)}</span> · ${e(zeigePinyin(d.pinyin))}`);
      if (d.weitere_lesungen?.length) {
        html += zeile('andere Lesungen', d.weitere_lesungen.map(w => `<span class="cjk">${e(w.zhuyin)}</span> ${e(zeigePinyin(w.pinyin))}`).join(' · '));
      }
      if (item.typ === 'character' && d.zerlegung?.length) {
        html += zeile('Bausteine', d.zerlegung.map(t => `<span class="cjk">${e(t.z)}</span> ${e(t.name || '')}`).join(' + '));
      }
      if (item.typ === 'word' && [...d.zeichen].length > 1) {
        const nachZeichen = new Map(alle.filter(i => i.typ === 'character').map(i => [i.d.zeichen, i]));
        html += zeile('Zeichen', [...d.zeichen].map(z => `<span class="cjk">${e(z)}</span> ${e(nachZeichen.get(z)?.d.de || '')}`).join(' · '));
      }
      if (item.typ === 'character') {
        const woerter = alle.filter(i => i.typ === 'word' && i.voraus.includes(item.key) && i.d.zeichen !== d.zeichen).slice(0, 6);
        if (woerter.length) html += zeile('in Wörtern', woerter.map(w => `<span class="cjk">${e(w.d.zeichen)}</span> ${e(w.d.de || '')}`).join(' · '));
      }
      if (d.beispiel_de?.zh) html += zeile('Beispiel', `<span class="cjk">${e(d.beispiel_de.zh)}</span> — ${e(d.beispiel_de.de)}`);
      break;
    }
    case 'zhuyin':
      html += zeile('Laut', e(d.pinyin));
      if (d.hinweis) html += zeile('Hinweis', e(d.hinweis));
      if (d.beispiel) html += zeile('Beispiel', `<span class="cjk">${e(d.beispiel.zh)} ${e(d.beispiel.zy)}</span> ${e(d.beispiel.py)} — ${e(d.beispiel.de)}`);
      break;
    case 'alfabe':
      html += zeile('klingt wie', e(d.de));
      if (d.merk) html += zeile('Merke', e(d.merk));
      if (d.bsp?.length) html += zeile('Beispiel', d.bsp.map(b => `${e(b[0])} [${e(b[1])}] ${e(b[2] || '')}`).join(' · '));
      break;
    case 'kuwort':
      html += zeile('Bedeutung', e(d.de));
      if (d.aussprache) html += zeile('Aussprache', e(d.aussprache));
      if (d.gloss) html += zeile('Englisch', e(d.gloss));
      break;
    case 'satz':
      html += zeile('Bedeutung', e(d.de));
      html += zeile('Lesung', `<span class="cjk">${e(d.zhuyin)}</span><br>${e(zeigePinyin(d.pinyin))}`);
      html += zeile('Gespräch', `${e(d.titel)} · ${d.rolle === 'du' ? 'sagst du' : 'sagt ' + e(d.rolle)}`);
      break;
  }
  return `<dl>${html}</dl>`;
}

// Text, den die Aufnahme sprechen soll (Mandarin: Zeichen, Wörter, Sätze).
export function audioText(item, lang) {
  if (!SPRACHEN[lang].audio) return null;
  if (item.typ === 'character' || item.typ === 'word') return item.d.zeichen;
  if (item.typ === 'satz') return item.d.zh;
  if (item.typ === 'zhuyin') return item.d.beispiel?.zh || null;
  return null;
}
