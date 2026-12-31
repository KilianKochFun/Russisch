// Tests für die reine Lernlogik (ohne Browser, ohne Datenbank):
//   node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { neueStufe, termin, nachLektion, nachWiederholung, wartezeitStunden } from '../js/srs.js';
import { baueItems } from '../js/sprachen.js';
import { istFrei, lektionen, faellig, neuesLevel, levelFortschritt } from '../js/freischalten.js';
import { neueSitzung } from '../js/sitzung.js';
import { pruefe, erwartet, zeigePinyin } from '../js/pruefen.js';
import { silben, silbenAusPinyin, silbenAusZhuyin, zhuyinText, tippeZhuyin } from '../js/zhuyin.js';
import { infoHtml } from '../js/info.js';
import { quellenHtml } from '../js/quellen.js';

const H = 3600e3;

// Gespräche und Hörübungen stehen in der Datenbank; geprüft wird die Arbeitskopie.
function inhalt(name) {
  try { return JSON.parse(readFileSync(new URL(`../content-private/inhalte/${name}.json`, import.meta.url), 'utf8')); }
  catch { throw new Error('Arbeitskopie fehlt. Erst: node --env-file=.env scripts/inhalte.mjs holen'); }
}

// ── SRS ──────────────────────────────────────────────────────────────────────

test('Strafe wie im WaniKani-Hilfe-Center', () => {
  assert.equal(neueStufe(4, 1), 3);   // Beispiel aus der Doku
  assert.equal(neueStufe(6, 3), 2);   // Beispiel aus der Doku
  assert.equal(neueStufe(5, 1), 3);   // Guru 1, ein Fehler → Apprentice 3
  assert.equal(neueStufe(7, 1), 5);   // Master, ein Fehler → Guru 1
  assert.equal(neueStufe(2, 2), 1);
  assert.equal(neueStufe(1, 5), 1);   // nie unter 1
  assert.equal(neueStufe(8, 0), 9);   // ohne Fehler eine Stufe hoch
  assert.equal(neueStufe(9, 0), 9);
});

test('Abstände: Level 1–2 schneller, Termin auf volle Stunde abgerundet', () => {
  assert.equal(wartezeitStunden(1, 3), 4);
  assert.equal(wartezeitStunden(1, 1), 2);
  assert.equal(wartezeitStunden(4, 2), 23);
  assert.equal(wartezeitStunden(5, 1), 167);
  const jetzt = Date.UTC(2026, 11, 10, 15, 31);
  assert.equal(termin(2, 5, jetzt), Date.UTC(2026, 11, 10, 23, 0));   // 15:31 + 8 h → 23:00
  assert.equal(termin(9, 5, jetzt), null);
  assert.equal(termin(0, 5, jetzt), null);
});

test('bestanden bleibt, auch wenn das Item zurückfällt', () => {
  const jetzt = Date.UTC(2026, 0, 1);
  let z = nachLektion(3, jetzt);
  assert.equal(z.srs, 1);
  z = { ...z, srs: 4 };
  z = nachWiederholung(z, 3, 0, jetzt + H);
  assert.equal(z.srs, 5);
  assert.equal(z.passed_at, jetzt + H);
  z = nachWiederholung(z, 3, 1, jetzt + 2 * H);
  assert.equal(z.srs, 3);
  assert.equal(z.passed_at, jetzt + H);
  z = nachWiederholung({ ...z, srs: 8 }, 3, 0, jetzt + 3 * H);
  assert.equal(z.srs, 9);
  assert.equal(z.available_at, null);
  assert.ok(z.burned_at);
});

// ── Items und Freischalten ───────────────────────────────────────────────────

const zeilen = [
  { item_type: 'component', level: 1, position: 0, data: { zeichen: '亻', name: 'Mensch' } },
  { item_type: 'component', level: 1, position: 1, data: { zeichen: '一', name: 'eins', istZeichen: true } },
  { item_type: 'component', level: 1, position: 2, data: { zeichen: '木', name: 'Baum' } },
  { item_type: 'character', level: 1, position: 0, data: { zeichen: '一', zhuyin: 'ㄧ', pinyin: 'yi1', de: 'eins' } },
  { item_type: 'character', level: 1, position: 1, data: { zeichen: '休', zhuyin: 'ㄒㄧㄡ', pinyin: 'xiu1', de: 'ruhen',
      zerlegung: [{ z: '亻' }, { z: '木' }], weitere_lesungen: [] } },
  { item_type: 'word', level: 1, position: 0, data: { zeichen: '休一', zhuyin: 'ㄒㄧㄡ ㄧ', pinyin: 'xiū yī', de: 'Test' } },
  { item_type: 'character', level: 2, position: 0, data: { zeichen: '木', zhuyin: 'ㄇㄨˋ', pinyin: 'mu4', de: 'Baum' } },
  { item_type: 'zhuyin', level: 7, position: 0, data: { zhuyin: 'ˇ', pinyin: '3. Ton (mǎ)' } },
];
const items = baueItems('chinese-tw', zeilen);
const nach = k => items.find(i => i.key === k);

test('Voraussetzungen: Bausteine → Zeichen → Wörter', () => {
  assert.deepEqual(nach('character:一').voraus, ['component:一']);
  assert.deepEqual(nach('character:休').voraus, ['component:亻', 'component:木']);
  assert.deepEqual(nach('word:休一').voraus, ['character:休', 'character:一']);
  assert.deepEqual(nach('character:木').voraus, ['component:木']);
});

test('Freischalten über erstes Guru, Level-Sperre; Zhuyin ist kein Lernstoff', () => {
  const stand = new Map();
  assert.equal(nach('zhuyin:ˇ'), undefined);
  assert.equal(istFrei(nach('component:亻'), stand, 1), true);
  assert.equal(istFrei(nach('character:休'), stand, 1), false);
  stand.set('component:亻', { srs: 5, started_at: 1, passed_at: 1 });
  stand.set('component:木', { srs: 3, started_at: 1, passed_at: 1 });   // war schon Guru, ist zurückgefallen
  assert.equal(istFrei(nach('character:休'), stand, 1), true);
  assert.equal(istFrei(nach('character:木'), stand, 1), false);          // Level 2
  const l = lektionen(items, stand, 1, ['component', 'character', 'word']).map(i => i.key);
  assert.deepEqual(l, ['component:一', 'character:休']);
});

test('Level steigt bei 90 % der Zeichen', () => {
  const stand = new Map([['character:一', { srs: 5, started_at: 1, passed_at: 1 }]]);
  assert.deepEqual(levelFortschritt(items, stand, 'character', 1), { gesamt: 2, bestanden: 1, noetig: 2 });
  assert.equal(neuesLevel(items, stand, 'character', 1), 1);
  stand.set('character:休', { srs: 6, started_at: 1, passed_at: 1 });
  assert.equal(neuesLevel(items, stand, 'character', 1), 2);
  // Einmal Guru reicht: Zurückgefallene zählen weiter, das Level sinkt nie.
  stand.set('character:一', { srs: 2, started_at: 1, passed_at: 1 });
  stand.set('character:休', { srs: 1, started_at: 1, passed_at: 1 });
  assert.equal(levelFortschritt(items, stand, 'character', 1).bestanden, 2);
  assert.equal(neuesLevel(items, stand, 'character', 1), 2);
  assert.equal(neuesLevel(items, new Map(), 'character', 2), 2);
});

