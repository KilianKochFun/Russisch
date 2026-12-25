#!/usr/bin/env node
// Mandarin (Taiwan) neu aufbauen: Bausteine, Zeichen, Wörter mit Leveln — nur
// aus belegten Quellen, nichts aus dem Gedächtnis.
//
// Quellen (alles in content-private/, gitignored):
//   cns/        CNS11643 全字庫, Properties.zip + MapingTables.zip von
//               https://data.gov.tw/dataset/5961 (政府資料開放授權條款 第1版):
//               Taiwan-Norm-Bausteine je Zeichen (flach, Schreibreihenfolge),
//               Zhuyin, Bausteinbilder (cns/bilder/<id>.png)
//   unicode/    EquivalentUnifiedIdeograph.txt (Unicode-Radikalnamen)
//   makemeahanzi.txt  Zerlegung als Baum (für größere Stücke, Abstimmung)
//   cedict.txt, handedict.u8  Bedeutungen (en/de), Lesungen
//   tocfl-1…4.csv     TOCFL-Wortliste (Wörter, Zhuyin, Pinyin)
//   wk-levels.js, wk-radicals-11-60.txt  WaniKani-Namen (privat, © Tofugu)
//   moe/dict_concised_<Version>.xlsx  教育部《國語辭典簡編本》 (Taiwan, CC BY-ND 3.0 TW):
//               Beispielsätze (unverändert, nur ganze Sätze, Eintrag mit unserer Lesung)
//   (Ton: Google zh-TW über scripts/audio_zh.js, Einzelzeichen über ihr Bopomofo;
//    die CNS-Silbenaufnahmen klangen Kilian zu gedehnt und wurden verworfen)
//
// Regeln (mit Kilian festgelegt, Dezember 2026):
// - Bausteine = Taiwan-Norm (CNS). Varianten derselben Form sind EIN Baustein.
//   Wo ein Normteil nirgends einen Namen hat, kommt das nächstgrößere benannte
//   Stück (wie WaniKani: 免 Excuse in 晚). Jeder Baustein hat eine eigene Karte.
// - Namen: WaniKani (Radical, dann Kanji) → Unicode-Radikal → HanDeDict →
//   CC-CEDICT; Positionsvarianten per Abstimmung (CNS ↔ makemeahanzi) oder
//   Bildvergleich (BILD), für den Rest Merknamen (MERK, mit Kilian abgestimmt).
// - Reihenfolge nach Nutzen: Zahlen 一–十 auf Level 1–3 verteilt, dann im
//   Wechsel ein Gesprächszeichen (nur wenn es in einem TOCFL-Wort vorkommt) und
//   ein Zeichen aus TOCFL Band 1; dann Band 2; Gesprächszeichen ohne TOCFL-Wort
//   (Namen, Ausrufe) zuletzt. Wortpartner (什麼, 意思 …) im selben Level.
// - Je Level höchstens 20 Zeichen (+4 für Partner) und 25 neue Bausteine.
// - Wörter: TOCFL-Wörter, sobald alle ihre Zeichen gelernt sind.
//
// Aufruf: node scripts/seed_mandarin.mjs [--dry-run] [--level N]
//   --dry-run  nur rechnen und ausgeben, nichts hochladen
//   --abgleich zeigt, welche Felder der Karten in der App anders wären;
//              mit --schreiben werden genau diese Karten geändert (per id,
//              Lernstand bleibt). Für kleine Korrekturen, statt neu hochladen.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { createRequire } from 'node:module';
import { FESTGELEGT } from './bedeutungen.mjs';

const require = createRequire(import.meta.url);
const { loadCedict, pinyinToZhuyin, deutschVon } = require('./zh_lib.js');

const WURZEL = path.resolve(new URL('..', import.meta.url).pathname);
const CP = path.join(WURZEL, 'content-private');
const SUPA = 'https://qqvmovinqupunbsexiev.supabase.co';
const args = process.argv.slice(2);
const TROCKEN = args.includes('--dry-run');
const MAX_LEVEL = Number(args[args.indexOf('--level') + 1]) || 15;
const MAX_ZEICHEN = 20, PARTNER_EXTRA = 4, MAX_BAUSTEINE = 25, FENSTER = 60, MAX_WOERTER = 30;

const lies = f => fs.readFileSync(path.join(CP, f), 'utf8');
const tabelle = f => lies(f).split(/\r?\n/).filter(Boolean).map(l => l.split('\t'));
const IDC = /[⿰⿱⿲⿳⿴⿵⿶⿷⿸⿹⿺⿻]/u;
const istCJK = z => /\p{Script=Han}|[⺀-⿟]/u.test(z);

