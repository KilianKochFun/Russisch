// Gespräche (eigener Lernpfad) → vocab_items: die Karten der Levels.
//
// Quelle: content-private/inhalte/dialoge.json (Arbeitskopie der Datenbank,
// scripts/inhalte.mjs). Je Bereich (= Gesprächslevel, nr):
//   - schema.muster  → item_type 'muster' (Satzmuster mit Beispielen aus den Szenen)
//   - schema.woerter → item_type 'gwort'  (Wörter des Bereichs)
// Auf der Karte vorn Mandarin, gefragt ist das Deutsche (js/karte.js).
// Prüft vorher jeden Bereich (js/dialoge.js: Silben = Zeichen, Pinyin,
// Beispiele kommen in den Szenen vor) und dass kein Muster/Wort doppelt
// vorkommt (zh ist der Schlüssel des Lernstands: muster:<zh>, gwort:<zh>).
// Ersetzt alle bisherigen Gesprächskarten (auch die alten Satz-Karten 'satz').
//
// Aufruf: node scripts/seed_gespraeche.mjs [--dry-run | --abgleich [--schreiben]]
// Braucht SUPABASE_SECRET_KEY in .env (wird nie ausgegeben).

import { readFileSync } from 'node:fs';
import { zhuyinAusPinyin } from '../js/zhuyin.js';
import { pruefeBereich, schemaBeispiele } from '../js/dialoge.js';

const SUPA_URL = 'https://qqvmovinqupunbsexiev.supabase.co';
const WURZEL = new URL('..', import.meta.url);

const daten = JSON.parse(readFileSync(new URL('content-private/inhalte/dialoge.json', WURZEL), 'utf8'));
const zeilen = [];
const gesehen = new Set();
for (const b of daten.bereiche) {
  const fehler = pruefeBereich(b);
  if (fehler.length) throw new Error(`${b.titel}: ${fehler.join('; ')}`);
  const neu = (typ, z, i, extra = {}) => {
    const key = `${typ}:${z.zh}`;
    if (gesehen.has(key)) throw new Error(`Doppelt: ${key}`);
    gesehen.add(key);
    zeilen.push({
      language: 'chinese-tw', item_type: typ, level: b.nr, position: i,
      data: { zh: z.zh, pinyin: z.py, zhuyin: zhuyinAusPinyin(z.py), de: z.de, bereich: b.nr, titel: b.titel, ...extra },
    });
  };
  (b.schema?.muster || []).forEach((m, i) => neu('muster', m, i, {
    antwort: m.antwort || null,
    beispiele: schemaBeispiele(b, m).map(z => ({ zh: z.zh, zhuyin: zhuyinAusPinyin(z.py), de: z.de })),
  }));
  (b.schema?.woerter || []).forEach((w, i) => neu('gwort', w, i));
}
const zahl = typ => zeilen.filter(z => z.item_type === typ).length;
console.log(`${daten.bereiche.length} Level geprüft: ${zahl('muster')} Muster, ${zahl('gwort')} Wörter`);
if (process.argv.includes('--dry-run')) {
  for (const z of zeilen.slice(0, 3)) console.log(' ', z.item_type, z.data.zh, '|', z.data.zhuyin, '|', z.data.de);
  process.exit(0);
}

const env = Object.fromEntries(readFileSync(new URL('.env', WURZEL), 'utf8').split('\n')
  .filter(l => l.includes('=')).map(l => [l.split('=')[0].trim(), l.split('=').slice(1).join('=').trim()]));
const KEY = env.SUPABASE_SECRET_KEY;
if (!KEY) { console.error('SUPABASE_SECRET_KEY fehlt in .env'); process.exit(1); }
const HEAD = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };

// --abgleich: nur Karten anfassen, deren Inhalt sich geändert hat (zeigt alt → neu,
// mit --schreiben live). Neue oder gelöschte Karten brauchen den vollen Lauf.
if (process.argv.includes('--abgleich')) {
  const r = await fetch(`${SUPA_URL}/rest/v1/vocab_items?language=eq.chinese-tw&item_type=in.(muster,gwort)&select=id,item_type,data`, { headers: HEAD });
  if (!r.ok) throw new Error(`Lesen: ${r.status} ${await r.text()}`);
  const da = new Map((await r.json()).map(z => [`${z.item_type}:${z.data.zh}`, z]));
  const gleich = (a, b) => JSON.stringify(a, Object.keys(a).sort()) === JSON.stringify(b, Object.keys(a).sort()) && JSON.stringify(a.beispiele) === JSON.stringify(b.beispiele);
  const norm = d => ({ ...d, beispiele: d.beispiele?.map(({ zh, zhuyin, de }) => ({ zh, zhuyin, de })) });
  for (const z of zeilen) {
    const alt = da.get(`${z.item_type}:${z.data.zh}`);
    if (!alt) { console.log(`fehlt in der Datenbank: ${z.item_type}:${z.data.zh}`); continue; }
    if (gleich(norm(z.data), norm(alt.data))) continue;
    console.log(`${z.item_type}:${z.data.zh}  ${alt.data.de} → ${z.data.de}${z.data.beispiele ? '  (Beispiele)' : ''}`);
    if (!process.argv.includes('--schreiben')) continue;
    const p = await fetch(`${SUPA_URL}/rest/v1/vocab_items?id=eq.${alt.id}`, { method: 'PATCH', headers: { ...HEAD, Prefer: 'return=minimal' }, body: JSON.stringify({ data: z.data }) });
    if (!p.ok) throw new Error(`Ändern: ${p.status} ${await p.text()}`);
  }
  process.exit(0);
}

const del = await fetch(`${SUPA_URL}/rest/v1/vocab_items?language=eq.chinese-tw&item_type=in.(satz,muster,gwort)`, { method: 'DELETE', headers: HEAD });
if (!del.ok) throw new Error(`Löschen: ${del.status} ${await del.text()}`);
const ins = await fetch(`${SUPA_URL}/rest/v1/vocab_items`, { method: 'POST', headers: { ...HEAD, Prefer: 'return=minimal' }, body: JSON.stringify(zeilen) });
if (!ins.ok) throw new Error(`Einfügen: ${ins.status} ${await ins.text()}`);
console.log(`${zeilen.length} Karten eingespielt.`);
