// Gespräche, Hörübungen und Beispielsätze: Datenbank ↔ Arbeitskopie.
//
// Die App liest alles aus der Datenbank (Tabelle vocab_items, neben den Karten):
//   item_type 'dialog'     eine Zeile je Gesprächs-Level (level = nr)
//   item_type 'hoeren'     eine Zeile je Hörübung (level = Bereich, position = Reihenfolge)
//   item_type 'beispielsatz'  eine Zeile je Beispielsatz (level 0, position = Reihenfolge)
// Bearbeitet wird eine Arbeitskopie auf dem Rechner, content-private/inhalte/ (nicht im
// Repo): dialoge.json, hoeren.json, saetze.json. Auch npm test und die anderen
// Skripte lesen sie.
//
// Aufruf: node --env-file=.env scripts/inhalte.mjs                vergleicht nur
//         node --env-file=.env scripts/inhalte.mjs holen          Datenbank → Arbeitskopie
//         node --env-file=.env scripts/inhalte.mjs --schreiben    Arbeitskopie → Datenbank
// `holen` überschreibt eine abweichende Arbeitskopie nur mit --ersetzen. `--schreiben`
// prüft alles vorher und sichert den alten Stand nach content-private/inhalte/.
// Danach bei geänderten Gesprächen: seed_gespraeche.mjs --abgleich (Karten) und
// audio_zh.js (fehlende Aufnahmen).
//
// Aufbau eines Gesprächs-Levels:
//   schema   Muster und Wörter (daraus werden die Karten) und das Blatt „Muster & Kontext“
//   szenen   jede mit Varianten (ganze kleine Wechsel). `setzt` (an einer Variante) setzt
//            ein Merkmal, `braucht` (an einer Szene) verlangt eins. `merke` hält Zeilen
//            fest, die eine spätere Szene mit {"ref": …} einsetzt (z. B. den Preis).
//   ablauf   Reihenfolge: {szene} kommt immer (oder mit `chance`), {auswahl} nimmt
//            zufällig min–max der passenden Szenen in zufälliger Reihenfolge.
//   wer: andere | du | info (info nur Deutsch). Pinyin mit Tonzahlen, Silben durch
//   Leerzeichen getrennt, 5 = Neutralton, bei 不/一 der gesprochene Ton.
// Aufbau einer Hörübung:
//   zeilen     „a …“ = die andere Person, „d …“ = du; nur Sätze aus den Gesprächen
//              desselben Levels (dort stehen Zhuyin und Deutsch, die Aufnahmen sind da)
//   antworten  die erste ist richtig, die App mischt
//   id         nie ändern, daran hängt der Lernstand. Reihenfolge: leicht zuerst.
// Aufbau eines Beispielsatzes (Prüfung und Anzeige: js/saetze.js):
//   zh, de     Satz und deutsche Übersetzung (immer von der KI). Sätze aus Quellen
//              stehen unverändert da.
//   q          Quelle: moe, mini (Wörterbücher des Bildungsministeriums, mit `eintrag`),
//              naer (Grammatikliste, mit `nr`) oder ki (selbst geschrieben, mit `zy`)
//   fuer       zu welchen Zeichen und Wörtern er gehört. Reihenfolge: leicht zuerst.
//   Vorschläge aus den Quellen: scripts/saetze_suchen.mjs

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pruefeBereich } from '../js/dialoge.js';
import { pruefeStuecke } from '../js/hoerlogik.js';
import { pruefeSaetze } from '../js/saetze.js';

const API = 'https://qqvmovinqupunbsexiev.supabase.co/rest/v1/vocab_items';
const ORDNER = new URL('../content-private/inhalte/', import.meta.url);
const TYPEN = ['dialog', 'hoeren', 'beispielsatz'];
const KEY = process.env.SUPABASE_SECRET_KEY;
if (!KEY) { console.error('SUPABASE_SECRET_KEY fehlt (mit --env-file=.env starten)'); process.exit(1); }