// ── Quellen laden ────────────────────────────────────────────────────────────

const uni2cns = new Map(), cns2uni = new Map();
for (const f of ['cns/CNS2UNICODE_BMP.txt', 'cns/CNS2UNICODE_2.txt']) {
  for (const [cns, u] of tabelle(f)) {
    const z = String.fromCodePoint(parseInt(u, 16));
    if (!uni2cns.has(z)) uni2cns.set(z, cns);
    if (!cns2uni.has(cns)) cns2uni.set(cns, z);
  }
}
// „;“ trennt alternative Zerlegungen — die erste gilt.
const komp = new Map(tabelle('cns/CNS_component.txt').map(([c, l]) => [c, l.split(';')[0].split(',')]));
const lesCNS = new Map();
for (const [c, zy] of tabelle('cns/CNS_phonetic.txt')) { if (!lesCNS.has(c)) lesCNS.set(c, []); lesCNS.get(c).push(zy); }
const mma = new Map();
for (const l of lies('makemeahanzi.txt').split('\n')) { try { const e = JSON.parse(l); mma.set(e.character, e); } catch {} }
const cedict = loadCedict(path.join(CP, 'cedict.txt'));
const handedict = loadCedict(path.join(CP, 'handedict.u8'));
const teile = z => komp.get(uni2cns.get(z)) || [];

