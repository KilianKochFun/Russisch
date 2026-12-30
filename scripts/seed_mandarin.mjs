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
//   tocfl-1…4.csv     TOCFL-Wortliste 2018, Stufen bis A2 (Wörter, Zhuyin, Pinyin):
//                     Grundlage für Auswahl und Reihenfolge
//   naer/tocfl-202307.csv, 華語八千詞表20240923.xlsx  TOCFL-Wortliste, heutige Stufen
//                     (nur für die Angabe auf der Karte). Alle Links: QUELLEN.md
//   naer/             國家教育研究院 (Taiwan), 臺灣華語文能力基準: 14 423 Wörter mit
//                     Zhuyin und Häufigkeit gesprochen/geschrieben je Million
//                     (tocfl_words.json aus dem Paket docs.rs/crate/tocfl 0.5.0),
//                     Grammatikliste tbcl-grammar.csv (github.com/ivankra/tocfl)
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
// - Reihenfolge (Kilian, 29.12.2026), Wörter bestimmen alles andere:
//   1. Was in Taiwan am häufigsten gesprochen wird, zuerst (A1, dann A2, dazu
//      die Wörter der Gespräche). Reisewörter (VORN) werden vorgezogen.
//   2. Gerechnet wird Nutzen durch Aufwand: Ein Wort, dessen Zeichen aus schon
//      gelernten Bausteinen bestehen, kommt vor einem gleich häufigen mit
//      neuen. Ist das Level voll mit Bausteinen, geht es nur noch mit bekannten.
//   3. Grammatikzeichen (GRAMMATIK) in kleinen Portionen, etwa 5 je Level, in
//      der Folge der amtlichen Grammatikliste; mit Level 10 ist A1–A2 da.
//   4. Größe wie WaniKani ohne Kana-Wörter: höchstens 36 Zeichen, 30 Bausteine,
//      80 Wörter; nie mit seltenen Wörtern auffüllen (SELTEN).
// - Level 1 und 2 waren schon begonnen: Ihre Zeichen bleiben (ANGEFANGEN). Was in
//   Level 2 dazukommt, trägt `nachtrag` und zählt nicht für den Aufstieg.
//
// Aufruf: node scripts/seed_mandarin.mjs --level N          nur rechnen und ausgeben
//         … --liste                                           dazu jede Karte mit Bedeutung
//         node --env-file=.env … --level N --abgleich         zeigt, was in der App anders wäre
//         … --abgleich --schreiben                            trägt genau das ein: neue Karten
//              dazu, geänderte per id (Lernstand bleibt). Karten, an denen schon jemand
//              lernt, werden nie gelöscht und nie in ein höheres Level geschoben.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { createRequire } from 'node:module';
import { FESTGELEGT, NEU, NACH_MINISTERIUM } from './bedeutungen.mjs';

const require = createRequire(import.meta.url);
const { loadCedict, pinyinToZhuyin, deutschVon } = require('./zh_lib.js');

const WURZEL = path.resolve(new URL('..', import.meta.url).pathname);
const CP = path.join(WURZEL, 'content-private');
const SUPA = 'https://qqvmovinqupunbsexiev.supabase.co';
const args = process.argv.slice(2);
const MAX_LEVEL = args.includes('--level') ? Number(args[args.indexOf('--level') + 1]) : 10;
// Größe je Level: [Zeichen, neue Bausteine]
const GROESSE = { 1: [18, 25], 2: [35, 33] }, SONST = [36, 30], MAX_WOERTER = 80;
const SELTEN = 40;   // seltener als so oft je Million gesprochen: nicht aufnehmen (außer A1/A2)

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
const KATAKANA = { '⺊': 'ト', '卜': 'ト', '𠂇': 'ナ', '厶': 'ム', '乂': 'メ', '礻': 'ネ', '彐': 'ヨ', '㐅': 'メ', '辶': '⻌', '爫': '⺤' };

