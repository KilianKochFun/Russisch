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
import { lautVonPinyin } from '../js/zhuyin.js';

const SUPA_URL = 'https://qqvmovinqupunbsexiev.supabase.co';
const WURZEL = new URL('..', import.meta.url);
const TON = { 1: '', 2: 'ˊ', 3: 'ˇ', 4: 'ˋ' };

export function zhuyinAusPinyin(py) {
  return py.split(' ').map(t => {
    const m = t.match(/^([a-zü:]+)([1-5])$/);
    if (!m) return t;                                   // Name in Lateinschrift (Kilian)
    const laut = lautVonPinyin(m[1]);
    if (!laut) throw new Error(`Keine Pinyin-Silbe: ${t}`);
    return m[2] === '5' ? '˙' + laut : laut + TON[m[2]];
  }).join(' ');
}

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
console.log(`${quelle.bereiche.length} Bereiche, ${zeilen.length} Sätze geprüft`);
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
