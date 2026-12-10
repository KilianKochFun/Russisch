// Tests für die reine Lernlogik (ohne Browser, ohne Datenbank):
//   node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

import { neueStufe, termin, nachLektion, nachWiederholung, wartezeitStunden } from '../js/srs.js';
import { baueItems } from '../js/sprachen.js';
import { istFrei, lektionen, faellig, neuesLevel, levelFortschritt } from '../js/freischalten.js';
import { neueSitzung } from '../js/sitzung.js';
import { pruefe, erwartet, zeigePinyin, lesungsKandidaten } from '../js/pruefen.js';
import { silben, silbenAusPinyin, silbenAusZhuyin, zhuyinText, tippeZhuyin } from '../js/zhuyin.js';
import { infoHtml } from '../js/info.js';

const H = 3600e3;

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

test('Sitzung: „doch richtig“ nimmt den Fehler zurück', () => {
  const s = neueSitzung([nach('component:亻')]);
  s.naechste();
  s.antwort(false);
  const r = s.dochRichtig();
  assert.equal(r.fertig.fehler, 0);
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

test('Kurzlesungen: kurdische Buchstaben', () => {
  const c = { typ: 'alfabe', d: { form: 'c', de: 'dsch' } };
  assert.equal(pruefe(c, 'lesung', 'dsch').ergebnis, 'richtig');
  const w = { typ: 'alfabe', d: { form: 'w', de: 'w (englisch)' } };
  assert.equal(pruefe(w, 'lesung', 'w').ergebnis, 'richtig');
  const i = { typ: 'alfabe', d: { form: 'i', de: '(e)' } };
  assert.equal(pruefe(i, 'lesung', 'e').ergebnis, 'richtig');
});

// ── Service Worker ───────────────────────────────────────────────────────────

test('sw.js führt jedes Modul aus js/ (sonst fehlt es offline)', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const fehlt = readdirSync(new URL('../js/', import.meta.url)).filter(f => f.endsWith('.js') && !sw.includes(`'js/${f}'`));
  assert.deepEqual(fehlt, []);
});

// ── Gesprächssätze ───────────────────────────────────────────────────────────

test('Sätze: eigener Schlüssel, nicht in den normalen Lektionen, nur Bedeutung', () => {
  const s = baueItems('chinese-tw', [{ item_type: 'satz', level: 2, position: 0, data: { zh: '要，謝謝。', de: 'Ja, danke.', bereich: 2 } }]);
  assert.equal(s[0].key, 'satz:要，謝謝。');
  assert.deepEqual(s[0].fragen, ['bedeutung']);
  assert.ok(s[0].selbstBewerten && s[0].eigeneLektionen && s[0].ohneLevel);
  assert.deepEqual(lektionen(s, new Map(), 1, ['satz']), []);
});

test('Wiederholungen zählen Fragen: Bedeutung und Lesung einzeln', async () => {
  const { fragenZahl } = await import('../js/freischalten.js');
  assert.equal(fragenZahl([nach('character:休'), nach('component:亻'), nach('word:休一')]), 5);
  const s = neueSitzung([nach('character:休'), nach('component:亻')]);
  assert.equal(s.offeneFragen, 3);
  s.naechste(); s.antwort(true);
  assert.equal(s.offeneFragen, 2);
});