// Per Bildvergleich zugeordnet (CNS-Bild = diese Form), mit Kilian geprüft 10.12.2026
const BILD = {
  50: '儿', 49: 'ハ', 5: '丿', 20: '十', 89: 'マ', 74: 'ユ',
  215: '罒', 106: '大', 309: '免', 219: '手', 123: '巾',
  // 29.12.2026 (Kilian: „wie du meinst“): gestauchte Formen
  208: '止', 27: '匕', 340: '立', 369: '至', 411: '聿', 481: '重', 239: '月',
};
// Merknamen für Formen ohne Namen in allen Quellen (mit Kilian abgestimmt)
const MERK = {
  2: 'Ramp', 140: 'Antlers', 316: 'Lightning', 230: 'Fishbone',
  // 29.12.2026, von der KI vergeben (Kilian: „wie du meinst“)
  207: 'Stride', 98: 'Antenna', 497: 'Chinese', 395: 'Two Hands', 34: 'Kick', 321: 'Drawers', 118: 'Few', 337: 'Sister',
};
const MERK_ZEICHEN = {
  '至': 'Arrive', '疌': 'Haste', '曷': 'Thirst', '飠': 'Food', '甬': 'Bucket', '冉': 'Whiskers', '乛': 'Bent Line', '丅': 'Nail',
  '弔': 'Crane', '尢': 'Limp', '睘': 'Ring', '龶': 'Plant', '冎': 'Bone', '帶': 'Belt', '戊': 'Halberd', '夬': 'Decide',
  '孑': 'Lonely Child', '尌': 'Planting', '襄': 'Helper', '戉': 'Battle Axe', '婁': 'Basket', '畏': 'Fear', '久': 'Long Time',
};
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

// Gespräche: Sätze (für die Ausgabe „lesbar“) und Wörter
const bereiche = JSON.parse(fs.readFileSync(path.join(WURZEL, 'content-private/inhalte/dialoge.json'), 'utf8')).bereiche;
const saetze = [...new Set(bereiche.flatMap(b => b.szenen.flatMap(s => s.varianten.flatMap(v => v.zeilen))).map(z => z.zh).filter(Boolean))];
const gespraechswoerter = bereiche.flatMap(b => b.schema.woerter);

// ── Wortliste: TOCFL bis A2, Gespräche, dazu häufig Gesprochenes ─────────────