test('Aufstieg: 90 % aller Zeichen des Levels, auch der später ergänzten', () => {
  const z = (key, level) => ({ key, typ: 'character', level, position: 0, voraus: [], d: {} });
  const items = [z('a', 1), z('b', 1), z('c', 2)];
  const stand = new Map([['a', { passed_at: 1 }]]);
  assert.deepEqual(levelFortschritt(items, stand, 'character', 1), { gesamt: 2, bestanden: 1, noetig: 2 });
  assert.equal(neuesLevel(items, stand, 'character', 1), 1);
});

test('Fällig: nur gelernte, nicht gebrannte, Termin erreicht', () => {
  const stand = new Map([
    ['component:亻', { srs: 2, started_at: 1, available_at: 100 }],
    ['component:一', { srs: 2, started_at: 1, available_at: 300 }],
    ['component:木', { srs: 9, started_at: 1, available_at: null }],
  ]);
  assert.deepEqual(faellig(items, stand, 200).map(i => i.key), ['component:亻']);
});

// ── Sitzung ──────────────────────────────────────────────────────────────────

test('Sitzung: Item ist erst fertig, wenn Bedeutung UND Lesung richtig waren; Fehler zählen zusammen', () => {
  const s = neueSitzung([nach('character:休')], { zufall: () => 0 });
  const gesehen = [];
  let q = s.naechste(); gesehen.push(q.frage);
  assert.deepEqual(s.antwort(false), {});            // 1. Fehler
  q = s.naechste(); gesehen.push(q.frage);            // nicht dieselbe Frage direkt wieder
  assert.notEqual(gesehen[0], gesehen[1]);
  assert.deepEqual(s.antwort(false), {});            // 2. Fehler
  q = s.naechste(); assert.deepEqual(s.antwort(true), {});
  q = s.naechste();
  const r = s.antwort(true);
  assert.equal(r.fertig.item.key, 'character:休');
  assert.equal(r.fertig.fehler, 2);
  assert.equal(s.naechste(), null);
});

test('Sitzung: „Zurück“ holt die letzte Antwort zurück, richtig oder falsch', () => {
  // falsch → zurück → richtig: kein Fehler
  const s = neueSitzung([nach('component:亻')]);
  s.naechste(); s.antwort(false);
  assert.ok(s.kannZurueck);
  assert.deepEqual({ ...s.zuruecknehmen(), item: undefined }, { item: undefined, frage: 'bedeutung', richtig: false, fertig: false });
  assert.equal(s.zuruecknehmen(), null);                // nur ein Schritt
  assert.equal(s.antwort(true).fertig.fehler, 0);       // ohne naechste(): dieselbe Frage
  // richtig (Item fertig) → zurück → falsch: Item wieder offen, ein Fehler
  const t = neueSitzung([nach('component:亻')]);
  t.naechste();
  assert.ok(t.antwort(true).fertig);
  assert.equal(t.rest, 0);
  assert.equal(t.zuruecknehmen().fertig, true);
  assert.equal(t.rest, 1);
  t.antwort(false);
  assert.equal(t.naechste().item.key, 'component:亻');
  assert.equal(t.antwort(true).fertig.fehler, 1);
  // die nächste Karte ist schon gezogen: Zurück holt trotzdem die letzte
  const u = neueSitzung([nach('character:休')], { zufall: () => 0 });
  u.naechste(); u.antwort(true);                        // Bedeutung richtig
  assert.equal(u.naechste().frage, 'lesung');
  assert.equal(u.zuruecknehmen().frage, 'bedeutung');
  assert.deepEqual(u.antwort(true), {});                // Lesung noch offen
  assert.equal(u.naechste().frage, 'lesung');
  assert.ok(u.antwort(true).fertig);
});

test('Sitzung: Abschluss nimmt keine neuen Items mehr', () => {
  const s = neueSitzung([nach('component:亻'), nach('component:一'), nach('component:木')], { poolGroesse: 1 });
  s.naechste();
  s.abschliessen();
  s.antwort(true);
  assert.equal(s.naechste(), null);
});

// ── Pinyin / Zhuyin ──────────────────────────────────────────────────────────

test('Silben aus Pinyin und Zhuyin', () => {
  assert.deepEqual(silbenAusPinyin('ni3'), [{ laut: 'ㄋㄧ', ton: 3 }]);
  assert.deepEqual(silbenAusPinyin('nǐ'), [{ laut: 'ㄋㄧ', ton: 3 }]);
  assert.deepEqual(silbenAusPinyin('wǒmen'), [{ laut: 'ㄨㄛ', ton: 3 }, { laut: 'ㄇㄣ', ton: 5 }]);
  assert.deepEqual(silbenAusPinyin('wo3men'), [{ laut: 'ㄨㄛ', ton: 3 }, { laut: 'ㄇㄣ', ton: null }]);
  assert.deepEqual(silbenAusPinyin('xue2'), [{ laut: 'ㄒㄩㄝ', ton: 2 }]);
  assert.deepEqual(silbenAusPinyin('shi4'), [{ laut: 'ㄕ', ton: 4 }]);
  assert.equal(silbenAusPinyin('hallo'), null);
  assert.deepEqual(silbenAusZhuyin('ㄨㄛˇ ˙ㄇㄣ'), [{ laut: 'ㄨㄛ', ton: 3 }, { laut: 'ㄇㄣ', ton: 5 }]);
  assert.deepEqual(silbenAusZhuyin('ㄋㄧˇㄏㄠˇ'), [{ laut: 'ㄋㄧ', ton: 3 }, { laut: 'ㄏㄠ', ton: 3 }]);
  assert.deepEqual(silbenAusZhuyin('ㄧ'), [{ laut: 'ㄧ', ton: 1 }]);
  assert.equal(zhuyinText(silbenAusPinyin('ni3 hao3')), 'ㄋㄧˇ ㄏㄠˇ');
  assert.equal(zeigePinyin('ni3 hao3'), 'nǐ hǎo');
  assert.equal(zeigePinyin('lu:4'), 'lǜ');
  assert.equal(zeigePinyin('gui4'), 'guì');
  assert.equal(zeigePinyin('men5'), 'men');
});

test('Tippen: Pinyin wird mit der Tonzahl zu Zhuyin, gemischte Eingabe wird verstanden', () => {
  assert.equal(tippeZhuyin('ni'), 'ni');                        // noch kein Ton: bleibt
  assert.equal(tippeZhuyin('ni3'), 'ㄋㄧˇ ');
  assert.equal(tippeZhuyin('ㄋㄧˇ hao3'), 'ㄋㄧˇ ㄏㄠˇ ');
  assert.equal(tippeZhuyin('ma1'), 'ㄇㄚ ');
  assert.equal(tippeZhuyin('men5'), '˙ㄇㄣ ');
  assert.equal(tippeZhuyin('lu:4'), 'ㄌㄩˋ ');
  assert.equal(tippeZhuyin('nihao3'), 'nihao3');                // „ni“ ohne Ton: nicht umwandeln
  assert.equal(tippeZhuyin('xx3'), 'xx3');
  assert.deepEqual(silben('ㄋㄧˇ hao3'), [{ laut: 'ㄋㄧ', ton: 3 }, { laut: 'ㄏㄠ', ton: 3 }]);
  assert.deepEqual(silben('ㄇㄚ ㄇㄚ'), [{ laut: 'ㄇㄚ', ton: 1 }, { laut: 'ㄇㄚ', ton: 1 }]);
  assert.equal(silben('ㄋㄧˇ xyz'), null);
});

// ── Antworten prüfen ─────────────────────────────────────────────────────────

