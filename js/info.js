// Details zu einem Item: in der Lektion, nach dem Antworten und im Level-Überblick.

import { escapeHtml as e } from './html.js';
import { musterTon, musterTonSchluessel } from './dialoge.js';
import { SPRACHEN } from './sprachen.js';
import { lesungen } from './pruefen.js';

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
      if (d.quelle) html += zeile('Quelle', `<span class="leise">${e(d.quelle)}</span>`);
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
      html += zeile('Lesung', `<span class="cjk">${e(lesungen(d).join(' · '))}</span>`);
      if (d.weitere_lesungen?.length) {
        html += zeile('seltene Lesungen', `<span class="cjk">${d.weitere_lesungen.map(w => e(w.zhuyin)).join(' · ')}</span>`);
      }
      if (item.typ === 'character' && d.zerlegung?.length) {
        const teil = t => t.bild && !t.z ? `<img class="bstn klein" src="${e(t.bild)}" alt="">` : `<span class="cjk">${e(t.z)}</span>`;
        html += zeile('Bausteine', d.zerlegung.map(t => `<span ${t.key ? `data-key="${e(t.key)}" class="verweis"` : ''}>${teil(t)} ${e(t.name || '')}</span>`).join(' + '));
      }
      if (item.typ === 'word' && [...d.zeichen].length > 1) {
        const nachZeichen = new Map(alle.filter(i => i.typ === 'character').map(i => [i.d.zeichen, i]));
        html += zeile('Zeichen', [...d.zeichen].map(z => `<span ${nachZeichen.has(z) ? `data-key="character:${e(z)}" class="verweis"` : ''}><span class="cjk">${e(z)}</span> ${e(nachZeichen.get(z)?.d.de || '')}</span>`).join(' · '));
      }
      if (item.typ === 'character') {
        const woerter = alle.filter(i => i.typ === 'word' && i.voraus.includes(item.key) && i.d.zeichen !== d.zeichen).slice(0, 6);
        if (woerter.length) html += zeile('in Wörtern', woerter.map(w => `<span data-key="${e(w.key)}" class="verweis"><span class="cjk">${e(w.d.zeichen)}</span> ${e(w.d.de || '')}</span>`).join(' · '));
      }
      // Beispiel mit Übersetzung bevorzugt: Gespräch, eigener Satz, sonst Wörterbuch (ohne Deutsch)
      // Beispiele der Gesprächsmuster (Sätze aus deinen Gesprächen)
      const ges = alle.filter(i => i.typ === 'muster').flatMap(i => i.d.beispiele || []).find(b => b.zh.includes(d.zeichen));
      const eig = d.eigene_beispiele?.[0];
      if (ges) html += zeile('Beispiel', `<span class="cjk">${e(ges.zh)}</span> — ${e(ges.de)}`);
      else if (eig) html += zeile('Beispiel', `<span class="cjk">${e(eig.zh)}</span> — ${e(eig.de)} <span class="leise klein-text">(selbst geschrieben)</span>`);
      else if (d.beispiele?.length) html += zeile('Beispiel', `<span class="cjk">${e(d.beispiele[0])}</span> <span class="leise klein-text">(教育部《國語辭典簡編本》)</span>`);
      break;
    }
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
    case 'muster':
    case 'gwort':
      html += zeile('Bedeutung', e(d.de));
      html += zeile('Lesung', `<span class="cjk">${e(d.zhuyin)}</span>`);
      if (d.antwort) html += zeile('Antwort', `<span class="cjk">${e(d.antwort)}</span>`);
      html += zeile('Beispiele', (d.beispiele || []).map(b => `<span class="cjk">${e(b.zh)}</span> — ${e(b.de)}`).join('<br>'));
      html += zeile('Gespräch', e(d.titel || ''));
      break;
  }
  return `<dl>${html}</dl>`;
}

// Text, den die Aufnahme sprechen soll (Mandarin: Zeichen, Wörter, Sätze).
export function audioText(item, lang) {
  if (!SPRACHEN[lang].audio) return null;
  // Einzelzeichen über ihr Bopomofo (genau die gelernte Lesung, auch bei 麼, 便, 參 …),
  // mehrsilbige Wörter als Zeichen (die Lesung ergibt sich aus dem Zusammenhang).
  if (item.typ === 'character' || item.typ === 'word') {
    return [...item.d.zeichen].length === 1 && item.d.zhuyin ? { schluessel: item.d.zhuyin.trim(), text: item.d.zeichen } : item.d.zeichen;
  }
  // Satzmuster: genau das, was im Muster steht, die Lücke als Pause (js/dialoge.js).
  if (item.typ === 'muster') return { schluessel: musterTonSchluessel(item.d.zh, item.d.zhuyin || ''), text: musterTon(item.d.zh) };
  if (item.typ === 'gwort') return item.d.zh;
  return null;
}