const naer = new Map();
for (const l of lies('naer/tocfl_words.json').trim().split('\n')) {
  const x = JSON.parse(l);
  [x.text, ...x.text_alt].forEach((w, i) => {
    const s = x.spoken_per_million || 0;
    if (!naer.has(w) || naer.get(w).s < s) naer.set(w, { s, stufe: x.tocfl_level, zy: i ? x.zhuyin_alt[i - 1] || '' : x.zhuyin, py: i ? x.pinyin_alt[i - 1] || '' : x.pinyin });
  });
}
const gesprochen = w => naer.get(w)?.s || 0;
// Schreibweise wie TOCFL: 一 und 不 im Wörterbuchton, Punkt vor der Silbe.
function lautschrift(w, zy) {
  const s = zy.replace(/一/g, 'ㄧ').replace(/[\s　]+/g, ' ').trim().split(' ').map(x => x.replace(/^(.+)˙$/, '˙$1').replace('˙ㄇㄛ', '˙ㄇㄜ'));
  if (s.length !== [...w].length) return null;
  return [...w].map((c, i) => c === '一' ? 'ㄧ' : c === '不' ? 'ㄅㄨˋ' : s[i]).join('　');
}
const zhuyinAus = py => py.split(' ').map(pinyinToZhuyin).join(' ');
// In Taiwan sagt man es anders (公車, 這裡, 一點 …)
const NICHT_TAIWAN = w => w === '公共汽車' || (/兒$/.test(w) && !['女兒', '嬰兒'].includes(w));
// Braucht man auf der Reise, steht in der Häufigkeitsliste aber weit hinten
const VORN = new Set(['禮拜', '朋友', '名字', '知道', '七', '八', '九', '十', '台灣', '錢', '多少', '貴', '便宜', '買', '吃', '好吃', '喝', '水', '茶', '咖啡', '飯', '左邊', '右邊', '廁所', '捷運站', '出口', '入口', '車站', '公車', '票', '痛', '藥', '熱', '冷', '電話', '東西', '喜歡', '工作']);
// Seltener gezählt, im Alltag trotzdem nützlich
const AUCH = new Set('便當 生意 明白 常見 正好 別的 自信 中年 了不起 午飯 在意 多麼 大小 客氣 思想 明明 有意思 歡喜 知名 說不定 零用錢 外國 多久 自動 電動 放學 難過 掰掰 一會 有錢 來回 中藥 作家 作文 想起 不見了 出國 運氣 難題 後天 話題 早安 晚安 生日 天天 女生 男生 手機 房間 打開 有空 上車 下車 回家 開車 外國人 好喝 好玩 便利商店 夜市 雨傘 上班 下班'.split(' '));
// Häufig in der Liste, aber Schriftsprache oder für den Anfang nutzlos
const PAPIERDEUTSCH = new Set('他人 人文 大會 國會 明日 好意思 文人 好在 大大小小 上天 早日 早年 一再 住家 用意 運作 長年 多半 一時 今日 重大 作用 天然 運用 人工 做人 大氣 定位 面對 上下 上台 下台 回想 現今 人道 出面 說出 做出 看出 可見 小看 不便 不時 難關 定時 電台 分子 影像 百姓 老百姓 大地 再生 帶動 水分 人間 著名 如今 然而 人為 外來 加工 興起 作為 近年 前往 當下 雙方 生長 道路 西元 人員 自我 腦子 進口 當作 子女 得以 歲月 教會 前進 人心 大師 以往 往生 多數 一帶 大腦 動手 視為 有心 特地 見到 開花 公開 地位 當中'.split(' '));
// Amtliche Reihen, die in der Wortliste nur als Muster stehen (星期～/禮拜～, ～人)
const REIHEN = [...[...'一二三四五六'].map(z => ['禮拜' + z, 'li3 bai4 ' + { 一: 'yi1', 二: 'er4', 三: 'san1', 四: 'si4', 五: 'wu3', 六: 'liu4' }[z]]),
  ['日本人', 'ri4 ben3 ren2'], ['美國人', 'mei3 guo2 ren2'], ['台灣人', 'tai2 wan1 ren2'], ['中國人', 'zhong1 guo2 ren2']];
const wortliste = new Map();
// TOCFL-Einträge ohne Abstand zwischen den Silben oder mit 一 statt ㄧ glätten
const glatt = (w, zy) => { const s = zy.replace(/[\uE000-\uF8FF]/g, '　').replace(/一/g, 'ㄧ').replace(/([ㄅ-ㄩ]+)˙(?![ㄅ-ㄩ])/g, '˙$1').replace(/([ˊˇˋ])(?=[ㄅ-ㄩ˙])/g, '$1　').split(/[\s　]+/).filter(Boolean); return s.length === [...w].length ? s.join('　') : zy; };
for (const x of woerter) if (!NICHT_TAIWAN(x.w)) wortliste.set(x.w, { ...x, zy: glatt(x.w, x.zy) });
for (const g of gespraechswoerter) if (!wortliste.has(g.zh)) wortliste.set(g.zh, { w: g.zh, zy: lautschrift(g.zh, zhuyinAus(g.py)), py: g.py, band: null });
for (const [w, py] of REIHEN) if (!wortliste.has(w)) wortliste.set(w, { w, zy: lautschrift(w, zhuyinAus(py)), py, band: null });
for (const [w, x] of naer) {
  // Einzelne Zeichen stehen schon auf der Zeichenkarte
  if (wortliste.has(w) || (x.s < SELTEN && !VORN.has(w) && !AUCH.has(w)) || PAPIERDEUTSCH.has(w) || [...w].length < 2 || !/^\p{Script=Han}+$/u.test(w) || NICHT_TAIWAN(w)) continue;
  const zy = lautschrift(w, x.zy);
  if (zy) wortliste.set(w, { w, zy, py: x.py.replace(/\s+/g, ''), band: null });
}
const imGespraech = new Set(gespraechswoerter.map(g => g.zh));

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
// Eigene Beispielsätze (content-private/inhalte/beispiele.json), wo Wörterbuch und
// Gespräche keinen haben. Zhuyin: längste TOCFL-Wörter zuerst, sonst die
// Lesung des Zeichens.
const eigene = JSON.parse(fs.readFileSync(path.join(WURZEL, 'content-private/inhalte/beispiele.json'), 'utf8')).saetze;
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
  if (MERK_ZEICHEN[z]) return { name: MERK_ZEICHEN[z], quelle: 'Merkname' };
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
    let basis = BILD[id] || (v && nameFuer(v) ? v : abstimmung.get(id) || v || null);
    if (basis === '卜') basis = '⺊';   // dieselbe Form, beide „Toe“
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