const ni = { typ: 'character', d: { zeichen: '你', zhuyin: 'ㄋㄧˇ', pinyin: 'ni3', de: 'du, dir, dich (Pron)', meaning: 'you', weitere_lesungen: [] } };
const wo = { typ: 'word', d: { zeichen: '我們', zhuyin: 'ㄨㄛˇ ˙ㄇㄣ', pinyin: 'wǒ men', de: 'wir (Pron)', meaning: 'we' } };
const le = { typ: 'character', d: { zeichen: '了', zhuyin: '˙ㄌㄜ', pinyin: 'le5', de: 'Partikel', weitere_lesungen: [{ pinyin: 'liao3', zhuyin: 'ㄌㄧㄠˇ' }] } };

test('Lesung: Pinyin, Tonzeichen, Zhuyin; fehlender Ton warnt, falscher Ton ist falsch', () => {
  assert.equal(pruefe(ni, 'lesung', 'ni3').ergebnis, 'richtig');
  assert.equal(pruefe(ni, 'lesung', 'nǐ').ergebnis, 'richtig');
  assert.equal(pruefe(ni, 'lesung', 'ㄋㄧˇ').ergebnis, 'richtig');
  assert.equal(pruefe(ni, 'lesung', 'ni').ergebnis, 'warnung');
  assert.equal(pruefe(ni, 'lesung', 'ni2').ergebnis, 'falsch');
  assert.equal(pruefe(ni, 'lesung', 'du').ergebnis, 'warnung');        // Bedeutung statt Lesung
  assert.equal(pruefe(wo, 'lesung', 'wo3men').ergebnis, 'richtig');    // Neutralton darf fehlen
  assert.equal(pruefe(wo, 'lesung', 'wo3 men5').ergebnis, 'richtig');
  assert.equal(pruefe(wo, 'lesung', 'wǒmen').ergebnis, 'richtig');
  assert.equal(pruefe(le, 'lesung', 'liao3').ergebnis, 'warnung');     // andere Lesung
  assert.equal(pruefe(ni, 'lesung', '').ergebnis, 'leer');
  assert.equal(pruefe(wo, 'lesung', tippeZhuyin('wo3men5')).ergebnis, 'richtig');
  assert.equal(pruefe(wo, 'lesung', tippeZhuyin('wo3') + 'men').ergebnis, 'richtig');
});

test('Gängige Lesungen zählen alle, seltene geben nur einen Hinweis', () => {
  const bian = { typ: 'character', d: { zeichen: '便', zhuyin: 'ㄅㄧㄢˋ', de: 'bequem', auch_lesungen: ['ㄆㄧㄢˊ'], weitere_lesungen: [] } };
  const zi = { typ: 'character', d: { zeichen: '子', zhuyin: 'ㄗˇ', de: 'Sohn', auch_lesungen: ['˙ㄗ'], weitere_lesungen: [] } };
  const can = { typ: 'character', d: { zeichen: '參', zhuyin: 'ㄘㄢ', de: 'teilnehmen', weitere_lesungen: [{ pinyin: 'san1', zhuyin: 'ㄙㄢ' }] } };
  assert.equal(pruefe(bian, 'lesung', 'bian4').ergebnis, 'richtig');
  assert.equal(pruefe(bian, 'lesung', 'ㄆㄧㄢˊ').ergebnis, 'richtig');
  assert.equal(pruefe(bian, 'lesung', 'pian').ergebnis, 'warnung');      // Ton fehlt
  assert.equal(pruefe(bian, 'lesung', 'pian4').ergebnis, 'falsch');
  assert.equal(pruefe(zi, 'lesung', 'zi5').ergebnis, 'richtig');
  assert.equal(pruefe(zi, 'lesung', 'zi').ergebnis, 'warnung');          // nicht heimlich als Neutralton
  assert.equal(pruefe(can, 'lesung', 'can1').ergebnis, 'richtig');
  assert.equal(pruefe(can, 'lesung', 'san1').ergebnis, 'warnung');
  assert.equal(erwartet(bian, 'lesung'), 'ㄅㄧㄢˋ, ㄆㄧㄢˊ');
});

test('Angezeigt wird nur Zhuyin, nie Pinyin', () => {
  assert.equal(erwartet(ni, 'lesung'), 'ㄋㄧˇ');
  const html = infoHtml({ ...le, key: 'character:了', voraus: [] }, []);
  assert.ok(html.includes('ㄌㄧㄠˇ') && html.includes('˙ㄌㄜ'));
  assert.ok(!/liao|lǐao|liǎo|le5/.test(html), html);
});

test('Bedeutung: Teile, Klammern, Artikel, Tippfehler', () => {
  assert.equal(pruefe(ni, 'bedeutung', 'du').ergebnis, 'richtig');
  assert.equal(pruefe(ni, 'bedeutung', 'dich').ergebnis, 'richtig');
  assert.equal(pruefe(ni, 'bedeutung', 'you').ergebnis, 'richtig');
  assert.equal(pruefe(ni, 'bedeutung', 'ich').ergebnis, 'falsch');
  assert.equal(pruefe(ni, 'bedeutung', 'ㄋㄧˇ').ergebnis, 'warnung');
  const baum = { typ: 'component', d: { zeichen: '木', name: 'Baum' } };
  assert.equal(pruefe(baum, 'bedeutung', 'der Baum').ergebnis, 'richtig');
  assert.equal(pruefe(baum, 'bedeutung', 'Baun').ergebnis, 'richtig');  // 4 Buchstaben: 1 Fehler erlaubt
  assert.equal(pruefe(baum, 'bedeutung', 'Bam').ergebnis, 'falsch');    // unter 4 Buchstaben: exakt
  const mensch = { typ: 'component', d: { zeichen: '亻', name: 'Mensch (links)' } };
  assert.equal(pruefe(mensch, 'bedeutung', 'Mensh').ergebnis, 'richtig');
  assert.equal(pruefe(mensch, 'bedeutung', 'Hand').ergebnis, 'falsch');
});

// ── Service Worker ───────────────────────────────────────────────────────────

test('sw.js führt jedes Modul aus js/ (sonst fehlt es offline)', async () => {
  const { readdirSync } = await import('node:fs');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const fehlt = readdirSync(new URL('../js/', import.meta.url)).filter(f => f.endsWith('.js') && !sw.includes(`'js/${f}'`));
  assert.deepEqual(fehlt, []);
});

// ── Gespräche als Lernpfad ───────────────────────────────────────────────────

test('Gesprächskarten (Muster, Wörter): eigener Schlüssel, nicht in den normalen Lektionen, nur Bedeutung', () => {
  const s = baueItems('chinese-tw', [
    { item_type: 'muster', level: 2, position: 0, data: { zh: '有＿嗎？', de: 'Gibt es ＿?', bereich: 2 } },
    { item_type: 'gwort', level: 2, position: 0, data: { zh: '現金', de: 'Bargeld', bereich: 2 } },
  ]);
  assert.deepEqual(s.map(i => i.key), ['muster:有＿嗎？', 'gwort:現金']);
  for (const i of s) {
    assert.deepEqual(i.fragen, ['bedeutung']);
    assert.ok(i.selbstBewerten && i.eigeneLektionen && i.ohneLevel);
  }
  assert.deepEqual(lektionen(s, new Map(), 1, ['muster', 'gwort']), []);
});

