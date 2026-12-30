// Japanisch für die Karten: liest scripts/japanisch.txt und prüft jedes Wort samt
// Lesung am JMdict (content-private/JMdict_e.gz von http://ftp.edrdg.org/pub/Nihongo/).
// Ergebnis je Karte: [{ w: '歩く', l: 'あるく', s? }], s = Suchtext für den Link, falls er
// nicht einfach „Wort Lesung“ ist. Aufruf allein: node scripts/japanisch.mjs (nur prüfen).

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

export function ladeJapanisch() {
  const { paare, kana, stand } = ladeJmdict();
  const steht = (w, l) => (l ? paare.has(`${w}:${l}`) : kana.has(w));
  const ohne = (x, ende) => (x?.endsWith(ende) ? x.slice(0, -ende.length) : x);
  const karten = new Map(), fehler = [];
  for (const zeile of fs.readFileSync(path.join(WURZEL, 'scripts/japanisch.txt'), 'utf8').split('\n')) {
    if (!zeile || zeile.startsWith('#')) continue;
    for (const karte of zeile.split('|')) {
      const [zh, rest] = karte.split('=');
      if (!rest || karten.has(zh)) fehler.push(`${zh}: leer oder doppelt`);
      karten.set(zh, (rest || '').split('/').map(x => {
        const [wort, ziel] = x.split('@'), [w, l] = wort.split(':'), [zw, zl] = (ziel || '').split(':');
        const da = ziel && !ziel.startsWith('#') ? steht(zw, zl)
          : steht(w, l) || ['する', 'の'].some(ende => w.endsWith(ende) && steht(ohne(w, ende), l && ohne(l, ende)));
        if (!da) fehler.push(`${zh}: ${x} steht nicht im JMdict`);
        // Bei Wörtern in Kana hilft die Kanji-Schreibung, den richtigen Eintrag zu finden
        const best = !l && !ziel && kana.get(w)?.toSorted((a, b) => b.inKana - a.inKana || b.rang - a.rang)[0];
        const s = ziel?.startsWith('#') ? `${w} ${ziel}` : ziel ? `${zw} ${zl}` : best?.kanji ? `${best.kanji} ${w}` : null;
        return { w, ...(l ? { l } : {}), ...(s ? { s } : {}) };
      }));
    }
  }
  if (fehler.length) throw new Error('japanisch.txt:\n' + fehler.join('\n'));
  return { stand, fuer: (typ, zeichen) => karten.get(`${typ}:${zeichen}`) || karten.get(zeichen), karten };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { stand, karten } = ladeJapanisch();
  console.log(`${karten.size} Karten mit Japanisch, alle Wörter im JMdict (Stand ${stand}).`);
  for (const zh of process.argv.slice(2)) console.log(zh, JSON.stringify(karten.get(zh)));
}