// ── Herkunft: steht auf jeder Karte (Kilian, 29.12.2026: „markieren, wo du die
// Sachen her hast“) ──────────────────────────────────────────────────────────
// Stufe nach der amtlichen TOCFL-Wortliste 華語八千詞表, letzte Fassung 23.09.2024
// (naer/華語八千詞表20240923.xlsx). Gelesen wird die aufbereitete Fassung 202307 mit
// Nummern: Wörter und Stufen sind gleich (29.12.2026 alle 7517 Einträge verglichen,
// nur der leichte Ton ist anders notiert). Die Stufen gelten so seit 2022.
// Ausgewählt und sortiert wurde mit der Fassung 2018 (tocfl-1…4.csv, `band`).
const STUFE = { L0: 'Vorstufe zu A1', L1: 'Stufe A1', L2: 'Stufe A2', L3: 'Stufe B1', L4: 'Stufe B2', L5: 'Stufe C1/C2' };
const STUFE_2018 = { 1: STUFE.L0, 2: STUFE.L0, 3: STUFE.L1, 4: STUFE.L2 };
const pyGlatt = p => (p || '').toLowerCase().normalize('NFD').replace(/\u0306/g, '\u030c').replace(/[^a-z\u0300\u0301\u0304\u0308\u030c]/g, '');
const tocfl2024 = new Map();
for (const zeile of lies('naer/tocfl-202307.csv').trim().split('\n').slice(1)) {
  const sp = [...zeile.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map(m => m[1].replace(/^"|"$/g, '').replaceAll('""', '"').trim());
  const formen = [...sp[1].split('/').map(w => [w, sp[3]]), ...(sp[5] ? JSON.parse(sp[5]).map(v => [v.Traditional, v.Pinyin]) : [])];
  for (const [w, py] of formen) for (const f of new Set([w, w.replace(/\(.*?\)/g, ''), w.replace(/[()]/g, '')])) {
    if (!tocfl2024.has(f)) tocfl2024.set(f, []);
    tocfl2024.get(f).push({ id: sp[0], py: pyGlatt(py) });
  }
}
// Mehrere Einträge für dasselbe Wort: der mit unserer Lesung, sonst der leichteste
function tocflEintrag(w) {
  const l = tocfl2024.get(w) || [], py = pyGlatt(wortliste.get(w)?.py);
  return l.find(x => x.py === py) || l[0] || null;
}
const affixe = lies('naer/tbcl-affix.csv');
// Die Namen der Listen macht die App zu Links (js/quellen.js).
function herkunftWort(w) {
  const x = wortliste.get(w), n = naer.get(w), t = tocflEintrag(w);
  const stufe = t && STUFE[t.id.slice(0, 2)], dazu = t ? ` · in der TOCFL-Wortliste 2024: ${stufe}` : ' · steht nicht in der TOCFL-Wortliste 2024';
  if (x?.band) return t ? `TOCFL-Wortliste 2024, ${stufe} (so eingestuft seit 2022)` : `TOCFL-Wortliste 2018, ${STUFE_2018[x.band]} · steht nicht mehr in der TOCFL-Wortliste 2024`;
  if (n) return `Wortliste der Bildungsakademie Taiwan 2022, Stufe ${n.stufe} von 7${n.s ? `, ${Math.round(n.s)}-mal je Million Wörter gesprochen` : ''}${dazu}`;
  if (affixe.includes(w)) return `Wortbildungsliste der Bildungsakademie Taiwan${dazu}`;
  if (imGespraech.has(w)) return `aus deinen Gesprächen, von Claude geschrieben${dazu}`;
  return null;
}
const woerterbuch = (karte, z) => new Set((karte.get(z) || []).flatMap(e => e.defs.map(d => d.split('; Bsp.:')[0].trim())));
function herkunftDeutsch(r) {
  const z = r.data.zeichen, de = r.data.de;
  if (FESTGELEGT[name(r)]?.de) return NACH_MINISTERIUM.includes(z) ? 'nach dem Wörterbuch des Bildungsministeriums (教育部《國語辭典簡編本》)' : 'mit dir festgelegt';
  if (woerterbuch(handedict, z).has(de)) return 'HanDeDict';
  if (woerterbuch(cedict, z).has(de)) return 'CC-CEDICT (englisch, noch nicht übersetzt)';
  return 'von Claude geschrieben, nicht aus dem Wörterbuch';
}
const name = r => `${r.item_type}:${r.data.key || r.data.zeichen}`;
function markiereHerkunft(rows) {
  const erstesWort = new Map();
  for (const r of rows) if (r.item_type === 'word') for (const c of r.data.zeichen) if (!erstesWort.has(c)) erstesWort.set(c, r.data.zeichen);
  for (const r of rows) {
    if (r.item_type === 'component') continue;
    const z = r.data.zeichen, w = r.item_type === 'word' || wortliste.has(z) ? z : erstesWort.get(z);
    const h = w && herkunftWort(w);
    r.data.herkunft = h ? (w === z ? h : `gebraucht für ${w}: ${h}`) : grammatik.has(z) ? 'Grammatikliste der Bildungsakademie Taiwan' : null;
    const nr = h && tocflEintrag(w)?.id;
    if (nr) r.data.tocfl_nr = nr; // Sprungmarke in der lesbaren Liste
    r.data.herkunft_de = herkunftDeutsch(r);
    if (!r.data.herkunft) fehlerListe.push(`${name(r)}: ohne Herkunft`);
  }
}

const zySchluessel = zy => zy.replace(/一/g, 'ㄧ').replace(/[\s　]/g, '');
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

const ANGEFANGEN = { 1: '一二三你我好謝他不們客氣您誰會人日次', 2: '四五六意思中文國對美起沒本關家說天' };
// Grammatik A1–A2 (臺灣華語文能力基準, Stufe 1–3), je Level eine kleine Portion
const GRAMMATIK = { 2: '是的在有嗎', 3: '什麼這那哪', 4: '很了也都和', 5: '怎可以要呢', 6: '給從到就還', 7: '因為所得過', 8: '但比又著如果', 9: '先才離往正', 10: '讓別越而且' };
const grammatik = new Set(Object.values(GRAMMATIK).join(''));
const gelernt = new Set();
// Mindestwert je Prüfungsstufe: Die Liste zählt Gesprochenes aus Funk und
// Fernsehen, da kommt 明天 seltener vor, als man es im Alltag braucht.
const MINDEST = { 1: 800, 2: 300, 3: 80, 4: 20 };
const nutzen = x => Math.sqrt(Math.max(gesprochen(x.w), VORN.has(x.w) ? 5000 : 0, imGespraech.has(x.w) ? 200 : 0, MINDEST[x.band] || 0)) * (x.band === 4 ? 0.6 : 1);
// Zeichen führen nur A1/A2 und die Gespräche ein, nicht die übrigen häufigen Wörter
const quelle = [...wortliste.values()].filter(x => x.band || imGespraech.has(x.w) || VORN.has(x.w));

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
  // 起 wurde mit dem ganzen Stück 走 „Run“ gelernt, das bleibt so
  const benannt = id => hatName(id) && !(c === '起' && Number(id) === 207);
  const unbenannt = () => rest.filter(x => x.id && !benannt(x.id));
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
        if (span.every((x, j) => x.id === q[j]) && span.some(x => !benannt(x.id))) { rest.splice(i, q.length, { stueck: k }); break; }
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
const benutzteWoerter = new Set();
const level = [];
for (let L = 1; L <= MAX_LEVEL; L++) {
  const [maxZ, maxB] = GROESSE[L] || SONST;
  const zeichen = [], neueB = new Map(), plan = new Map();
  const planVon = c => { if (!plan.has(c)) plan.set(c, planung(c)); return plan.get(c); };
  const da = c => gelernt.has(c) || zeichen.some(x => x.c === c);
  const neueTeile = gruppe => {
    const neu = new Map();
    for (const c of gruppe) for (const t of planVon(c).teile) if (t.art === 'component' && !bausteinBekannt.has(t.key) && !neueB.has(t.key)) neu.set(t.key, t);
    return neu;
  };
  const nimm = gruppe => {
    gruppe = [...new Set(gruppe)].filter(c => !da(c) && uni2cns.has(c));
    const neu = neueTeile(gruppe);
    if (!gruppe.length || zeichen.length + gruppe.length > maxZ || neueB.size + neu.size > maxB) return false;
    for (const [k, t] of neu) neueB.set(k, t);
    zeichen.push(...gruppe.map(planVon));
    return true;
  };
  for (const c of [...(ANGEFANGEN[L] || ''), ...(GRAMMATIK[L] || '')]) nimm([c]);
  // Immer das Wort mit dem meisten Nutzen je neuem Zeichen und neuem Baustein
  for (;;) {
    let best = null;
    for (const x of quelle) {
      const fehlt = [...new Set(x.w)].filter(c => !da(c));
      if (!fehlt.length || fehlt.some(c => grammatik.has(c) || !uni2cns.has(c)) || zeichen.length + fehlt.length > maxZ) continue;
      const b = neueTeile(fehlt).size;
      if (neueB.size + b > maxB) continue;
      const wert = nutzen(x) / (fehlt.length + 0.3 * b);
      if (!best || wert > best.wert) best = { wert, fehlt };
    }
    if (!best || !nimm(best.fehlt)) break;
  }
  for (const [k, t] of neueB) bausteinBekannt.set(k, t);
  zeichen.forEach(x => { if (ANGEFANGEN[L] && !ANGEFANGEN[L].includes(x.c)) x.nachtrag = true; gelernt.add(x.c); });
  const vorrang = x => x.band && x.band <= 3 ? 2 : imGespraech.has(x.w) || REIHEN.some(([w]) => w === x.w) ? 1 : 0;
  const ws = [...wortliste.values()].filter(x => !benutzteWoerter.has(x.w) && [...x.w].every(c => gelernt.has(c)))
    .sort((a, b) => vorrang(b) - vorrang(a) || gesprochen(b.w) - gesprochen(a.w)).slice(0, MAX_WOERTER);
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
      beispiele: moeBeispiele(x.c, les.zhuyin), eigene_beispiele: eigeneFuer(x.c), ...(x.nachtrag ? { nachtrag: true } : {}),
    } });
    if (rows.at(-1).data.beispiele.length) { mitBeispiel++; zaehlTyp[rows.at(-1).item_type] = (zaehlTyp[rows.at(-1).item_type] || 0) + 1; }
  });
  lv.woerter.forEach((w, position) => {
    // Lesung mitgeben, sonst steht bei 都 „Hauptstadt“ statt „alle“
    const zy = zySchluessel(w.zy);
    const passend = [...(cedict.get(w.w) || [])].find(x => !x.eigenname && zySchluessel(zhuyinAus(x.py)) === zy);
    const bed = bedeutung(w.w, passend?.py || null);
    rows.push({ language: 'chinese-tw', item_type: 'word', level: lv.L, position, data: {
      zeichen: w.w, zhuyin: w.zy, pinyin: w.py, ...bed, tocfl: w.band,
      beispiele: moeBeispiele(w.w, w.zy), eigene_beispiele: eigeneFuer(w.w),
    } });
    if (rows.at(-1).data.beispiele.length) { mitBeispiel++; zaehlTyp[rows.at(-1).item_type] = (zaehlTyp[rows.at(-1).item_type] || 0) + 1; }
  });
}

