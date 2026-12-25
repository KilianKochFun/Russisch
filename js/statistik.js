// Reine Auswertungen für die Widgets im Überblick — ohne Browser, ohne
// Datenbank, getestet in tests/logik.test.mjs.
//
// Zählweise wie überall in der App: eine Wiederholung ist ein ITEM (Bedeutung
// und Lesung zusammen). „Erledigt“ = fertige Wiederholungen (antwort_tage()
// liefert sie als `wiederholungen`). Trefferquote und Fehler zählen Antworten.
// Tage sind Kalendertage in Ortszeit des Geräts.

import { STUFEN, BESTANDEN } from './srs.js';

const TAG = 864e5;

export function tagesbeginn(t, plusTage = 0) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + plusTage);
  return d.getTime();
}

// 'JJJJ-MM-TT' in Ortszeit (so liefert auch antwort_tage() die Tage).
export function tagSchluessel(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const gelernt = z => z && z.started_at != null && z.srs >= 1;
const imSrs = z => gelernt(z) && z.srs <= 8 && z.available_at != null;

// ── Vorschau ─────────────────────────────────────────────────────────────────

// Pro Tag (heute + die nächsten Tage): neu fällige Items und die Summe, die
// dann ansteht, wenn man bis dahin nichts macht (inkl. der jetzt fälligen).
export function wochenVorschau(items, stand, jetzt, tage = 7) {
  const tageListe = Array.from({ length: tage }, (_, i) => ({ beginn: tagesbeginn(jetzt, i), neu: 0, summe: 0 }));
  const ende = tagesbeginn(jetzt, tage);
  let jetztFaellig = 0;
  for (const i of items) {
    const z = stand.get(i.key);
    if (!imSrs(z)) continue;
    if (z.available_at <= jetzt) { jetztFaellig++; continue; }
    if (z.available_at >= ende) continue;
    let k = tage - 1;
    while (k > 0 && z.available_at < tageListe[k].beginn) k--;
    tageListe[k].neu++;
  }
  let summe = jetztFaellig;
  for (const t of tageListe) { summe += t.neu; t.summe = summe; }
  return { jetztFaellig, tage: tageListe };
}

// ── Verteilung ───────────────────────────────────────────────────────────────

export const GRUPPEN = ['apprentice', 'guru', 'master', 'enlightened', 'burned'];

// { apprentice: { component: 3, character: 5, …, gesamt: 8 }, … }
export function verteilungJeTyp(items, stand, typen) {
  const v = Object.fromEntries(GRUPPEN.map(g => [g, Object.fromEntries([...typen, 'gesamt'].map(t => [t, 0]))]));
  for (const i of items) {
    const z = stand.get(i.key);
    if (!gelernt(z) || !typen.includes(i.typ)) continue;
    const g = STUFEN[z.srs].gruppe;
    v[g][i.typ]++;
    v[g].gesamt++;
  }
  return v;
}

// ── Kürzlich ─────────────────────────────────────────────────────────────────

// Items, deren Zeitstempel `feld` ('started_at', 'burned_at') in den letzten
// `tage` Tagen liegt, neueste zuerst.
export function kuerzlich(items, stand, feld, jetzt, tage = 30, max = 40) {
  return items
    .map(i => ({ i, t: stand.get(i.key)?.[feld] }))
    .filter(x => x.t != null && x.t >= jetzt - tage * TAG)
    .sort((a, b) => b.t - a.t)
    .slice(0, max)
    .map(x => x.i);
}

// Wie viele normale Lektionen heute schon gemacht wurden (für das Tageslimit).
export function lektionenHeute(items, stand, jetzt) {
  const ab = tagesbeginn(jetzt);
  return items.filter(i => !i.eigeneLektionen && (stand.get(i.key)?.started_at ?? -1) >= ab).length;
}

// ── Sperre ───────────────────────────────────────────────────────────────────

// Warum ist ein Item noch nicht frei? { level } oder { fehlt: [keys] } oder null.
export function sperrGrund(item, stand, level) {
  if (!item.ohneLevel && item.level > level) return { level: item.level };
  const fehlt = item.voraus.filter(k => stand.get(k)?.passed_at == null);
  return fehlt.length ? { fehlt } : null;
}

// Anteil des Wegs bis Guru (für den Balken unter einer Kachel): 0 … 1.
export function stufenAnteil(z) {
  if (!gelernt(z)) return 0;
  return Math.min(z.srs, BESTANDEN) / BESTANDEN;
}

// ── Aus dem Antwort-Protokoll ────────────────────────────────────────────────

// zeilen aus antwort_tage_typ(): [{ tag: 'JJJJ-MM-TT', typ, antworten, richtig,
// wiederholungen }] → Map tag → Summe. Mit `typen` zählen nur diese (ein Bereich).
export function tageMap(zeilen, typen = null) {
  const m = new Map();
  for (const z of zeilen || []) {
    if (typen && !typen.includes(z.typ)) continue;
    const s = m.get(z.tag) || { antworten: 0, richtig: 0, wiederholungen: 0 };
    s.antworten += Number(z.antworten);
    s.richtig += Number(z.richtig);
    s.wiederholungen += Number(z.wiederholungen ?? z.richtig);
    m.set(z.tag, s);
  }
  return m;
}

function summeZwischen(tage, von, bis) {   // von inkl., bis exkl. (Zeitpunkte)
  const s = { antworten: 0, richtig: 0, wiederholungen: 0 };
  for (let t = von; t < bis; t = tagesbeginn(t, 1)) {
    const w = tage.get(tagSchluessel(t));
    if (w) { s.antworten += w.antworten; s.richtig += w.richtig; s.wiederholungen += w.wiederholungen; }
  }
  return s;
}

// Trefferquote der letzten 7 Tage (inkl. heute) und der 7 Tage davor.
export function quote(tage, jetzt) {
  const heute = tagesbeginn(jetzt);
  const jetztS = summeZwischen(tage, tagesbeginn(jetzt, -6), tagesbeginn(jetzt, 1));
  const vorher = summeZwischen(tage, tagesbeginn(jetzt, -13), tagesbeginn(heute, -6));
  const p = s => (s.antworten ? s.richtig / s.antworten : null);
  return { jetzt: jetztS, vorher, anteil: p(jetztS), anteilVorher: p(vorher) };
}

// Erledigte Wiederholungen (Items): 7 Tage, Vorwoche, dieser Monat, Vormonat, gesamt.
export function erledigt(tage, jetzt) {
  const d = new Date(jetzt);
  const monatsAnfang = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const vormonatsAnfang = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime();
  const r = (von, bis) => summeZwischen(tage, von, bis).wiederholungen;
  let gesamt = 0;
  for (const w of tage.values()) gesamt += w.wiederholungen;
  return {
    woche: r(tagesbeginn(jetzt, -6), tagesbeginn(jetzt, 1)),
    vorwoche: r(tagesbeginn(jetzt, -13), tagesbeginn(jetzt, -6)),
    monat: r(monatsAnfang, tagesbeginn(jetzt, 1)),
    vormonat: r(vormonatsAnfang, monatsAnfang),
    gesamt,
  };
}

// Lektionen je Tag aus started_at.
export function lektionenProTag(items, stand) {
  const m = new Map();
  for (const i of items) {
    const t = stand.get(i.key)?.started_at;
    if (t == null) continue;
    const k = tagSchluessel(t);
    m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
}

// Heatmap: `wochen` Spalten (Montag oben), die letzte enthält heute.
// → { spalten: [[{ schluessel, beginn, antworten, richtig, wiederholungen, lektionen, zukunft }] × 7], max }
export function heatmap(tage, lektionen, jetzt, wochen = 26) {
  const heute = tagesbeginn(jetzt);
  const wochentag = (new Date(heute).getDay() + 6) % 7;          // Mo = 0
  const start = tagesbeginn(heute, -wochentag - 7 * (wochen - 1));
  const spalten = [];
  let max = 0;
  for (let w = 0; w < wochen; w++) {
    const spalte = [];
    for (let t = 0; t < 7; t++) {
      const beginn = tagesbeginn(start, 7 * w + t);
      const k = tagSchluessel(beginn);
      const a = tage.get(k) || { antworten: 0, richtig: 0, wiederholungen: 0 };
      const zelle = { schluessel: k, beginn, antworten: a.antworten, richtig: a.richtig, wiederholungen: a.wiederholungen, lektionen: lektionen.get(k) || 0, zukunft: beginn > heute };
      max = Math.max(max, zelle.antworten + zelle.lektionen);
      spalte.push(zelle);
    }
    spalten.push(spalte);
  }
  return { spalten, max };
}

// itemZeilen aus antwort_items(): [{ item_key, richtig, falsch, zuletzt_falsch }] → Map
export function itemMap(zeilen) {
  return new Map((zeilen || []).map(z => [z.item_key, {
    richtig: Number(z.richtig), falsch: Number(z.falsch),
    zuletztFalsch: z.zuletzt_falsch ? Date.parse(z.zuletzt_falsch) : null,
  }]));
}

// Items mit einer falschen Antwort in den letzten `stunden` Stunden, neueste zuerst.
export function kuerzlicheFehler(items, stand, stat, jetzt, stunden = 24) {
  return items
    .filter(i => gelernt(stand.get(i.key)) && (stat.get(i.key)?.zuletztFalsch ?? -Infinity) >= jetzt - stunden * 3600e3)
    .sort((a, b) => stat.get(b.key).zuletztFalsch - stat.get(a.key).zuletztFalsch);
}

// Wackelkandidaten: noch nicht gebrannt, genug Antworten, Quote unter der
// Grenze — die schwächsten zuerst.
export function wackelkandidaten(items, stand, stat, { mindestens = 4, grenze = 0.75, max = 12 } = {}) {
  return items
    .map(i => ({ i, s: stat.get(i.key), z: stand.get(i.key) }))
    .filter(x => x.s && gelernt(x.z) && x.z.srs < 9 && x.s.richtig + x.s.falsch >= mindestens)
    .map(x => ({ ...x, q: x.s.richtig / (x.s.richtig + x.s.falsch) }))
    .filter(x => x.q < grenze)
    .sort((a, b) => a.q - b.q || b.s.falsch - a.s.falsch)
    .slice(0, max)
    .map(x => ({ item: x.i, quote: x.q }));
}

// Fortschritt eines Items aus seinen Antworten (älteste zuerst), wie die
// „Your Progression“-Box bei WaniKani: Quote gesamt und je Frage, aktuelle
// und längste Serie richtiger Antworten.
export function fortschritt(antworten) {
  const leer = () => ({ richtig: 0, alle: 0, serie: 0, laengste: 0 });
  const r = { gesamt: leer(), bedeutung: leer(), lesung: leer() };
  for (const a of antworten || []) {
    for (const k of ['gesamt', a.frage]) {
      const s = r[k];
      if (!s) continue;
      s.alle++;
      if (a.richtig) { s.richtig++; s.serie++; s.laengste = Math.max(s.laengste, s.serie); } else s.serie = 0;
    }
  }
  for (const s of Object.values(r)) s.anteil = s.alle ? s.richtig / s.alle : null;
  return r;
}
