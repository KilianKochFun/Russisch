// Amtliche Beispielsätze für Karten suchen, die noch zu wenige haben.
//
// Quellen (content-private/, nicht im Repo; Links und Lizenzen in QUELLEN.md):
//   moe/dict_concised_….xlsx  教育部《國語辭典簡編本》   q: 'moe'
//   moe/dict_mini_….xlsx      教育部《國語小字典》, mit Zhuyin   q: 'mini'
//   naer/tbcl-grammar.csv     國家教育研究院, Grammatikliste   q: 'naer'
// Genommen werden nur ganze Sätze, unverändert. Welches Wort im Satz steht, entscheidet
// die Trennung in Wörter (längstes zuerst): 有機會 zählt nicht für 有機.
//
// Aufruf: node --env-file=.env scripts/saetze_suchen.mjs [--soll 3] [--je 4] [--level 11]
//   zeigt je Karte mit weniger als `soll` Sätzen bis zu `je` Vorschläge als fertige
//   Einträge für content-private/inhalte/saetze.json. Dann von Hand: Passt der Satz zur
//   Bedeutung der Karte? Deutsch (`de`) dazuschreiben. Wo nichts passt, einen eigenen
//   Satz mit q: 'ki' schreiben. Danach seed_mandarin.mjs --zhuyin, inhalte.mjs
//   --schreiben, audio_zh.js.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const CP = new URL('../content-private/', import.meta.url).pathname;
const zahl = (name, sonst) => (process.argv.includes(name) ? Number(process.argv[process.argv.indexOf(name) + 1]) : sonst);
const SOLL = zahl('--soll', 3), JE = zahl('--je', 4), LEVEL = zahl('--level', null);
const KEY = process.env.SUPABASE_SECRET_KEY;
if (!KEY) { console.error('SUPABASE_SECRET_KEY fehlt (mit --env-file=.env starten)'); process.exit(1); }