// Mit Kilian festgelegte Bedeutungen gehen vor.
for (const r of rows) {
  const neu = NEU[`${r.item_type}:${r.data.zeichen}`] || (r.item_type !== 'component' && NEU[r.data.zeichen]);
  if (neu) { const [de, ...rest] = neu.split(' | '); Object.assign(r.data, { de, defs_de: [de, ...rest] }); }
  Object.assign(r.data, FESTGELEGT[`${r.item_type}:${r.data.zeichen}`]);
}
markiereHerkunft(rows);

// ── Ausgabe ──────────────────────────────────────────────────────────────────

let lesbar = 0;
const alle = new Set();
for (const lv of level) {
  lv.zeichen.forEach(x => alle.add(x.c));
  const jetzt = saetze.filter(s => s.match(/\p{Script=Han}/gu).every(c => alle.has(c))).length;
  console.log(`Level ${String(lv.L).padStart(2)}: ${lv.bausteine.length} Bausteine, ${lv.zeichen.length} Zeichen ${lv.zeichen.map(x => x.c).join('')}, ${lv.woerter.length} Wörter · lesbar ${jetzt}/${saetze.length} Sätze`);
  lesbar = jetzt;
}
console.log(`Zusammen: ${rows.length} Items · ${bilderNoetig.size} Bausteinbilder · Beispielsatz: ${zaehlTyp.word || 0} Wörter, ${zaehlTyp.character || 0} Zeichen`);
if (fehlerListe.length) { console.error(fehlerListe.join("\n")); if (!args.includes("--liste")) process.exit(1); }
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
if (args.includes('--liste')) for (const r of rows) console.log([`L${r.level}`, r.item_type, r.data.zeichen || r.data.key, r.data.zhuyin || '', r.item_type === 'component' ? `${r.data.name} [${r.data.quelle}]` : r.data.de, r.data.meaning || '', r.data.tocfl ?? '-', gesprochen(r.data.zeichen)].join(' | '));
if (!args.includes('--abgleich')) process.exit(0);

