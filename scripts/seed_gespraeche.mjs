// Gespräche nach Bereichen → vocab_items (item_type 'satz').
//
// Quelle: data/mandarin/gespraeche.json. Zhuyin wird aus dem Pinyin erzeugt.
// Prüft vorher, dass jede Zeile so viele Silben wie Schriftzeichen hat und
// dass kein Satz doppelt vorkommt (der Satz ist der Schlüssel des Lernstands).
// Ersetzt alle bisherigen Sätze.
//
// Aufruf: node scripts/seed_gespraeche.mjs [--dry-run]
// Braucht SUPABASE_SECRET_KEY in .env (wird nie ausgegeben).

import { readFileSync } from 'node:fs';
import { zhuyinAusPinyin } from '../js/zhuyin.js';

const SUPA_URL = 'https://qqvmovinqupunbsexiev.supabase.co';
const WURZEL = new URL('..', import.meta.url);
export { zhuyinAusPinyin };   // früher hier definiert, jetzt in js/zhuyin.js (auch für die App)

const quelle = JSON.parse(readFileSync(new URL('data/mandarin/gespraeche.json', WURZEL), 'utf8'));
const zeilen = [];
const gesehen = new Set();
for (const b of quelle.bereiche) {
  b.zeilen.forEach((z, i) => {
    const hanzi = [...z.zh].filter(c => /\p{Script=Han}/u.test(c)).length;
    const silben = z.py.split(' ').filter(t => /^[a-zü:]+[1-5]$/.test(t)).length;
    if (hanzi !== silben) throw new Error(`Bereich ${b.nr}, „${z.zh}“: ${hanzi} Zeichen, aber ${silben} Silben`);
    if (gesehen.has(z.zh)) throw new Error(`Doppelt: ${z.zh}`);
    gesehen.add(z.zh);
    zeilen.push({
      language: 'chinese-tw', item_type: 'satz', level: b.nr, position: i,
      data: {
        zh: z.zh, pinyin: z.py, zhuyin: zhuyinAusPinyin(z.py), de: z.de,
        rolle: z.rolle, dialog: !!z.dialog, bereich: b.nr, titel: b.titel, situation: b.situation,
      },
    });
  });
}
// Satzmuster aus dem Schema-Blatt (data/mandarin/dialoge.json) als Karten:
// vorn Deutsch, gefragt ist das Mandarin (js/karte.js), Beispiele aus den Szenen.
const { schemaBeispiele, pruefeBereich } = await import('../js/dialoge.js');
const dialoge = JSON.parse(readFileSync(new URL('data/mandarin/dialoge.json', WURZEL), 'utf8'));
let muster = 0;
for (const b of dialoge.bereiche) {
  if (!b.schema) continue;
  const fehler = pruefeBereich(b);
  if (fehler.length) throw new Error(`${b.titel}: ${fehler.join('; ')}`);
  const alt = quelle.bereiche.find(x => x.nr === b.nr);
  b.schema.muster.forEach((m, i) => {
    if (gesehen.has(m.zh)) throw new Error(`Doppelt: ${m.zh}`);
    gesehen.add(m.zh);
    muster++;
    zeilen.push({
      language: 'chinese-tw', item_type: 'satz', level: b.nr, position: -100 + i,   // Muster vor den Sätzen lernen
      data: {
        zh: m.zh, pinyin: m.py, zhuyin: zhuyinAusPinyin(m.py), de: m.de, rolle: 'muster', muster: true,
        antwort: m.antwort || null,
        beispiele: schemaBeispiele(b, m).map(z => ({ zh: z.zh, zhuyin: zhuyinAusPinyin(z.py), de: z.de })),
        bereich: b.nr, titel: alt?.titel || b.titel, situation: alt?.situation || b.situation,
      },
    });
  });
}
console.log(`${quelle.bereiche.length} Bereiche, ${zeilen.length - muster} Sätze und ${muster} Satzmuster geprüft`);
if (process.argv.includes('--dry-run')) {
  for (const z of zeilen.slice(0, 4)) console.log(' ', z.data.zh, '|', z.data.zhuyin);
  process.exit(0);
}

const env = Object.fromEntries(readFileSync(new URL('.env', WURZEL), 'utf8').split('\n')
  .filter(l => l.includes('=')).map(l => [l.split('=')[0].trim(), l.split('=').slice(1).join('=').trim()]));
const KEY = env.SUPABASE_SECRET_KEY;
if (!KEY) { console.error('SUPABASE_SECRET_KEY fehlt in .env'); process.exit(1); }
const HEAD = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };

const del = await fetch(`${SUPA_URL}/rest/v1/vocab_items?language=eq.chinese-tw&item_type=eq.satz`, { method: 'DELETE', headers: HEAD });
if (!del.ok) throw new Error(`Löschen: ${del.status} ${await del.text()}`);
const ins = await fetch(`${SUPA_URL}/rest/v1/vocab_items`, { method: 'POST', headers: HEAD, body: JSON.stringify(zeilen) });
if (!ins.ok) throw new Error(`Einfügen: ${ins.status} ${await ins.text()}`);
console.log(`${zeilen.length} Sätze eingespielt.`);