const frage = async (pfad, opt = {}) => {
  const r = await fetch(API + pfad, { ...opt, headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', ...opt.headers } });
  if (!r.ok) throw new Error(`${opt.method || 'Lesen'}: ${r.status} ${await r.text()}`);
  return r;
};

// ── Zeilen der Datenbank ↔ Dateien ───────────────────────────────────────────

const name = z => `${z.item_type} ${z.data.id || z.data.zh || z.data.nr}`;
const platz = z => `${z.item_type}|${z.level}|${z.position}`;

async function ausDatenbank(typen = TYPEN, felder = 'data') {
  const alle = [];
  for (let von = 0; ; von += 1000) {
    const teil = await (await frage(`?language=eq.chinese-tw&item_type=in.(${typen})&select=id,item_type,level,position,${felder}&order=item_type,level,position&offset=${von}&limit=1000`)).json();
    alle.push(...teil);
    if (teil.length < 1000) return alle;
  }
}

function zuZeilen({ bereiche, stuecke, saetze }) {
  const zahl = {};
  return [
    ...bereiche.map(b => ({ item_type: 'dialog', level: b.nr, position: 0, data: b })),
    ...stuecke.map(s => ({ item_type: 'hoeren', level: s.bereich, position: (zahl[s.bereich] = (zahl[s.bereich] ?? -1) + 1), data: s })),
    ...saetze.map((s, position) => ({ item_type: 'beispielsatz', level: 0, position, data: s })),
  ];
}

function zuDateien(zeilen) {
  const nur = typ => zeilen.filter(z => z.item_type === typ).map(z => z.data);
  return {
    dialoge: { bereiche: nur('dialog') },
    hoeren: { stuecke: nur('hoeren') },
    saetze: { saetze: nur('beispielsatz') },
  };
}

function ausDateien() {
  const lies = n => JSON.parse(readFileSync(new URL(n + '.json', ORDNER), 'utf8'));
  return { bereiche: lies('dialoge').bereiche, stuecke: lies('hoeren').stuecke, saetze: lies('saetze').saetze };
}

// Lesbar schreiben: feste Reihenfolge der Felder (die Datenbank sortiert sie um),
// kurze Einträge in einer Zeile.
const FOLGE = ['nr', 'id', 'bereich', 'titel', 'situation', 'andere', 'schema', 'einleitung', 'regel', 'muster', 'woerter', 'ablauf', 'szenen',
  'szene', 'braucht', 'setzt', 'wer', 'zh', 'zy', 'py', 'de', 'zeilen', 'frage', 'antworten', 'q', 'eintrag', 'fuer'];
const rang = k => (FOLGE.indexOf(k) + 1) || 99;
function schoen(w, ein = 0) {
  if (w === null || typeof w !== 'object') return JSON.stringify(w);
  const liste = Array.isArray(w);
  const teile = tiefe => (liste ? w.map(x => schoen(x, tiefe))
    : Object.keys(w).sort((a, b) => rang(a) - rang(b)).map(k => `${JSON.stringify(k)}: ${schoen(w[k], tiefe)}`));
  const [auf, zu] = liste ? '[]' : '{}';
  const eng = auf + teile(-1).join(', ') + zu;
  if (ein < 0 || eng.length + ein <= 180) return eng;
  const rand = ' '.repeat(ein);
  return `${auf}\n${teile(ein + 2).map(t => `${rand}  ${t}`).join(',\n')}\n${rand}${zu}`;
}

// ── Prüfen und vergleichen ───────────────────────────────────────────────────

function pruefe({ bereiche, stuecke, saetze }) {
  const fehler = bereiche.flatMap(b => pruefeBereich(b).map(f => `${b.titel}: ${f}`));
  const keys = bereiche.flatMap(b => [...b.schema.muster.map(m => 'muster:' + m.zh), ...b.schema.woerter.map(w => 'gwort:' + w.zh)]);
  fehler.push(...keys.filter((k, i) => keys.indexOf(k) !== i).map(k => `doppelt: ${k}`));
  bereiche.forEach((b, i) => { if (b.nr !== i + 1) fehler.push(`${b.titel}: Level ${b.nr} statt ${i + 1}`); });
  fehler.push(...pruefeStuecke(stuecke, bereiche));
  fehler.push(...pruefeSaetze(saetze));
  return fehler;
}

// Welche Stellen sich unterscheiden, z. B. „szenen.3.titel“
function stellen(a, b, pfad = '') {
  if (isDeepStrictEqual(a, b)) return [];
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return [`${pfad}: ${JSON.stringify(a)?.slice(0, 80)} → ${JSON.stringify(b)?.slice(0, 80)}`];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => stellen(a[k], b[k], pfad ? `${pfad}.${k}` : k));
}

function vergleiche(da, soll) {
  const alt = new Map(da.map(z => [name(z), z])), neu = new Map(soll.map(z => [name(z), z]));
  let n = 0;
  for (const [k, z] of neu) {
    if (!alt.has(k)) { console.log(`  nur in der Arbeitskopie: ${k}`); n++; continue; }
    const s = [...stellen(alt.get(k).data, z.data), ...(platz(alt.get(k)) === platz(z) ? [] : [`Platz ${platz(alt.get(k))} → ${platz(z)}`])];
    if (s.length) { n++; console.log(`  anders: ${k}`); for (const t of s.slice(0, 12)) console.log(`      ${t}`); if (s.length > 12) console.log(`      … und ${s.length - 12} weitere Stellen`); }
  }
  for (const k of alt.keys()) if (!neu.has(k)) { console.log(`  nur in der Datenbank: ${k}`); n++; }
  return n;
}

// ── Ablauf ───────────────────────────────────────────────────────────────────

const zaehle = l => TYPEN.map(t => `${l.filter(z => z.item_type === t).length} ${t}`).join(', ');
const da = await ausDatenbank();
const lokal = existsSync(new URL('dialoge.json', ORDNER)) ? ausDateien() : null;
console.log(`Datenbank: ${zaehle(da)}`);

if (process.argv.includes('holen')) {
  if (!da.length) { console.error('In der Datenbank steht noch nichts.'); process.exit(1); }
  if (lokal && vergleiche(da, zuZeilen(lokal)) && !process.argv.includes('--ersetzen')) {
    console.error('Die Arbeitskopie weicht ab. Erst ansehen, dann mit --ersetzen überschreiben.');
    process.exit(1);
  }
  mkdirSync(ORDNER, { recursive: true });
  for (const [n, inhalt] of Object.entries(zuDateien(da))) writeFileSync(new URL(n + '.json', ORDNER), schoen(inhalt) + '\n');
  console.log('Arbeitskopie geschrieben: content-private/inhalte/');
  process.exit(0);
}

if (!lokal) { console.error('Keine Arbeitskopie. Erst: node --env-file=.env scripts/inhalte.mjs holen'); process.exit(1); }
const soll = zuZeilen(lokal);
console.log(`Arbeitskopie: ${zaehle(soll)}`);
const fehler = pruefe(lokal);
if (fehler.length) { console.error('Fehler in der Arbeitskopie:\n  ' + fehler.join('\n  ')); process.exit(1); }
// Jede Karte soll Beispielsätze haben, und jeder Satz eine Karte.
const karten = new Set((await ausDatenbank(['character', 'word'], 'zeichen:data->>zeichen')).map(k => k.zeichen));
const hat = new Map();
for (const s of lokal.saetze) for (const f of s.fuer) hat.set(f, (hat.get(f) || 0) + 1);
const ohneKarte = [...hat.keys()].filter(f => !karten.has(f)), zuWenig = [...karten].filter(k => (hat.get(k) || 0) < 2);
if (ohneKarte.length) console.log(`Sätze für Karten, die es nicht gibt: ${ohneKarte.join(' ')}`);
console.log(zuWenig.length ? `Weniger als 2 Beispielsätze: ${zuWenig.join(' ')}` : `Alle ${karten.size} Zeichen und Wörter haben mindestens 2 Beispielsätze.`);
const unterschiede = vergleiche(da, soll);
console.log(unterschiede ? `${unterschiede} Unterschiede` : 'Beide gleich.');
if (!process.argv.includes('--schreiben') || !unterschiede) process.exit(0);

if (da.length) {
  const datei = `sicherung-${new Date().toISOString().slice(0, 19).replaceAll(':', '')}.json`;
  writeFileSync(new URL(datei, ORDNER), JSON.stringify(da));
  console.log(`Gesichert: ${da.length} Zeilen → content-private/inhalte/${datei}`);
}
// Erst alles Neue und Geänderte an seinen Platz, dann weg, was übrig ist. Bricht es
// dazwischen ab, fehlt nichts; einfach noch einmal starten.
const live = new Map(da.map(z => [platz(z), z]));
const anders = soll.filter(z => !isDeepStrictEqual(live.get(platz(z))?.data, z.data));
if (anders.length) {
  await frage('?on_conflict=language,item_type,level,position', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(anders.map(z => ({ language: 'chinese-tw', ...z }))),
  });
}
const belegt = new Set(soll.map(platz));
const uebrig = da.filter(z => !belegt.has(platz(z)));
if (uebrig.length) await frage(`?id=in.(${uebrig.map(z => z.id)})`, { method: 'DELETE' });
const danach = vergleiche(await ausDatenbank(), soll);
if (danach) { console.error('Nach dem Schreiben gibt es noch Unterschiede.'); process.exit(1); }
console.log(`✓ ${anders.length} Zeilen geschrieben, ${uebrig.length} entfernt, Datenbank und Arbeitskopie gleich.`);