const KEY = process.env.SUPABASE_SECRET_KEY;
if (!KEY) { console.error('SUPABASE_SECRET_KEY fehlt (mit --env-file=.env starten)'); process.exit(1); }
const headers = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
const typen = 'component,character,word';
// Die Datenbank gibt höchstens 1000 Zeilen auf einmal heraus.
const hole = async (pfad, ordnung) => {
  const alle = [];
  for (let von = 0; ; von += 1000) {
    const r = await fetch(`${SUPA}/rest/v1/${pfad}&order=${ordnung}&offset=${von}&limit=1000`, { headers });
    if (!r.ok) throw new Error(`Lesen: ${r.status} ${await r.text()}`);
    const teil = await r.json();
    alle.push(...teil);
    if (teil.length < 1000) return alle;
  }
};
const alt = await hole(`vocab_items?language=eq.chinese-tw&item_type=in.(${typen})&select=*`, 'id');
const live = new Map(alt.map(r => [name(r), r]));
const begonnen = new Set((await hole('lernstand?lang=eq.chinese-tw&select=item_key', 'user_id,item_key')).map(x => x.item_key));

// Karten, die es schon gibt, behalten ihre Bedeutung: Die ändert nur Kilian, einzeln,
// über FESTGELEGT. Begonnene Karten behalten auch Lesung und Namen.
const BEDEUTUNG = ['de', 'defs_de', 'meaning', 'defs'], FEST = ['zhuyin', 'pinyin', 'name', 'quelle'];
const neueKarten = [], anders = [], stopp = [];
const soll = new Set(rows.map(name));
for (const r of rows) {
  const da = live.get(name(r));
  if (!da) { neueKarten.push(r); continue; }
  if (begonnen.has(name(r))) {
    if (r.level > da.level) stopp.push(`${name(r)}: begonnen, käme aber von Level ${da.level} nach ${r.level}`);
    for (const k of FEST) if (k in da.data && !(k in (FESTGELEGT[name(r)] || {}))) r.data[k] = da.data[k];
  }
  for (const k of BEDEUTUNG) if (k in da.data && !(k in (FESTGELEGT[name(r)] || {}))) r.data[k] = da.data[k];
  if (r.item_type !== 'component') r.data.herkunft_de = herkunftDeutsch(r);
  const felder = [...new Set([...Object.keys(r.data), ...Object.keys(da.data)])].filter(k => !isDeepStrictEqual(r.data[k], da.data[k]));
  if (felder.length || r.level !== da.level || r.position !== da.position) anders.push({ r, da, felder });
}
const weg = alt.filter(r => !soll.has(name(r)));
for (const r of weg) if (begonnen.has(name(r))) stopp.push(`${name(r)}: begonnen, käme aber nicht mehr vor`);