// WaniKani-Namen
const WK = require(path.join(CP, 'wk-levels.js'));
const wkRad = new Map(WK.RADICALS.map(([, z, n]) => [z, n]));
const wkKanji = new Map(WK.KANJI.map(([, z, n]) => [z, n]));
for (const z of lies('wk-radicals-11-60.txt').split('\n')) {
  if (!z || z.startsWith('#') || /^L\d+/.test(z) || z.startsWith('- ')) continue;
  const [zz, ...n] = z.split(' ');
  if (!wkRad.has(zz)) wkRad.set(zz, n.join(' '));
}
// Unicode: Radikal ↔ Einheitszeichen, Radikalnamen
const radEq = new Map(), radName = new Map();
for (const l of lies('unicode/EquivalentUnifiedIdeograph.txt').split('\n')) {
  const m = l.match(/^([0-9A-F]+)\s*;\s*([0-9A-F]+)\s*#\s*(.+)$/);
  if (!m) continue;
  const a = String.fromCodePoint(parseInt(m[1], 16)), b = String.fromCodePoint(parseInt(m[2], 16));
  radEq.set(a, b); if (!radEq.has(b)) radEq.set(b, a);
  if (!radName.has(b)) radName.set(b, m[3].trim().replace(/^(KANGXI|CJK) RADICAL /, '').toLowerCase().replace(/^./, c => c.toUpperCase()));
}
// WaniKani schreibt manche Radicals mit ähnlich aussehenden Katakana.
const KATAKANA = { '⺊': 'ト', '卜': 'ト', '𠂇': 'ナ', '厶': 'ム', '乂': 'メ', '礻': 'ネ', '彐': 'ヨ' };

// Per Bildvergleich zugeordnet (CNS-Bild = diese Form), mit Kilian geprüft 10.12.2026
const BILD = {
  50: '儿', 49: 'ハ', 5: '丿', 20: '十', 89: 'マ', 74: 'ユ',
  215: '罒', 106: '大', 309: '免', 219: '手', 123: '巾',
};
// Merknamen für Formen ohne Namen in allen Quellen (mit Kilian abgestimmt)
const MERK = { 2: 'Ramp', 140: 'Antlers', 316: 'Lightning', 230: 'Fishbone' };
// Deutsche Bedeutung von Hand, wo das Wörterbuch Kurioses liefert
const DE_FIX = { '刀': 'Messer; Klinge', '己': 'selbst; sich selbst', '也': 'auch; ebenfalls', '士': 'Gelehrter; Krieger' };

// TOCFL-Wörter
const woerter = [];
// Gängige Lesungen: wie oft ein Zeichen in den TOCFL-Wörtern welche Lesung hat
// (auch in Einträgen mit Klammerteil wie „便宜(…)“, die kein eigenes Wort werden)
const tocflLesungen = new Map();
function zaehleLesungen(w, zy) {
  const z = [...w], s = zy.split(/[\s　]+/);
  if (s.length !== z.length) return;
  z.forEach((c, i) => { const m = tocflLesungen.get(c) || {}; m[s[i]] = (m[s[i]] || 0) + 1; tocflLesungen.set(c, m); });
}
for (let band = 1; band <= 4; band++) {
  for (const zeile of lies(`tocfl-${band}.csv`).split('\n').slice(1)) {
    const sp = zeile.match(/("[^"]*"|[^,]*)(,|$)/g)?.map(s => s.replace(/,$/, '').replace(/^"|"$/g, '').trim()) || [];
    if (!sp[2]) continue;
    const zys = (sp[5] || '').split('/'), pys = (sp[3] || '').split('/');
    // TOCFL schreibt optionale Teile in Klammern („電視(機)“ → „ㄉㄧㄢˋ ㄕˋ (ㄐㄧ)“): weg damit.
    const ohneKlammer = s => (s || '').replace(/[（(][^）)]*[）)]/g, '').trim();
    sp[2].split('/').forEach((w, i) => {
      zaehleLesungen(ohneKlammer(w), ohneKlammer(zys[i] || zys[0]));
      if (w && /^\p{Script=Han}+$/u.test(w) && !woerter.some(x => x.w === w)) {
        woerter.push({ w, zy: ohneKlammer(zys[i] || zys[0]), py: ohneKlammer(pys[i] || pys[0]), band });
      }
    });
  }
}
const tocflEinzel = new Map(woerter.filter(x => [...x.w].length === 1).map(x => [x.w, x]));
const inTocfl = new Set(woerter.flatMap(x => [...x.w]));
const gaengigeLesungen = z => Object.entries(tocflLesungen.get(z) || {}).sort((a, b) => b[1] - a[1]).map(([zy]) => zy);

// Gesprächssätze
const gData = JSON.parse(fs.readFileSync(path.join(WURZEL, 'data/mandarin/gespraeche.json'), 'utf8'));
const saetze = (gData.bereiche || gData).flatMap(b => b.zeilen);
const inGespraech = w => saetze.some(s => s.zh.includes(w));

// ── Taiwan: Beispielsätze und Silbenaufnahmen ────────────────────────────────

const MOE_VERSION = '2014_20260929';
export const MOE_QUELLE = `中華民國教育部《國語辭典簡編本》（版本編號：${MOE_VERSION}）`;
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
  return zeilen.slice(1).map(z => Object.fromEntries(zeilen[0].map((k, i) => [k, z[i] ?? ''])));
}
const zyNorm = s => String(s || '').replace(/[\s　]+/g, ' ').trim();
const moe = new Map();
for (const e of leseXlsx(path.join(CP, 'moe', `dict_concised_${MOE_VERSION}.xlsx`))) {
  const k = e['字詞名'].trim();
  if (!moe.has(k)) moe.set(k, []);
  moe.get(k).push(e);
}
// Ganze Beispielsätze (enden auf 。！？) aus dem Eintrag mit unserer Lesung,
// unverändert (Lizenz: keine Änderung), die kürzesten zuerst.
function moeBeispiele(wort, zhuyin) {
  const eintraege = moe.get(wort) || [];
  const passend = eintraege.filter(e => zyNorm(e['注音一式']) === zyNorm(zhuyin));
  const saetze = [];
  for (const e of passend.length ? passend : eintraege.length === 1 ? eintraege : []) {
    for (const zeile of String(e['釋義']).replace(/_x000D_/g, '').split(/\r?\n/)) {
      for (const m of zeile.matchAll(/\[例\]([^\[]*)/g)) {
        for (const teil of m[1].split(/　+|\(\d+\)/)) {
          const s = teil.replace(/◎/g, '').trim();
          if (/[。！？]$/.test(s) && [...s].length >= 5 && s.includes(wort)) saetze.push(s);
        }
      }
    }
  }
  return [...new Set(saetze)].sort((a, b) => [...a].length - [...b].length).slice(0, 3);
}
// Eigene Beispielsätze (data/mandarin/beispiele.json), wo Wörterbuch und
// Gespräche keinen haben. Zhuyin: längste TOCFL-Wörter zuerst, sonst die
// Lesung des Zeichens.
const eigene = JSON.parse(fs.readFileSync(path.join(WURZEL, 'data/mandarin/beispiele.json'), 'utf8')).saetze;
function satzZhuyin(zh) {
  const z = [...zh], aus = [];
  for (let i = 0; i < z.length;) {
    if (!/\p{Script=Han}/u.test(z[i])) { i++; continue; }
    let treffer = null;
    for (let l = Math.min(4, z.length - i); l >= 2 && !treffer; l--) {
      const w = woerter.find(x => x.w === z.slice(i, i + l).join(''));
      if (w && w.zy) treffer = { l, zy: zyNorm(w.zy) };
    }
    if (!treffer) treffer = { l: 1, zy: lesung(z[i]).zhuyin };
    aus.push(treffer.zy);
    i += treffer.l;
  }
  return aus.join('　');
}
const eigeneFuer = text => (eigene[text] || []).map(s => ({ zh: s.zh, de: s.de, zhuyin: satzZhuyin(s.zh) }));

// ── Bausteine benennen ───────────────────────────────────────────────────────

// Unicode-Vertreter: ein Zeichen, das NUR aus diesem Baustein besteht
const vertreter = new Map();
for (const [cns, l] of komp) if (l.length === 1 && cns2uni.has(cns) && !vertreter.has(l[0])) vertreter.set(l[0], cns2uni.get(cns));

// Abstimmung: In jedem Zeichen, dessen CNS-Liste so lang ist wie seine
// makemeahanzi-Zerlegung, Stelle für Stelle zählen, welches Zeichen der Baustein ist.
function blaetter(z, tiefe = 0) {
  const d = mma.get(z)?.decomposition;
  if (!d || d.includes('？') || tiefe > 6 || d === z) return [z];
  const t = [...d].filter(c => !IDC.test(c));
  if (t.length === 1 && t[0] === z) return [z];
  return t.flatMap(x => blaetter(x, tiefe + 1));
}
const stimmen = new Map();
for (const [z, e] of mma) {
  const k = komp.get(uni2cns.get(z));
  if (!k) continue;
  for (const v of [blaetter(z), [...(e.decomposition || '')].filter(c => !IDC.test(c) && c !== '？')]) {
    if (v.length !== k.length || v.length < 2) continue;
    k.forEach((id, i) => {
      if (!stimmen.has(id)) stimmen.set(id, new Map());
      stimmen.get(id).set(v[i], (stimmen.get(id).get(v[i]) || 0) + 1);
    });
  }
}
const abstimmung = new Map();
for (const [id, m] of stimmen) {
  const l = [...m].sort((a, b) => b[1] - a[1]);
  const summe = l.reduce((s, x) => s + x[1], 0);
  if (l[0][1] >= 5 && l[0][1] / summe >= 0.7) abstimmung.set(id, l[0][0]);
}

function nameFuer(z) {
  for (const k of [z, radEq.get(z), KATAKANA[z]].filter(Boolean)) if (wkRad.has(k)) return { name: wkRad.get(k), quelle: 'WaniKani-Radical' };
  for (const k of [z, radEq.get(z)].filter(Boolean)) if (wkKanji.has(k)) return { name: wkKanji.get(k), quelle: 'WaniKani-Kanji' };
  if (radName.has(z)) return { name: radName.get(z), quelle: 'Unicode-Radikal' };
  const de = deutschVon(handedict, z, null).de;
  if (de && !/^\(|Radikal Nr|Kangxi/i.test(de)) return { name: de.replace(/\([^)]*\)/g, '').split(/[;,]/)[0].trim(), quelle: 'HanDeDict' };
  const en = (cedict.get(z) || []).find(e => !e.eigenname)?.defs[0];
  if (en) { const m = en.match(/"([^"]+)" radical/); return { name: m ? m[1] : en.replace(/\(Kangxi radical \d+\)/, '').trim(), quelle: 'CC-CEDICT' }; }
  return null;
}

// CNS-Baustein → { key, zeichen, bild, name, quelle }
const bausteinCache = new Map();
function baustein(id) {
  if (bausteinCache.has(id)) return bausteinCache.get(id);
  let b;
  if (MERK[id]) b = { key: 'cns' + id, zeichen: null, bild: id, name: MERK[id], quelle: 'Merkname' };
  else {
    const v = vertreter.get(id);
    const basis = BILD[id] || (v && nameFuer(v) ? v : abstimmung.get(id) || v || null);
    const n = basis ? nameFuer(basis) : null;
    if (basis && istCJK(basis)) b = { key: basis, zeichen: basis, bild: id, name: n?.name || null, quelle: n?.quelle || 'fehlt' };
    else b = { key: 'cns' + id, zeichen: null, bild: id, name: n?.name || null, quelle: n?.quelle || 'fehlt' };
    if (BILD[id]) b.quelle += ' · Bildvergleich';
  }
  bausteinCache.set(id, b);
  return b;
}
const stueck = z => { const n = nameFuer(z); return { key: z, zeichen: z, bild: null, name: n?.name || null, quelle: (n?.quelle || 'fehlt') + ' · größeres Stück' }; };
const hatName = id => !!baustein(id).name;

// ── Lesung und Bedeutung ─────────────────────────────────────────────────────

function lesung(z) {
  const cns = lesCNS.get(uni2cns.get(z)) || [];
  const eintraege = (cedict.get(z) || []).filter(e => !e.eigenname);
  let haupt = null;
  if (tocflEinzel.has(z)) haupt = { zhuyin: tocflEinzel.get(z).zy, pinyin: eintraege.find(e => pinyinToZhuyin(e.py) === tocflEinzel.get(z).zy)?.py || '', quelle: 'TOCFL' };
  // Vorn steht die erste Lesung aus dem Wörterbuch, die in den TOCFL-Wörtern
  // vorkommt (台 ㄊㄞˊ, nicht ㄊㄞ aus Ortsnamen); ohne TOCFL-Wort die erste.
  const gaengig = gaengigeLesungen(z);
  const belegt = eintraege.map(e => ({ zhuyin: pinyinToZhuyin(e.py), pinyin: e.py })).filter(l => cns.includes(l.zhuyin));
  const ausWort = belegt.find(l => gaengig.includes(l.zhuyin));
  if (!haupt && belegt.length) haupt = { ...(ausWort || belegt[0]), quelle: 'CC-CEDICT, in CNS' };
  if (!haupt) haupt = { zhuyin: cns[0] || '', pinyin: '', quelle: 'CNS' };
  const auch = gaengig.filter(zy => zy !== haupt.zhuyin);
  const weitere = [];
  for (const l of belegt) {
    if (l.zhuyin !== haupt.zhuyin && !auch.includes(l.zhuyin) && !weitere.some(w => w.zhuyin === l.zhuyin)) weitere.push(l);
  }
  return { ...haupt, auch, weitere };
}

function bedeutung(z, pinyin) {
  const de = deutschVon(handedict, z, pinyin || null);
  const en = (cedict.get(z) || []).filter(e => !e.eigenname);
  const passend = en.find(e => !pinyin || e.py === pinyin) || en[0];
  const defs = (passend?.defs || []).filter(d => !/^CL:|^variant of/i.test(d));
  return {
    de: DE_FIX[z] || de.de || defs[0] || '', defs_de: de.defs_de || [],   // keine HanDeDict-Beispiele: nicht sicher Taiwan
    meaning: defs[0] || '', defs,
  };
}

// ── Reihenfolge ──────────────────────────────────────────────────────────────

const gespr = [], kern = [], band2 = [];
for (const c of saetze.map(s => s.zh).join('').match(/\p{Script=Han}/gu)) if (!gespr.includes(c)) gespr.push(c);
for (const x of woerter.filter(x => x.band === 1)) for (const c of x.w) if (!kern.includes(c)) kern.push(c);
for (const x of woerter.filter(x => x.band === 2)) for (const c of x.w) if (!band2.includes(c)) band2.push(c);
const prio = [];
const dazu = l => l.forEach(c => { if (!prio.includes(c) && uni2cns.has(c)) prio.push(c); });
const gNutzbar = gespr.filter(c => inTocfl.has(c));
for (let i = 0; i < Math.max(gNutzbar.length, kern.length); i++) { dazu(gNutzbar.slice(i, i + 1)); dazu(kern.slice(i, i + 1)); }
dazu(band2);
dazu(gespr);
const ZAHLGRUPPEN = [[...'一二三'], [...'四五六'], [...'七八九十']];

// Wortpartner: Ein Zeichen, das allein kein TOCFL-Wort ist, kommt mit dem
// Partner aus seinem ersten Wort (bevorzugt aus den Gesprächen).
const gelernt = new Set();
function partner(c) {
  if (tocflEinzel.has(c)) return [];
  const offen = x => [...x.w].filter(z => z !== c && !gelernt.has(z)).length;
  const w = woerter.filter(x => [...x.w].length >= 2 && [...x.w].length <= 3 && x.w.includes(c))
    .sort((a, b) => inGespraech(b.w) - inGespraech(a.w) || offen(a) - offen(b) || a.band - b.band)[0];
  return w ? [...w.w].filter(x => x !== c) : [];
}

// Zerlegung eines Zeichens: gelernte Zeichen als Ganzes, sonst CNS-Bausteine;
// unbenannte Normteile werden durch das kleinste benannte Teilstück ersetzt.
function planung(c) {
  const ganze = [...(mma.get(c)?.decomposition || '')].filter(t => gelernt.has(t) && t !== c);
  let rest = teile(c).map(id => ({ id }));
  for (const t of ganze) {
    const tt = teile(t);
    for (let i = 0; i + tt.length <= rest.length; i++) {
      if (tt.length && rest.slice(i, i + tt.length).every((x, j) => x.id === tt[j])) { rest.splice(i, tt.length, { zeichen: t }); break; }
    }
  }
  const unbenannt = () => rest.filter(x => x.id && !hatName(x.id));
  if (unbenannt().length) {
    const knoten = [];
    const gehe = (z, tiefe) => {
      if (tiefe > 3) return;
      for (const k of [...(mma.get(z)?.decomposition || '')].filter(x => !IDC.test(x) && x !== '？' && x !== z)) { knoten.push(k); gehe(k, tiefe + 1); }
    };
    gehe(c, 0);
    const kandidaten = [...new Set(knoten)].filter(k => nameFuer(k)).map(k => ({ k, q: teile(k) })).filter(x => x.q.length > 1).sort((a, b) => a.q.length - b.q.length);
    for (const { k, q } of kandidaten) {
      if (!unbenannt().length) break;
      for (let i = 0; i + q.length <= rest.length; i++) {
        const span = rest.slice(i, i + q.length);
        if (span.every((x, j) => x.id === q[j]) && span.some(x => !hatName(x.id))) { rest.splice(i, q.length, { stueck: k }); break; }
      }
    }
    if (unbenannt().length && wkRad.has(c)) rest = [{ stueck: c }];
  }
  // Teile → Bausteine
  const teileListe = rest.map(x => x.zeichen ? { art: 'character', key: x.zeichen, zeichen: x.zeichen }
    : x.stueck ? { art: 'component', ...stueck(x.stueck) } : { art: 'component', ...baustein(x.id) });
  return { c, teile: teileListe };
}

// ── Level bauen ──────────────────────────────────────────────────────────────

const bausteinBekannt = new Map();   // key → Baustein (mit allen CNS-ids)
const offen = [...prio];
const benutzteWoerter = new Set();
const level = [];
for (let L = 1; L <= MAX_LEVEL && offen.length; L++) {
  const zeichen = [], neueB = new Map();
  const versuche = gruppe => {
    gruppe = gruppe.filter(c => !gelernt.has(c) && !zeichen.some(x => x.c === c) && uni2cns.has(c));
    if (!gruppe.length || zeichen.length + gruppe.length > MAX_ZEICHEN + PARTNER_EXTRA) return false;
    const pl = gruppe.map(planung);
    const neu = new Map();
    for (const p of pl) for (const t of p.teile) if (t.art === 'component' && !bausteinBekannt.has(t.key) && !neueB.has(t.key)) neu.set(t.key, t);
    if (neueB.size + neu.size > MAX_BAUSTEINE) return false;
    for (const [k, t] of neu) neueB.set(k, t);
    zeichen.push(...pl);
    gruppe.forEach(c => { const i = offen.indexOf(c); if (i >= 0) offen.splice(i, 1); });
    return true;
  };
  if (L <= 3) versuche(ZAHLGRUPPEN[L - 1]);
  for (const c of offen.slice(0, FENSTER)) {
    if (zeichen.length >= MAX_ZEICHEN) break;
    if (offen.includes(c)) versuche([c, ...partner(c)]);
  }
  for (const [k, t] of neueB) bausteinBekannt.set(k, t);
  zeichen.forEach(x => gelernt.add(x.c));
  const ws = woerter.filter(x => !benutzteWoerter.has(x.w) && [...x.w].every(c => gelernt.has(c)))
    .sort((a, b) => inGespraech(b.w) - inGespraech(a.w) || ([...b.w].length > 1) - ([...a.w].length > 1) || a.band - b.band)
    .slice(0, MAX_WOERTER);
  ws.forEach(x => benutzteWoerter.add(x.w));
  level.push({ L, zeichen, bausteine: [...neueB.values()], woerter: ws });
}

// CNS-ids je Baustein sammeln (Varianten = ein Baustein)
const cnsJeKey = new Map();
for (const id of new Set([...komp.values()].flat())) {
  const b = bausteinCache.get(id);
  if (b) { if (!cnsJeKey.has(b.key)) cnsJeKey.set(b.key, []); cnsJeKey.get(b.key).push(Number(id)); }
}

// ── Zeilen ───────────────────────────────────────────────────────────────────

const rows = [];
const fehlerListe = [];
const bilderNoetig = new Set();
let mitBeispiel = 0; const zaehlTyp = {};
for (const lv of level) {
  lv.bausteine.forEach((b, position) => {
    if (!b.name) fehlerListe.push(`Level ${lv.L}: Baustein ${b.key} hat keinen Namen`);
    const bild = b.zeichen ? null : `bilder/bausteine/${b.bild}.png`;
    if (bild) bilderNoetig.add(b.bild);
    rows.push({ language: 'chinese-tw', item_type: 'component', level: lv.L, position, data: {
      key: b.key, zeichen: b.zeichen, bild, name: b.name, quelle: b.quelle, cns: cnsJeKey.get(b.key) || (b.bild ? [b.bild] : []),
    } });
  });
  lv.zeichen.forEach((x, position) => {
    const les = lesung(x.c);
    const bed = bedeutung(x.c, les.pinyin);
    rows.push({ language: 'chinese-tw', item_type: 'character', level: lv.L, position, data: {
      zeichen: x.c, zhuyin: les.zhuyin, pinyin: les.pinyin, ...bed, ...(les.auch.length ? { auch_lesungen: les.auch } : {}), weitere_lesungen: les.weitere,
      zerlegung: x.teile.map(t => ({ key: `${t.art}:${t.key}`, z: t.zeichen || null, bild: t.zeichen ? null : `bilder/bausteine/${t.bild}.png`, name: t.name || null })),
      quelle_lesung: les.quelle, tocfl: woerter.find(w => w.w.includes(x.c))?.band || null,
      beispiele: moeBeispiele(x.c, les.zhuyin), eigene_beispiele: eigeneFuer(x.c),
    } });
    if (rows.at(-1).data.beispiele.length) { mitBeispiel++; zaehlTyp[rows.at(-1).item_type] = (zaehlTyp[rows.at(-1).item_type] || 0) + 1; }
  });
  lv.woerter.forEach((w, position) => {
    const bed = bedeutung(w.w, null);
    rows.push({ language: 'chinese-tw', item_type: 'word', level: lv.L, position, data: {
      zeichen: w.w, zhuyin: w.zy, pinyin: w.py, ...bed, tocfl: w.band,
      beispiele: moeBeispiele(w.w, w.zy), eigene_beispiele: eigeneFuer(w.w),
    } });
    if (rows.at(-1).data.beispiele.length) { mitBeispiel++; zaehlTyp[rows.at(-1).item_type] = (zaehlTyp[rows.at(-1).item_type] || 0) + 1; }
  });
}

// Mit Kilian festgelegte Bedeutungen gehen vor.
for (const r of rows) Object.assign(r.data, FESTGELEGT[`${r.item_type}:${r.data.zeichen}`]);

// ── Ausgabe ──────────────────────────────────────────────────────────────────

let lesbar = 0;
const alle = new Set();
for (const lv of level) {
  lv.zeichen.forEach(x => alle.add(x.c));
  const jetzt = saetze.filter(s => s.zh.match(/\p{Script=Han}/gu).every(c => alle.has(c))).length;
  console.log(`Level ${String(lv.L).padStart(2)}: ${lv.bausteine.length} Bausteine, ${lv.zeichen.length} Zeichen ${lv.zeichen.map(x => x.c).join('')}, ${lv.woerter.length} Wörter · lesbar ${jetzt}/${saetze.length} Sätze`);
  lesbar = jetzt;
}
console.log(`Zusammen: ${rows.length} Items · ${bilderNoetig.size} Bausteinbilder · Beispielsatz: ${zaehlTyp.word || 0} Wörter, ${zaehlTyp.character || 0} Zeichen`);
if (fehlerListe.length) { console.error(fehlerListe.join('\n')); process.exit(1); }
if (args.includes('--beispiele')) {
  const gesehen = new Set();
  for (const r of rows) for (const s of r.data.eigene_beispiele || []) if (!gesehen.has(s.zh)) { gesehen.add(s.zh); console.log(`${s.zh}  ${s.zhuyin}  — ${s.de}`); }
}
if (args.includes('--diag')) {
  for (const r of rows.filter(r => r.item_type !== 'component' && !r.data.beispiele.length)) {
    const e = moe.get(r.data.zeichen) || [];
    console.log('ohne Satz:', r.data.zeichen, r.data.zhuyin, '| MOE:', e.map(x => zyNorm(x['注音一式']) + (String(x['釋義']).includes('[例]') ? ' [例]' : '')).join(' ; ') || '— kein Eintrag');
  }
}
if (TROCKEN) process.exit(0);

const KEY = process.env.SUPABASE_SECRET_KEY;
if (!KEY) { console.error('SUPABASE_SECRET_KEY fehlt (mit --env-file=.env starten)'); process.exit(1); }
const headers = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
const typen = 'component,character,word,zhuyin';

if (args.includes('--abgleich')) {
  const name = r => `${r.item_type}:${r.data.key || r.data.zeichen}`;
  const r0 = await fetch(`${SUPA}/rest/v1/vocab_items?language=eq.chinese-tw&item_type=in.(${typen})&select=*`, { headers: { ...headers, Range: '0-9999' } });
  if (!r0.ok) throw new Error(`Lesen: ${r0.status} ${await r0.text()}`);
  const live = new Map((await r0.json()).map(r => [name(r), r]));
  let anders = 0;
  for (const neu of rows) {
    const da = live.get(name(neu));
    if (!da) { console.log(`${name(neu)}: fehlt in der App`); continue; }
    const felder = [...new Set([...Object.keys(neu.data), ...Object.keys(da.data)])].filter(k => !isDeepStrictEqual(neu.data[k], da.data[k]));
    if (!felder.length) continue;
    anders++;
    console.log(`L${neu.level} ${name(neu)}\n${felder.map(k => `    ${k}: ${JSON.stringify(da.data[k])} → ${JSON.stringify(neu.data[k])}`).join('\n')}`);
    if (!args.includes('--schreiben')) continue;
    const r = await fetch(`${SUPA}/rest/v1/vocab_items?id=eq.${da.id}`, { method: 'PATCH', headers: { ...headers, Prefer: 'return=representation' }, body: JSON.stringify({ data: neu.data }) });
    if (!r.ok || (await r.json()).length !== 1) throw new Error(`${name(neu)}: nicht gespeichert (${r.status})`);
  }
  console.log(`${anders} Karten ${args.includes('--schreiben') ? 'geändert' : 'anders (nur Vorschau)'}`);
  process.exit(0);
}

// ── Bilder: transparent, 96 px, nach bilder/bausteine/ ───────────────────────
const ziel = path.join(WURZEL, 'bilder', 'bausteine');
fs.mkdirSync(ziel, { recursive: true });
for (const id of bilderNoetig) {
  const aus = path.join(ziel, `${id}.png`);
  if (fs.existsSync(aus)) continue;
  execFileSync('magick', [path.join(CP, 'cns', 'bilder', `${id}.png`), '-fuzz', '20%', '-transparent', 'white', '-resize', '96x96', '-strip', aus]);
}

// ── Hochladen ────────────────────────────────────────────────────────────────
const alt = await (await fetch(`${SUPA}/rest/v1/vocab_items?language=eq.chinese-tw&item_type=in.(${typen})&select=*`, { headers: { ...headers, Range: '0-9999' } })).json();
const sicherung = path.join(CP, `sicherung-vocab-chinese-tw-${new Date().toISOString().slice(0, 10)}.json`);
// Pro Tag nur die ERSTE Sicherung schreiben — ein zweiter Lauf soll den
// ursprünglichen Stand nicht mit dem eben hochgeladenen überschreiben.
if (!fs.existsSync(sicherung)) { fs.writeFileSync(sicherung, JSON.stringify(alt)); console.log(`Gesichert: ${alt.length} alte Zeilen → ${path.relative(WURZEL, sicherung)}`); }
else console.log(`Sicherung von heute liegt schon da (${path.relative(WURZEL, sicherung)}), nicht überschrieben.`);
const del = await fetch(`${SUPA}/rest/v1/vocab_items?language=eq.chinese-tw&item_type=in.(${typen})`, { method: 'DELETE', headers });
if (!del.ok) throw new Error('DELETE: ' + del.status + ' ' + await del.text());
for (let i = 0; i < rows.length; i += 500) {
  const r = await fetch(`${SUPA}/rest/v1/vocab_items`, { method: 'POST', headers, body: JSON.stringify(rows.slice(i, i + 500)) });
  if (!r.ok) throw new Error('INSERT: ' + r.status + ' ' + await r.text());
}
console.log(`✓ ${rows.length} Items hochgeladen (Sätze bleiben unberührt)`);