test('Lernpfad: erst Muster + Wörter, ab 90 % Hören + Sprechen; Level geschafft, wenn alles sitzt', async () => {
  const { lernpfad, gespraechGeschafft, erreichtesLevel, ERFOLGE_NOETIG } = await import('../js/dialoge.js');
  const bereiche = [{ nr: 1, titel: 'A' }, { nr: 2, titel: 'B' }];
  const zeilen = [];
  for (const nr of [1, 2]) {
    for (let k = 0; k < 10; k++) zeilen.push({ item_type: 'muster', level: nr, position: k, data: { zh: `M${nr}-${k}`, de: 'x', bereich: nr } });
    for (let k = 0; k < 4; k++) zeilen.push({ item_type: 'gwort', level: nr, position: k, data: { zh: `W${nr}-${k}`, de: 'x', bereich: nr } });
  }
  const its = baueItems('chinese-tw', zeilen);
  const stand = new Map();
  const guru = (praefix, n) => { for (let k = 0; k < n; k++) stand.set(`${praefix}-${k}`, { srs: 2, started_at: 1, passed_at: 1 }); };   // zurückgefallen, war aber Guru
  const hoer = n => [{ bereich: 1, gesamt: 18, verstanden: n }, { bereich: 2, gesamt: 20, verstanden: 0 }];
  let p = lernpfad(bereiche, its, stand, {}, hoer(0));
  assert.deepEqual(p.map(x => [x.frei, x.aktuell]), [[true, true], [false, false]]);
  assert.equal(p[0].karten.neu.length, 14);                                      // Muster und Wörter zusammen
  assert.deepEqual(p[0].fehlt, { karten: 13, hoeren: 17, sprechen: ERFOLGE_NOETIG });   // ⌈90 %⌉ von 14 und 18
  // Hören und Sprechen gehen zusammen auf, genau bei 13 von 14 Karten
  const offen = (...a) => lernpfad(...a).map(x => x.dialogeFrei);
  assert.deepEqual(offen(bereiche, its, stand, {}, hoer(0)), [false, false]);
  guru('muster:M1', 8); guru('gwort:W1', 4);
  assert.deepEqual(offen(bereiche, its, stand, { 1: ERFOLGE_NOETIG }, hoer(18)), [false, false]);   // 12 reichen nicht, egal was sonst da ist
  guru('muster:M1', 9);
  assert.deepEqual(offen(bereiche, its, stand, {}, hoer(0)), [true, false]);
  assert.deepEqual(offen([], its, stand, {}, []), []);
  assert.deepEqual(offen(bereiche, [], new Map(), {}, []), [false, false]);         // nichts geladen: zu
  // Je zwei von dreien reichen nicht
  const alle = { 1: ERFOLGE_NOETIG };
  assert.ok(!lernpfad(bereiche, its, stand, alle, hoer(16))[0].geschafft);
  assert.ok(!lernpfad(bereiche, its, stand, { 1: ERFOLGE_NOETIG - 1 }, hoer(17))[0].geschafft);
  assert.ok(!lernpfad(bereiche, its, new Map(), alle, hoer(17))[0].geschafft);
  p = lernpfad(bereiche, its, stand, alle, hoer(17));
  assert.ok(p[0].geschafft && p[0].frei && p[1].frei && p[1].aktuell);
  assert.equal(erreichtesLevel(p), 2);
  assert.deepEqual(p.map(x => x.dialogeFrei), [true, false]);                      // Level 2 fängt wieder mit den Karten an
  // Ein erreichtes Level sinkt nie, auch wenn Inhalte dazukommen
  p = lernpfad(bereiche, its, stand, alle, [{ bereich: 1, gesamt: 40, verstanden: 17 }, hoer(0)[1]], 2);
  assert.ok(p[0].geschafft && p[1].aktuell);
  assert.equal(erreichtesLevel(lernpfad(bereiche, its, stand, {}, hoer(0), 3)), 3);
  // Nicht geladene Hörgespräche gelten nicht als geschafft
  assert.ok(!lernpfad(bereiche, its, stand, alle, [])[0].geschafft);
  assert.ok(gespraechGeschafft(4, 5) && !gespraechGeschafft(3, 5) && !gespraechGeschafft(0, 0));
});

test('Neue Gesprächskarten: Wörter kommen vor dem Muster, in dem sie vorkommen, Muster und Wörter gemischt', async () => {
  const { kartenReihe } = await import('../js/dialoge.js');
  const { bereiche } = inhalt('dialoge');
  for (const b of bereiche) {
    const its = baueItems('chinese-tw', [
      ...b.schema.muster.map((m, k) => ({ item_type: 'muster', level: b.nr, position: k, data: { ...m, bereich: b.nr } })),
      ...b.schema.woerter.map((w, k) => ({ item_type: 'gwort', level: b.nr, position: k, data: { ...w, bereich: b.nr } })),
    ]);
    const r = kartenReihe(its.filter(i => i.typ === 'muster'), its.filter(i => i.typ === 'gwort'));
    assert.equal(r.length, its.length);
    assert.equal(new Set(r).size, its.length);
    assert.deepEqual(r.filter(i => i.typ === 'muster').map(i => i.position), b.schema.muster.map((_, k) => k), 'Muster in ihrer Reihenfolge');
    for (const [n, m] of r.entries()) if (m.typ === 'muster') {
      for (const w of r.slice(n + 1)) if (w.typ === 'gwort') assert.ok(![m.d.zh, ...m.d.beispiele].join(' ').includes(w.d.zh), `${w.d.zh} erst nach ${m.d.zh}`);
    }
    assert.equal(r[0].typ, 'gwort');
    assert.ok(r.slice(0, 5).some(i => i.typ === 'muster'), `${b.titel}: im ersten Paket ist ein Muster`);
  }
});

test('Dialog-Daten: Muster und Wörter kommen über alle Level nur einmal vor', async () => {
  const daten = inhalt('dialoge');
  const keys = daten.bereiche.flatMap(b => [...b.schema.muster.map(m => 'muster:' + m.zh), ...b.schema.woerter.map(w => 'gwort:' + w.zh)]);
  assert.deepEqual(keys.filter((k, n) => keys.indexOf(k) !== n), []);
  assert.deepEqual(daten.bereiche.map(b => b.nr), [1, 2, 3, 4]);
});