if (args.includes('--genau')) for (const { r, da, felder } of anders) console.log(`${name(r)}  L${da.level} → L${r.level}\n${felder.map(k => `    ${k}: ${JSON.stringify(da.data[k])} → ${JSON.stringify(r.data[k])}`).join('\n')}`);
const zaehle = l => JSON.stringify(l.reduce((m, r) => { const k = `L${r.level} ${r.item_type}`; m[k] = (m[k] || 0) + 1; return m; }, {}));
console.log(`Neu: ${neueKarten.length} ${zaehle(neueKarten)}`);
console.log(`Geändert: ${anders.length}, davon anderes Level: ${anders.filter(x => x.r.level !== x.da.level).length}, begonnen: ${anders.filter(x => begonnen.has(name(x.r))).map(x => `${name(x.r)}(${x.felder.join(',') || 'nur Platz'})`).join(' ')}`);
console.log(`Entfällt (nie begonnen): ${weg.map(name).join(' ')}`);
if (stopp.length) { console.error('Abbruch, Lernstand wäre betroffen:\n' + stopp.join('\n')); process.exit(1); }
if (!args.includes('--schreiben')) { console.log('Nur Vorschau.'); process.exit(0); }

// Bilder: transparent, 96 px, nach bilder/bausteine/
const ziel = path.join(WURZEL, 'bilder', 'bausteine');
fs.mkdirSync(ziel, { recursive: true });
for (const id of bilderNoetig) {
  const aus = path.join(ziel, `${id}.png`);
  if (!fs.existsSync(aus)) execFileSync('magick', [path.join(CP, 'cns', 'bilder', `${id}.png`), '-fuzz', '20%', '-transparent', 'white', '-resize', '96x96', '-strip', aus]);
}
const sicherung = path.join(CP, `sicherung-vocab-chinese-tw-${new Date().toISOString().slice(0, 16).replace(':', '')}.json`);
fs.writeFileSync(sicherung, JSON.stringify(alt));
console.log(`Gesichert: ${alt.length} Karten → ${path.relative(WURZEL, sicherung)}`);

