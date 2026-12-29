// Was ist freigeschaltet, was ist fällig, wann steigt das Level?
//
// Regeln wie bei WaniKani:
// - Ein Item ist frei, wenn sein Level ≤ dem eigenen Level ist und alle seine
//   Voraussetzungen schon EINMAL Guru erreicht haben (passed_at gesetzt).
//   Bausteine → Zeichen → Wörter.
// - Ein Level ist geschafft, wenn ⌈90 %⌉ seiner Items vom Level-Typ (bei
//   Mandarin die Zeichen) bestanden sind. Bausteine und Wörter zählen nicht.
//   Später nachgetragene Zeichen (data.nachtrag) auch nicht: Sie sollen niemanden
//   aufhalten, der im Level schon weit war.
//
// `stand` ist eine Map key → Zustand (siehe srs.js); fehlt ein key, ist das
// Item noch nie angefasst worden.

import { STUFEN } from './srs.js';

export function istFrei(item, stand, level) {
  if (!item.ohneLevel && item.level > level) return false;
  return item.voraus.every(k => stand.get(k)?.passed_at != null);
}

const istGelernt = z => z && z.started_at != null;

// Offene Lektionen in WaniKani-Reihenfolge: Level, dann Typ, dann Position.
// Items mit eigenen Lektionen (Gesprächssätze) kommen hier nicht vor.
export function lektionen(items, stand, level, typReihenfolge) {
  const rang = t => { const i = typReihenfolge.indexOf(t); return i < 0 ? 99 : i; };
  return items
    .filter(i => !i.eigeneLektionen && !istGelernt(stand.get(i.key)) && istFrei(i, stand, level))
    .sort((a, b) => a.level - b.level || rang(a.typ) - rang(b.typ) || a.position - b.position);
}

export function faellig(items, stand, jetzt) {
  return items.filter(i => {
    const z = stand.get(i.key);
    return istGelernt(z) && z.srs >= 1 && z.srs <= 8 && z.available_at != null && z.available_at <= jetzt;
  });
}

// Wie viele Items vom Level-Typ ein Level braucht und wie viele schon sitzen.
export function levelFortschritt(items, stand, levelTyp, level) {
  const eigene = items.filter(i => i.typ === levelTyp && i.level === level && !i.d?.nachtrag);
  const bestanden = eigene.filter(i => stand.get(i.key)?.passed_at != null).length;
  return { gesamt: eigene.length, bestanden, noetig: Math.ceil(eigene.length * 0.9) };
}

export function hoechstesLevel(items) {
  return items.reduce((m, i) => Math.max(m, i.ohneLevel ? 0 : i.level), 1);
}

// Steigt das Level? Gibt das neue Level zurück (nie kleiner als das alte).
export function neuesLevel(items, stand, levelTyp, level) {
  const max = hoechstesLevel(items);
  let l = Math.max(1, level);
  while (l < max) {
    const f = levelFortschritt(items, stand, levelTyp, l);
    if (f.bestanden < f.noetig) break;
    l++;
  }
  return l;
}

// Verteilung über die Gruppen (für das Dashboard).
export function verteilung(items, stand) {
  const v = { apprentice: 0, guru: 0, master: 0, enlightened: 0, burned: 0 };
  for (const i of items) {
    const z = stand.get(i.key);
    if (istGelernt(z) && z.srs >= 1) v[STUFEN[z.srs].gruppe]++;
  }
  return v;
}

// Wiederholungen werden überall pro ITEM gezählt: Bedeutung und Lesung
// zusammen sind eine Wiederholung (Kilian, 13.12.2026; so zählt auch WaniKani).

// Wie viele Wiederholungen (Items) in den nächsten Stunden dazukommen.
export function vorschau(items, stand, jetzt, stunden = 24) {
  const STUNDE = 3600 * 1000;
  const proStunde = new Map();
  for (const i of items) {
    const z = stand.get(i.key);
    if (!istGelernt(z) || z.srs < 1 || z.srs > 8 || z.available_at == null) continue;
    if (z.available_at <= jetzt || z.available_at > jetzt + stunden * STUNDE) continue;
    proStunde.set(z.available_at, (proStunde.get(z.available_at) || 0) + 1);
  }
  return [...proStunde.entries()].sort((a, b) => a[0] - b[0]).map(([zeit, anzahl]) => ({ zeit, anzahl }));
}