// xlsx ist ein Zip mit XML: entpacken, Tabelle 1 lesen, erste Zeile = Spaltennamen.
function leseXlsx(datei) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xlsx-'));
  execFileSync('unzip', ['-o', '-q', datei, '-d', tmp]);
  const dec = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
  const ss = [...fs.readFileSync(path.join(tmp, 'xl/sharedStrings.xml'), 'utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map(m => dec([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')));
  const spalte = ref => { let n = 0; for (const c of ref.match(/^[A-Z]+/)[0]) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
  const zeilen = [];
  for (const r of fs.readFileSync(path.join(tmp, 'xl/worksheets/sheet1.xml'), 'utf8').matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const z = [];
    for (const c of r[1].matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = (c[3] || '').match(/<v>([\s\S]*?)<\/v>/)?.[1];
      z[spalte(c[1])] = /t="s"/.test(c[2]) ? ss[+v] : v != null ? dec(v) : '';
    }
    zeilen.push(z);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  return zeilen.slice(1).map(z => Object.fromEntries(zeilen[0].map((k, i) => [k, String(z[i] ?? '').replace(/_x000D_/g, '')])));
}
const neueste = anfang => path.join(CP, 'moe', fs.readdirSync(path.join(CP, 'moe')).filter(f => f.startsWith(anfang)).sort().at(-1));
const han = s => s.match(/\p{Script=Han}/gu) || [];
const glatt = s => String(s || '').replace(/[\s　]+/g, ' ').trim();

// ── Sätze sammeln ────────────────────────────────────────────────────────────

const pool = new Map();
const paarig = s => s.split('「').length === s.split('」').length;
function rein(zh, o) {
  if (/^[\p{Script=Han}「『][\p{Script=Han}，、。！？；：「」『』0-9]*[。！？]$/u.test(zh) && paarig(zh) && han(zh).length >= 4 && han(zh).length <= 20 && !pool.has(zh)) pool.set(zh, { zh, ...o });
}
// Grundschul-Wörterbuch: 「…。」, hinter jedem Zeichen sein Zhuyin
for (const x of leseXlsx(neueste('dict_mini_'))) for (const m of x['解釋'].matchAll(/「([^「」]*[。！？])」/g)) {
  const zy = [];
  const zh = m[1].replaceAll('&&', '').replace(/(\p{Script=Han})([ㄅ-ㄩ˙ˊˇˋ]*)/gu, (_, c, z) => { zy.push(z); return c; }).replace(/\s/g, '');
  if (!/[&ㄅ-ㄩ]/.test(zh) && zy.every(Boolean)) rein(zh, { q: 'mini', eintrag: x['單字'], zy: zy.join(' ') });
}
const wortschatz = new Set(fs.readFileSync(path.join(CP, 'naer/tocfl_words.json'), 'utf8').trim().split('\n').map(l => JSON.parse(l)).flatMap(x => [x.text, ...x.text_alt]));
for (const x of leseXlsx(neueste('dict_concised_'))) {
  const eintrag = x['字詞名'].trim();
  if ([...eintrag].length <= 4) wortschatz.add(eintrag);
  // Beispiele stehen hinter [例]; ab der nächsten Nummer „(2)“ folgt wieder eine Erklärung.
  for (const zeile of x['釋義'].split(/\r?\n/)) for (const m of zeile.matchAll(/\[例\]([^\[]*)/g)) {
    for (const s of m[1].split(/\(\d+\)/)[0].split(/　+/)) rein(s.replaceAll('◎', '').trim(), { q: 'moe', eintrag, lesung: glatt(x['注音一式']) });
  }
}
for (const l of fs.readFileSync(path.join(CP, 'naer/tbcl-grammar.csv'), 'utf8').trim().split('\n').slice(1)) {
  const m = l.match(/^(\d+),.*,[\d*]+,"?(.*?)"?$/);
  if (m && !/[_/（）A-Z：]/.test(m[2])) for (const s of m[2].match(/[^。！？]+[。！？]+/g) || []) rein(s.trim(), { q: 'naer', nr: Number(m[1]) });
}

// ── Karten und was sie schon haben ───────────────────────────────────────────

const karten = [];
for (let von = 0; ; von += 1000) {
  const r = await fetch(`https://qqvmovinqupunbsexiev.supabase.co/rest/v1/vocab_items?language=eq.chinese-tw&item_type=in.(character,word)&select=item_type,level,data&order=level,item_type,position&offset=${von}&limit=1000`,
    { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
  if (!r.ok) throw new Error(`Lesen: ${r.status} ${await r.text()}`);
  const teil = await r.json();
  karten.push(...teil);
  if (teil.length < 1000) break;
}
const bekannt = new Set(karten.filter(k => k.item_type === 'character').map(k => k.data.zeichen));
for (const k of karten) wortschatz.add(k.data.zeichen);
const { saetze } = JSON.parse(fs.readFileSync(path.join(CP, 'inhalte/saetze.json'), 'utf8'));
const hat = new Map(), schon = new Map(saetze.map(s => [s.zh, s]));
for (const s of saetze) for (const f of s.fuer) hat.set(f, (hat.get(f) || 0) + 1);

function trenne(satz) {
  const z = [...satz], aus = [];
  for (let i = 0; i < z.length;) {
    let l = Math.min(5, z.length - i);
    while (l > 1 && !wortschatz.has(z.slice(i, i + l).join(''))) l--;
    aus.push(z.slice(i, i + l).join(''));
    i += l;
  }
  return aus;
}
const nachWort = new Map();
for (const s of pool.values()) for (const w of new Set(trenne(s.zh))) nachWort.set(w, [...(nachWort.get(w) || []), s]);

// Leicht zuerst: wenige unbekannte Zeichen, eher kurz, am liebsten aus dem eigenen Eintrag.
const fremd = s => new Set(han(s.zh).filter(c => !bekannt.has(c))).size;
const schwere = (s, w) => fremd(s) * 2.5 + Math.abs(han(s.zh).length - 8) * 0.5 - (s.eintrag === w ? 2.5 : 0);
const gesehen = new Set();
for (const { level, data: { zeichen: w, zhuyin, de, auch_lesungen = [], weitere_lesungen = [] } } of karten) {
  if (gesehen.has(w) || (LEVEL && level !== LEVEL) || (hat.get(w) || 0) >= SOLL) continue;
  gesehen.add(w);
  // Zeichen mit mehreren Lesungen nur aus dem Eintrag mit der Lesung der Karte
  const mehrdeutig = [...w].length === 1 && auch_lesungen.length + weitere_lesungen.length;
  const passend = (nachWort.get(w) || []).filter(s => !schon.get(s.zh)?.fuer.includes(w) && (!mehrdeutig || (s.eintrag === w && s.lesung === glatt(zhuyin))));
  console.log(`\n${w}  ${glatt(zhuyin)}  ${de}  (Level ${level}, hat ${hat.get(w) || 0})`);
  for (const { lesung, ...s } of passend.sort((a, b) => schwere(a, w) - schwere(b, w)).slice(0, JE)) {
    console.log(schon.has(s.zh) ? `  schon da, nur „${w}“ bei fuer ergänzen: ${s.zh}` : `  ${JSON.stringify({ ...s, de: '', fuer: [w] })}`);
  }
}
if (!gesehen.size) console.log(`Alle Karten haben mindestens ${SOLL} Sätze.`);