const schicke = async (methode, pfad, body) => {
  const r = await fetch(`${SUPA}/rest/v1/vocab_items${pfad}`, { method: methode, headers: { ...headers, Prefer: 'return=minimal' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!r.ok) throw new Error(`${methode} ${pfad}: ${r.status} ${await r.text()}`);
};
// Jeder Platz (Typ, Level, position) darf in der Datenbank nur einmal belegt sein:
// geänderte Karten erst beiseite (Platz ab 10000), Übriges weg, Neues hinein, dann
// alle an ihren Platz. Bricht es ab, einfach noch einmal starten.
const reihe = async (liste, tu) => { for (let i = 0; i < liste.length; i += 10) await Promise.all(liste.slice(i, i + 10).map(tu)); };
let platz = 10000 + Math.max(0, ...alt.map(r => r.position - 9999));
await reihe(anders.filter(({ r, da }) => r.level !== da.level || r.position !== da.position), ({ da }) => schicke('PATCH', `?id=eq.${da.id}`, { position: platz++ }));
await reihe(weg, r => schicke('DELETE', `?id=eq.${r.id}`));
for (let i = 0; i < neueKarten.length; i += 300) await schicke('POST', '', neueKarten.slice(i, i + 300));
await reihe(anders, ({ r, da }) => schicke('PATCH', `?id=eq.${da.id}`, { level: r.level, position: r.position, data: r.data }));
console.log(`✓ ${neueKarten.length} neu, ${anders.length} geändert, ${weg.length} entfernt (Lernstand unberührt)`);
