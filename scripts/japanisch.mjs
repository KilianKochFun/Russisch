// Japanisch für die Karten: liest scripts/japanisch.txt und prüft zweierlei.
//   1. Karten mit * kommen aus dem japanischen Wiktionary, das Chinesisch direkt auf
//      Japanisch erklärt: Jedes Wort muss wörtlich im Eintrag stehen.
//      content-private/jawiktionary-zh.jsonl.gz, Abschnitt 中国語 von https://kaikki.org/jawiktionary/
//   2. Jedes Wort steht mit dieser Lesung im JMdict (daher kommen die Lesungen).
//      content-private/JMdict_e.gz von http://ftp.edrdg.org/pub/Nihongo/
// Ergebnis je Karte: { ja: [{ w: '歩く', l: 'あるく', s? }], ja_wikt?: '走' }. s = Suchtext für
// den Link, falls er nicht einfach „Wort Lesung“ ist; ja_wikt = Stichwort im Wiktionary
// (manchmal nur in Kurzzeichen), fehlt bei Zuordnung durch die KI.
// Aufruf allein: node scripts/japanisch.mjs (nur prüfen).

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const WURZEL = path.resolve(new URL('..', import.meta.url).pathname);

function ladeJmdict() {
  const xml = zlib.gunzipSync(fs.readFileSync(path.join(WURZEL, 'content-private/JMdict_e.gz'))).toString('utf8');
  const paare = new Set(), kana = new Map();
  for (const [, e] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const alle = (tag, x = e) => [...x.matchAll(new RegExp(`<${tag}>([^<]+)`, 'g'))].map(m => m[1]);
    const kanji = alle('keb'), rang = (e.match(/_pri>/g) || []).length;
    for (const [, r] of e.matchAll(/<r_ele>([\s\S]*?)<\/r_ele>/g)) {
      const [lesung] = alle('reb', r), nur = alle('re_restr', r);
      if (!r.includes('re_nokanji')) for (const k of kanji) if (!nur.length || nur.includes(k)) paare.add(`${k}:${lesung}`);
      if (!kana.has(lesung)) kana.set(lesung, []);
      kana.get(lesung).push({ kanji: kanji[0], rang, inKana: !kanji.length || e.includes('&uk;') });
    }
  }
  return { paare, kana, stand: xml.match(/JMdict created: ([\d-]+)/)?.[1] };
}

// Stichwort → alle japanischen Erklärungen, ohne die für andere chinesische Sprachen
function ladeWiktionary() {
  const lies = (datei, gz) => { const b = fs.readFileSync(path.join(WURZEL, 'content-private', datei)); return (gz ? zlib.gunzipSync(b) : b).toString('utf8').split('\n'); };
  const eintraege = new Map(), kurz = new Map();
  for (const zeile of lies('jawiktionary-zh.jsonl.gz', true)) {
    if (!zeile) continue;
    const { word, senses = [] } = JSON.parse(zeile);
    const texte = senses.map(s => (s.glosses || []).join(' ')).filter(g => g && !/^\s*[（(][^）)]*(広東語|閩南語|客家語|呉語|台湾語)/.test(g));
    if (texte.length) eintraege.set(word, (eintraege.get(word) || '') + texte.join('\n') + '\n');
  }
  for (const zeile of lies('cedict.txt')) { const m = zeile.match(/^(\S+) (\S+) \[/); if (m && !kurz.has(m[1])) kurz.set(m[1], m[2]); }
  return z => { const wort = [z, kurz.get(z)].find(w => eintraege.has(w)); return wort && { wort, text: eintraege.get(wort) }; };
}

const ZIFFERN = { 一: '1', 二: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9', 十: '10', 百: '100' };

export function ladeJapanisch() {
  const { paare, kana, stand } = ladeJmdict();
  const wiktionary = ladeWiktionary();
  const steht = (w, l) => (l ? paare.has(`${w}:${l}`) : kana.has(w));
  const ohne = (x, ende) => (x?.endsWith(ende) ? x.slice(0, -ende.length) : x);
  const karten = new Map(), fehler = [];
  for (const zeile of fs.readFileSync(path.join(WURZEL, 'scripts/japanisch.txt'), 'utf8').split('\n')) {
    if (!zeile || zeile.startsWith('#')) continue;
    for (const karte of zeile.split('|')) {
      const [kopf, rest] = karte.split('='), zh = kopf.replace(/\*$/, '');
      const wikt = kopf.endsWith('*') ? wiktionary(zh.replace(/^\w+:/, '')) : null;
      if (kopf.endsWith('*') && !wikt) fehler.push(`${zh}: kein Eintrag im Wiktionary`);
      if (!rest || karten.has(zh)) fehler.push(`${zh}: leer oder doppelt`);
      const ja = (rest || '').split('/').map(x => {
        const [wort, ziel] = x.split('@'), [w, l] = wort.split(':'), [zw, zl] = (ziel || '').split(':');
        const da = ziel && !ziel.startsWith('#') ? steht(zw, zl)
          : steht(w, l) || ['する', 'の'].some(ende => w.endsWith(ende) && steht(ohne(w, ende), l && ohne(l, ende)));
        if (!da) fehler.push(`${zh}: ${x} steht nicht im JMdict`);
        const wie = [w, l, ZIFFERN[w], w.replace(/(.)々/g, '$1$1'), ohne(w, 'する')];
        if (wikt && !wie.some(y => y && wikt.text.includes(y))) fehler.push(`${zh}: ${w} steht nicht im Wiktionary-Eintrag ${wikt.wort}`);
        // Bei Wörtern in Kana hilft die Kanji-Schreibung, den richtigen Eintrag zu finden
        const best = !l && !ziel && kana.get(w)?.toSorted((a, b) => b.inKana - a.inKana || b.rang - a.rang)[0];
        const s = ziel?.startsWith('#') ? `${w} ${ziel}` : ziel ? `${zw} ${zl}`.trim() : best?.kanji ? `${best.kanji} ${w}` : null;
        return { w, ...(l ? { l } : {}), ...(s ? { s } : {}) };
      });
      karten.set(zh, { ja, ...(wikt ? { ja_wikt: wikt.wort } : {}) });
    }
  }
  if (fehler.length) throw new Error('japanisch.txt:\n' + fehler.join('\n'));
  return { stand, fuer: (typ, zeichen) => karten.get(`${typ}:${zeichen}`) || karten.get(zeichen), karten };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { stand, karten } = ladeJapanisch();
  const wikt = [...karten.values()].filter(k => k.ja_wikt).length;
  console.log(`${karten.size} Zeichen und Wörter mit Japanisch: ${wikt} aus dem Wiktionary, ${karten.size - wikt} von der KI zugeordnet. Lesungen aus dem JMdict (Stand ${stand}).`);
  for (const zh of process.argv.slice(2)) console.log(zh, JSON.stringify(karten.get(zh)));
}