test('Gespräche: jedes Level ergibt stimmige Gespräche', async () => {
  const { erzeugeGespraech } = await import('../js/dialoge.js');
  const daten = inhalt('dialoge');
  const zufallAus = saat => () => ((saat = (saat * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (const b of daten.bereiche) {
    const rang = id => b.ablauf.findIndex(s => s.szene === id || s.auswahl?.includes(id));
    for (let saat = 1; saat <= 100; saat++) {
      const z = erzeugeGespraech(b, zufallAus(saat));
      assert.ok(z.filter(x => x.wer === 'du').length >= 2, `${b.titel}: zu wenig eigene Zeilen`);
      assert.ok(z.every(x => !x.ref && (x.wer === 'info' ? x.de : x.zh && x.py && x.de)));
      for (let k = 1; k < z.length; k++) assert.ok(rang(z[k - 1].szene) <= rang(z[k].szene), b.titel);
    }
  }
});

test('Wiederholungen zählen Items: Bedeutung und Lesung zusammen eine', () => {
  const s = neueSitzung([nach('character:休'), nach('component:亻')], { zufall: () => 0 });
  assert.equal(s.rest, 2);
  assert.deepEqual(s.naechste(), { item: nach('character:休'), frage: 'bedeutung' });
  s.antwort(true);
  assert.equal(s.rest, 2);                              // 休 halb fertig zählt noch als eine
  assert.equal(s.naechste().frage, 'lesung');
  s.antwort(true);
  assert.equal(s.rest, 1);
});

// ── Statistik für die Widgets ────────────────────────────────────────────────

test('Wochenvorschau: jetzt fällig, heute, morgen; gebrannt zählt nicht', async () => {
  const { wochenVorschau } = await import('../js/statistik.js');
  const jetzt = new Date(2026, 11, 10, 10, 0).getTime();
  const stand = new Map([
    ['character:休', { srs: 2, started_at: 1, available_at: jetzt - H }],          // 2 Fragen = 1 Wiederholung, jetzt fällig
    ['component:亻', { srs: 3, started_at: 1, available_at: jetzt + 2 * H }],      // heute
    ['component:一', { srs: 5, started_at: 1, available_at: jetzt + 30 * H }],     // morgen 16 Uhr
    ['component:木', { srs: 9, started_at: 1, available_at: null }],
  ]);
  const v = wochenVorschau(items, stand, jetzt, 7);
  assert.equal(v.jetztFaellig, 1);
  assert.deepEqual(v.tage.slice(0, 3).map(t => [t.neu, t.summe]), [[1, 2], [1, 3], [0, 3]]);
});

test('Verteilung je Typ, Lektionen heute, Sperrgrund, Kachel-Balken', async () => {
  const { verteilungJeTyp, lektionenHeute, sperrGrund, stufenAnteil } = await import('../js/statistik.js');
  const jetzt = new Date(2026, 11, 10, 10, 0).getTime();
  const stand = new Map([
    ['component:亻', { srs: 5, started_at: jetzt - 2 * H, passed_at: 1 }],
    ['component:木', { srs: 2, started_at: jetzt - 20 * H }],                       // gestern
    ['character:一', { srs: 9, started_at: 1, passed_at: 1, burned_at: 1 }],
  ]);
  const v = verteilungJeTyp(items, stand, ['component', 'character', 'word']);
  assert.equal(v.guru.component, 1);
  assert.equal(v.apprentice.component, 1);
  assert.equal(v.burned.character, 1);
  assert.equal(v.apprentice.gesamt + v.guru.gesamt + v.burned.gesamt, 3);
  assert.equal(lektionenHeute(items, stand, jetzt), 1);
  assert.deepEqual(sperrGrund(nach('character:休'), stand, 1), { fehlt: ['component:木'] });
  assert.deepEqual(sperrGrund(nach('character:木'), stand, 1), { level: 2 });
  assert.equal(sperrGrund(nach('component:一'), stand, 1), null);
  assert.equal(stufenAnteil({ srs: 2, started_at: 1 }), 0.4);
  assert.equal(stufenAnteil({ srs: 7, started_at: 1 }), 1);
  assert.equal(stufenAnteil(undefined), 0);
});

test('Trefferquote, erledigt, Heatmap aus dem Antwort-Protokoll', async () => {
  const { tageMap, quote, erledigt, heatmap, tagSchluessel } = await import('../js/statistik.js');
  const jetzt = new Date(2026, 11, 10, 10, 0).getTime();   // Donnerstag
  const tag = n => tagSchluessel(new Date(2026, 11, 10 + n, 12).getTime());
  const tage = tageMap([
    { tag: tag(0), antworten: 10, richtig: 8, wiederholungen: 5 },
    { tag: tag(-6), antworten: 10, richtig: 10, wiederholungen: 6 },     // noch in den 7 Tagen
    { tag: tag(-7), antworten: 4, richtig: 2, wiederholungen: 1 },       // Vorwoche
    { tag: tag(-15), antworten: 5, richtig: 5, wiederholungen: 3 },      // November
  ]);
  const q = quote(tage, jetzt);
  assert.deepEqual(q.jetzt, { antworten: 20, richtig: 18, wiederholungen: 11 });
  assert.equal(q.anteil, 0.9);
  assert.equal(q.anteilVorher, 0.5);
  // „Erledigt“ zählt Wiederholungen (Items), nicht Antworten
  const r = erledigt(tage, jetzt);
  assert.deepEqual(r, { woche: 11, vorwoche: 1, monat: 12, vormonat: 3, gesamt: 15 });   // 3.12. zählt noch zum Dezember
  // Alte Datenbank ohne Spalte: richtig als Ersatz
  assert.equal(tageMap([{ tag: tag(0), antworten: 3, richtig: 2 }]).get(tag(0)).wiederholungen, 2);
  const h = heatmap(tage, new Map([[tag(0), 3]]), jetzt, 26);
  assert.equal(h.spalten.length, 26);
  assert.ok(h.spalten.every(s => s.length === 7));
  const heute = h.spalten.at(-1).find(z => z.schluessel === tag(0));
  assert.equal(heute.antworten, 10);
  assert.equal(heute.lektionen, 3);
  assert.equal(h.spalten.at(-1)[3].schluessel, tag(0));      // Do = 4. Zeile (Mo oben)
  assert.ok(h.spalten.at(-1)[4].zukunft);
  assert.equal(h.max, 13);
});

test('Kürzliche Fehler und Wackelkandidaten', async () => {
  const { itemMap, kuerzlicheFehler, wackelkandidaten } = await import('../js/statistik.js');
  const jetzt = Date.UTC(2026, 11, 10, 10);
  const stand = new Map([
    ['component:亻', { srs: 3, started_at: 1 }],
    ['component:木', { srs: 4, started_at: 1 }],
    ['component:一', { srs: 9, started_at: 1, burned_at: 1 }],
  ]);
  const stat = itemMap([
    { item_key: 'component:亻', richtig: 2, falsch: 3, zuletzt_falsch: new Date(jetzt - 2 * H).toISOString() },
    { item_key: 'component:木', richtig: 9, falsch: 1, zuletzt_falsch: new Date(jetzt - 30 * H).toISOString() },
    { item_key: 'component:一', richtig: 1, falsch: 5, zuletzt_falsch: new Date(jetzt - H).toISOString() },
  ]);
  assert.deepEqual(kuerzlicheFehler(items, stand, stat, jetzt).map(i => i.key), ['component:一', 'component:亻']);
  const w = wackelkandidaten(items, stand, stat);
  assert.deepEqual(w.map(x => x.item.key), ['component:亻']);    // 一 gebrannt, 木 90 %
  assert.equal(w[0].quote, 0.4);
});

test('Widget-Liste: unbekannte raus, neue eingeschaltet ans Ende', async () => {
  const { widgetListe, WIDGETS } = await import('../js/widgets.js');
  const l = widgetListe([{ id: 'heatmap', an: false }, { id: 'gibtsnicht', an: true }, { id: 'level', an: true }]);
  assert.deepEqual(l.slice(0, 2), [{ id: 'heatmap', an: false }, { id: 'level', an: true }]);
  assert.equal(l.length, WIDGETS.length);
  assert.ok(l.slice(2).every(w => w.an));
});

test('Raster ohne Löcher: Reste teilen sich die Reihe, breite Widgets nehmen die ganze', async () => {
  const { spannen, spaltenFuer } = await import('../js/widgets.js');
  // lernen(breit), level(breit), 4 schmale, heatmap(breit), 3 schmale, 2 schmale am Ende
  const breit = [true, true, false, false, false, false, true, false, false, false];
  assert.deepEqual(spannen(breit, 3), [6, 6, 2, 2, 2, 6, 6, 2, 2, 2]);
  assert.deepEqual(spannen([false, false, false, false, false], 3), [2, 2, 2, 3, 3]);
  assert.deepEqual(spannen([false, false, false], 2), [3, 3, 6]);
  assert.deepEqual(spannen([false, false], 1), [6, 6]);
  assert.equal(spaltenFuer(1100), 3);
  assert.equal(spaltenFuer(700), 2);
  assert.equal(spaltenFuer(358), 1);
});

test('Typnamen mit dem Wort der Sprache', async () => {
  const { typName } = await import('../js/sprachen.js');
  assert.equal(typName('chinese-tw', 'character'), '字 Zeichen');
  assert.equal(typName('chinese-tw', 'component', true), '部件 Bausteine');
});

test('Neue Mandarin-Daten: Bausteine mit Schlüssel und Bild, Zerlegung über Schlüssel', async () => {
  const { anzeigeHtml, zeichenKlasse } = await import('../js/sprachen.js');
  const neu = baueItems('chinese-tw', [
    { item_type: 'component', level: 1, position: 0, data: { key: 'cns62', zeichen: null, bild: 'bilder/bausteine/62.png', name: 'Gun' } },
    { item_type: 'component', level: 1, position: 1, data: { key: '亻', zeichen: '亻', name: 'Leader' } },
    { item_type: 'component', level: 1, position: 2, data: { key: '小', zeichen: '小', name: 'Small' } },
    { item_type: 'character', level: 1, position: 0, data: { zeichen: '你', zhuyin: 'ㄋㄧˇ', de: 'du',
      zerlegung: [{ key: 'component:亻', z: '亻' }, { key: 'component:cns62', z: null, bild: 'bilder/bausteine/62.png' }, { key: 'component:小', z: '小' }] } },
  ]);
  const ni = neu.find(i => i.key === 'character:你');
  assert.deepEqual(ni.voraus, ['component:亻', 'component:cns62', 'component:小']);
  const gun = neu.find(i => i.key === 'component:cns62');
  assert.ok(anzeigeHtml(gun).startsWith('<img class="bstn" src="bilder/bausteine/62.png"'));
  assert.equal(zeichenKlasse(gun), '');
  assert.equal(anzeigeHtml(ni), '你');
  assert.equal(pruefe(gun, 'bedeutung', 'gun').ergebnis, 'richtig');
});

test('Fortschritt eines Items: Quoten und Serien je Frage', async () => {
  const { fortschritt } = await import('../js/statistik.js');
  const f = fortschritt([
    { frage: 'bedeutung', richtig: true }, { frage: 'lesung', richtig: false },
    { frage: 'bedeutung', richtig: true }, { frage: 'lesung', richtig: true },
    { frage: 'bedeutung', richtig: false }, { frage: 'lesung', richtig: true },
  ]);
  assert.deepEqual([f.gesamt.richtig, f.gesamt.alle], [4, 6]);
  assert.deepEqual([f.bedeutung.serie, f.bedeutung.laengste], [0, 2]);
  assert.deepEqual([f.lesung.serie, f.lesung.laengste], [2, 2]);
  assert.equal(f.lesung.anteil, 2 / 3);
  assert.equal(fortschritt([]).gesamt.anteil, null);
});

test('Fehlermeldungen auf Deutsch', async () => {
  const { fehlerText } = await import('../js/html.js');
  assert.equal(fehlerText(new Error('Invalid login credentials')), 'E-Mail oder Passwort stimmt nicht.');
  assert.match(fehlerText(new TypeError('Failed to fetch')), /Server antwortet nicht/);
  assert.match(fehlerText(new Error('Inhalte nicht geladen: TypeError: NetworkError when attempting to fetch resource.')), /Server antwortet nicht/);
  assert.match(fehlerText(new Error('JWT expired')), /abgelaufen/);
  assert.match(fehlerText(new Error('xyz')), /schiefgegangen: xyz/);
});

// ── Gespräche als Chat (js/dialoge.js) ────────────────────────────────────────

test('Dialog-Daten: jede Szene stimmt (Silben, Pinyin, Verweise)', async () => {
  const { pruefeBereich } = await import('../js/dialoge.js');
  const daten = inhalt('dialoge');
  assert.ok(daten.bereiche.length >= 1);
  for (const b of daten.bereiche) assert.deepEqual(pruefeBereich(b), [], b.titel);
});

test('Gespräch: logische Reihenfolge, zufällige Varianten, Rückfragen passen zum Einkauf', async () => {
  const { erzeugeGespraech, szenenUebung, stufen } = await import('../js/dialoge.js');
  const daten = inhalt('dialoge');
  const laden = daten.bereiche.find(b => b.titel === 'Convenience Store');
  const zufallAus = saat => () => ((saat = (saat * 1103515245 + 12345) % 2147483648) / 2147483648);
  const reihenfolge = laden.ablauf.flatMap(s => s.szene ? [s.szene] : s.auswahl);
  const verschiedene = new Set();
  for (let saat = 1; saat <= 300; saat++) {
    const z = erzeugeGespraech(laden, zufallAus(saat));
    verschiedene.add(z.map(x => x.zh || x.de).join('|'));
    assert.equal(z[0].szene, 'rein');
    assert.equal(z.at(-1).szene, 'raus');
    assert.ok(z.every(x => !x.ref && (x.wer === 'info' ? x.de : x.zh && x.py && x.de)));
    // Szenen kommen in der Reihenfolge des Ablaufs (Rückfragen untereinander gemischt)
    const rang = id => { const r = laden.ablauf.findIndex(s => s.szene === id || s.auswahl?.includes(id)); return r; };
    const szenen = z.map(x => x.szene);
    for (let k = 1; k < szenen.length; k++) assert.ok(rang(szenen[k - 1]) <= rang(szenen[k]), szenen.join(' '));
    const kaffee = z.some(x => x.zh === '我要一杯拿鐵。');
    assert.equal(z.some(x => x.szene.startsWith('kaffee_')), kaffee);
    if (z.some(x => x.szene === 'aufwaermen')) assert.ok(z.some(x => x.de?.includes('Bento')));
    assert.ok(z.filter(x => x.szene === 'bezahlen').length >= 2);
    assert.ok(reihenfolge.includes(szenen[1]));
  }
  assert.ok(verschiedene.size > 100, `nur ${verschiedene.size} verschiedene Gespräche`);
  // Szene einzeln: alle Varianten, je mit Trenner
  const u = szenenUebung(laden, 'tuete', zufallAus(7));
  assert.equal(u.filter(x => x.trenner).length, laden.szenen.find(s => s.id === 'tuete').varianten.length);
  const b = szenenUebung(laden, 'bezahlen', zufallAus(3));
  assert.ok(b.every(x => !x.ref));
  // Aufdecken: andere Ton → Mandarin → Deutsch (oder Text zuerst), du Deutsch → Mandarin
  assert.deepEqual(stufen({ wer: 'andere' }, 'ton'), ['ton', 'zh', 'de']);
  assert.deepEqual(stufen({ wer: 'andere' }, 'text'), ['zh', 'de']);
  assert.deepEqual(stufen({ wer: 'du' }, 'ton'), ['zh', 'de']);
  assert.deepEqual(stufen({ wer: 'info' }, 'ton'), []);
});

test('Ton eines Satzmusters: nur was im Muster steht, Lücke als Pause, Einzelzeichen über Bopomofo', async () => {
  const { musterTon, musterTonSchluessel } = await import('../js/dialoge.js');
  assert.equal(musterTon('不好意思，＿'), '不好意思');
  assert.equal(musterTon('你會說＿嗎？'), '你會說，嗎？');
  assert.equal(musterTon('＿在哪裡？'), '在哪裡？');
  assert.equal(musterTon('我要＿。'), '我要。');
  assert.equal(musterTon('A還是B？'), '還是？');
  assert.equal(musterTon('我聽不懂。'), '我聽不懂。');
  assert.equal(musterTonSchluessel('＿呢？', '＿ ˙ㄋㄜ'), '˙ㄋㄜ');
  assert.equal(musterTonSchluessel('有＿嗎？', 'ㄧㄡˇ ＿ ˙ㄇㄚ'), '有，嗎？');
});

// ── Bereiche: Vokabeln und Gespräche getrennt ────────────────────────────────

test('Bereiche: jeder Mandarin-Typ gehört zu genau einem Bereich', async () => {
  const { SPRACHEN, typenVon } = await import('../js/sprachen.js');
  const { vokabeln, gespraeche } = SPRACHEN['chinese-tw'].bereiche;
  assert.deepEqual([...vokabeln.typen, ...gespraeche.typen].sort(), typenVon('chinese-tw').sort());
  assert.deepEqual(typenVon('chinese-tw', 'gespraeche'), ['muster', 'gwort']);
  assert.deepEqual(Object.keys(SPRACHEN), ['chinese-tw']);   // nur Mandarin
});

test('Statistik je Bereich: nur die Antworten der eigenen Typen, je Tag zusammengezählt', async () => {
  const { tageMap } = await import('../js/statistik.js');
  const zeilen = [
    { tag: '2026-12-24', typ: 'character', antworten: 10, richtig: 8, wiederholungen: 4 },
    { tag: '2026-12-24', typ: 'word', antworten: 2, richtig: 2, wiederholungen: 1 },
    { tag: '2026-12-24', typ: 'muster', antworten: 3, richtig: 1, wiederholungen: 1 },
  ];
  assert.deepEqual(tageMap(zeilen, ['component', 'character', 'word']).get('2026-12-24'), { antworten: 12, richtig: 10, wiederholungen: 5 });
  assert.deepEqual(tageMap(zeilen, ['muster', 'gwort']).get('2026-12-24'), { antworten: 3, richtig: 1, wiederholungen: 1 });
  assert.equal(tageMap(zeilen).get('2026-12-24').antworten, 15);
});

test('Gespräche: Lektionen nur aus freien Stufen, gesperrte Karten nennen den Grund', async () => {
  const { lernpfad, offeneLektionen, aktuellesLevel, gespraechSperre } = await import('../js/dialoge.js');
  const karte = (typ, nr, n) => ({ key: `${typ}:${nr}-${n}`, typ, position: n, d: { bereich: nr, zh: `${typ}${n}` } });
  const items = [1, 2].flatMap(nr => [karte('muster', nr, 1), karte('muster', nr, 2), karte('gwort', nr, 1)]);
  const bereiche = [{ nr: 1, titel: 'Eins' }, { nr: 2, titel: 'Zwei' }];
  const guru = { started_at: 1, passed_at: 1 };
  const keys = (stand, erfolge) => offeneLektionen(lernpfad(bereiche, items, stand, erfolge)).map(i => i.key);

  assert.deepEqual(keys(new Map(), {}), ['gwort:1-1', 'muster:1-1', 'muster:1-2']);
  assert.deepEqual(keys(new Map([['muster:1-1', guru]]), {}), ['gwort:1-1', 'muster:1-2']);

  const pfad = lernpfad(bereiche, items, new Map(), {});
  assert.equal(aktuellesLevel(pfad), 1);
  assert.equal(aktuellesLevel(lernpfad(bereiche, items, new Map(), {}, [], 3)), 2);   // alles geschafft: das letzte
  assert.equal(gespraechSperre(pfad, items[0]), null);
  assert.equal(gespraechSperre(pfad, items[2]), null);                                // Wörter warten nicht mehr auf Muster
  assert.match(gespraechSperre(pfad, items[3]), /Level 2 \(Zwei\)/);
});

test('Fortschritt von zwei Geräten: je Level die größere Zahl', async () => {
  const { vereineErfolge } = await import('../js/dialoge.js');
  assert.deepEqual(vereineErfolge({ 1: 3 }, { 1: 2, 2: 1 }), { 1: 3, 2: 1 });
  assert.deepEqual(vereineErfolge(undefined, { 1: 2 }), { 1: 2 });
  assert.deepEqual(vereineErfolge({ 1: 2 }, null), { 1: 2 });
});

test('Dialoge durchlesen: jede Szene und jede Variante ist da, nichts bleibt offen', async () => {
  const { leseSzenen } = await import('../js/dialoge.js');
  const { bereiche } = inhalt('dialoge');
  for (const b of bereiche) {
    const szenen = leseSzenen(b);
    assert.deepEqual(szenen.map(s => s.id).sort(), b.szenen.map(s => s.id).sort(), b.titel);
    for (const s of szenen) {
      const quelle = b.szenen.find(x => x.id === s.id);
      assert.deepEqual(s.varianten.map(v => v.length), quelle.varianten.map(v => v.zeilen.length), `${b.titel}/${s.id}`);
      for (const z of s.varianten.flat()) assert.ok(z.de && (z.wer === 'info' || (z.zh && z.py)), `${b.titel}/${s.id}`);
    }
  }
});

// ── Hören (js/hoerlogik.js) ──────────────────────────────────────────────────

const hoerDaten = () => ({
  roh: inhalt('hoeren').stuecke,
  bereiche: inhalt('dialoge').bereiche,
});

test('Hör-Daten: nur Sätze aus den Gesprächen, je drei verschiedene Antworten, jeder Bereich hat genug', async () => {
  const { pruefeStuecke, baueStuecke, AM_TAG } = await import('../js/hoerlogik.js');
  const { roh, bereiche } = hoerDaten();
  assert.deepEqual(pruefeStuecke(roh, bereiche), []);
  const s = baueStuecke(roh, bereiche);
  assert.equal(s.length, roh.length);
  for (const x of s) for (const z of x.zeilen) assert.ok(z.zh && z.py && z.de && (z.wer === 'du' || z.wer === 'andere'));
  for (const b of bereiche) assert.ok(s.filter(x => x.bereich === b.nr).length >= AM_TAG, b.titel);
  // Fehler werden gefunden
  const f = pruefeStuecke([{ ...roh[0], zeilen: ['a 我不在這裡。'] }, { ...roh[0], antworten: ['x', 'x', 'y'] }], bereiche);
  assert.equal(f.length, 3);
});

test('Hör-Runde: Falsches zuerst, dann Neues der Reihe nach, dann am längsten nicht Gehörtes', async () => {
  const { baueRunde, merkeAntwort, AM_TAG, NEU_MAX } = await import('../js/hoerlogik.js');
  const alle = Array.from({ length: 40 }, (_, i) => ({ id: 's' + i, bereich: i < 30 ? 1 : 2, antworten: ['r', 'f', 'g'] }));
  const ids = r => r.map(x => x.id).sort((a, b) => a.slice(1) - b.slice(1));
  // erster Tag: die ersten zehn
  const r1 = baueRunde(alle, null, '2027-01-01');
  assert.deepEqual(ids(r1), alle.slice(0, AM_TAG).map(s => s.id));
  let stand = null;
  for (const [n, s] of alle.slice(0, 10).entries()) stand = merkeAntwort(stand, s.id, n >= 2, '2027-01-01');
  assert.equal(stand.heute, 10);
  // nochmal am selben Tag: Neues, nicht das eben Gehörte
  assert.deepEqual(ids(baueRunde(alle, stand, '2027-01-01')), alle.slice(10, 20).map(s => s.id));
  // nächster Tag: 2 falsche, 6 neue, 2 alte
  const r2 = ids(baueRunde(alle, stand, '2027-01-02'));
  assert.equal(r2.length, AM_TAG);
  assert.ok(r2.includes('s0') && r2.includes('s1'));
  assert.equal(r2.filter(id => Number(id.slice(1)) >= 10).length, NEU_MAX);
  // wenn alles heute gehört wurde, kommt trotzdem eine Runde
  let voll = null;
  for (const s of alle) voll = merkeAntwort(voll, s.id, s.id !== 's7', '2027-01-03');
  const r3 = baueRunde(alle, voll, '2027-01-03');
  assert.equal(r3.length, AM_TAG);
  assert.ok(r3.some(s => s.id === 's7'), 'heute Falsches vor heute Richtigem');
  // neuer Tag zählt von vorn
  assert.equal(merkeAntwort(stand, 's3', true, '2027-01-02').heute, 1);
});

test('Hörstand von zwei Geräten: je Stück zählt die neuere Antwort, nichts geht verloren', async () => {
  const { merkeAntwort, vereineHoerStand, hoerUebersicht, mischeAntworten } = await import('../js/hoerlogik.js');
  let handy = merkeAntwort(null, 'a', false, '2027-01-01');
  let laptop = merkeAntwort(handy, 'a', true, '2027-01-02');
  handy = merkeAntwort(handy, 'b', true, '2027-01-02');
  const z = vereineHoerStand(handy, laptop);
  assert.deepEqual(z, vereineHoerStand(laptop, handy));
  assert.equal(z.stuecke.a.r, 1);
  assert.equal(z.stuecke.b.r, 1);
  // einmal verstanden bleibt verstanden, auch wenn es danach schiefgeht
  const danach = merkeAntwort(laptop, 'a', false, '2027-01-03');
  assert.equal(danach.stuecke.a.r, 0);
  assert.equal(hoerUebersicht([{ id: 'a', bereich: 1 }], danach)[0].verstanden, 1);
  assert.equal(z.heute, 2);
  assert.deepEqual(vereineHoerStand(null, handy), handy);
  assert.equal(vereineHoerStand(null, null), undefined);
  assert.deepEqual(hoerUebersicht([{ id: 'a', bereich: 1 }, { id: 'c', bereich: 1 }], z), [{ bereich: 1, gesamt: 2, verstanden: 1 }]);
  const m = mischeAntworten({ antworten: ['r', 'f', 'g'] });
  assert.deepEqual(m.filter(x => x.richtig).map(x => x.text), ['r']);
});

test('Quellen: Listen werden zu Links mit Sprung zum Wort, der Rest bleibt Text', () => {
  const d = { zeichen: '中', tocfl_nr: 'L4-0123' };
  const wort = quellenHtml('gebraucht für 國中: Wortliste der Bildungsakademie Taiwan 2022, Stufe 3 von 7 · in der TOCFL-Wortliste 2024: Stufe B2', d);
  assert.ok(wort.includes(`tbcl.html#${encodeURIComponent('國中')}"`));
  assert.ok(wort.includes('tocfl.html#L4-0123"'));
  assert.equal(wort.match(/<a /g).length, 2);
  assert.equal(quellenHtml('mit dir festgelegt', d), '<span class="leise">mit dir festgelegt</span>');
  assert.ok(!quellenHtml('<b>HanDeDict', d).includes('<b>'));
  assert.equal(quellenHtml(undefined, d), '');
});

test('Japanisch: Wörter stehen im Wiktionary-Eintrag und im JMdict, Anzeige mit Lesung, Links und Quelle', async () => {
  const { ladeJapanisch } = await import('../scripts/japanisch.mjs');
  const { japanischHtml, japanischQuelle } = await import('../js/quellen.js');
  const { karten, fuer } = ladeJapanisch();   // wirft, wenn ein Wort nicht belegt ist
  assert.ok(karten.size > 800);
  assert.notDeepEqual(fuer('word', '本'), fuer('character', '本'));
  const html = japanischHtml(fuer('word', '走').ja);
  assert.ok(html.includes('歩く（あるく）') && html.includes(encodeURIComponent('歩く あるく')) && html.includes('lang="ja"'));
  assert.ok(japanischHtml(fuer('word', '那').ja).includes(encodeURIComponent('彼の あの')));
  assert.equal(japanischHtml(undefined), '');
  assert.ok(japanischQuelle(fuer('word', '走')).includes(`ja.wiktionary.org/wiki/${encodeURIComponent('走')}#`));
  assert.ok(japanischQuelle(fuer('word', '便當')).includes('KI') && !fuer('word', '便當').ja_wikt);
});

test('Beispielsätze: jeder mit Deutsch, Quelle und Karte; amtliche mit Link zum Eintrag', async () => {
  const { pruefeSaetze, quelleHtml } = await import('../js/saetze.js');
  const { saetze } = inhalt('saetze');
  assert.deepEqual(pruefeSaetze(saetze), []);
  assert.ok(saetze.length > 1000);
  for (const s of saetze) {
    const html = quelleHtml(s);
    if (s.q === 'ki') { assert.equal(html, 'Quelle: KI'); continue; }
    assert.match(html, s.q === 'mini' ? /^Quelle: .*<a href="https:\/\/.* · Übersetzung: KI$/ : /^Quelle: .*<a href="https:\/\/.* · Zhuyin und Übersetzung: KI$/, s.zh);
    if (s.eintrag) assert.ok(html.includes(encodeURIComponent(s.eintrag)) && /版本編號：20\d\d_\d{8}/.test(html) && html.includes('Nutzungsbedingungen'), s.zh);
    else assert.ok(html.includes(`#L${s.nr + 1}"`), s.zh);
  }
  const kaputt = { zh: '你好！', de: '', q: 'web', fuer: ['再見'] };
  assert.equal(pruefeSaetze([kaputt, kaputt]).length, 9);   // je 4 Fehler, dazu „doppelt“
});

test('Beispielsätze hängen an ihren Karten: zwei aus dem Gespräch zuerst, keiner doppelt', async () => {
  const { verteileSaetze, beispielListe, kurzeListe } = await import('../js/saetze.js');
  const items = [
    { typ: 'character', d: { zeichen: '好' } }, { typ: 'word', d: { zeichen: '好' } }, { typ: 'word', d: { zeichen: '你好' } }, { typ: 'component', d: { zeichen: '好' } },
    { typ: 'muster', d: { titel: 'Grundlagen', beispiele: ['好吃。', '好。', '很好。', '你好！'].map(zh => ({ zh, zhuyin: 'x', de: 'd' })) } },
  ];
  const saetze = [{ zh: '你好！', q: 'ki', de: 'Hallo!', fuer: ['你好', '好'] }, { zh: '他很好。', q: 'moe', eintrag: '好', de: 'Ihm geht es gut.', fuer: ['好'] }];
  verteileSaetze(items, saetze);
  assert.equal(items[3].d.saetze, undefined);
  for (const i of [items[0], items[1]]) assert.deepEqual(beispielListe(i, items).map(s => s.zh), ['好吃。', '好。', '他很好。', '很好。', '你好！']);
  assert.deepEqual(beispielListe(items[2], items).map(s => s.zh), ['你好！']);
  assert.deepEqual(kurzeListe(beispielListe(items[0], items)).map(s => s.zh), ['好吃。', '他很好。']);
  assert.deepEqual(beispielListe(items[3], items), []);
  // Zweimal verteilen verdoppelt nichts
  verteileSaetze(items, saetze);
  assert.equal(items[0].d.saetze.length, 2);
});
