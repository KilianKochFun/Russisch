// SRS nach WaniKani: Stufen, Abstände, Strafe bei Fehlern.
//
// Quelle: knowledge.wanikani.com/wanikani/srs-stages/ und die API-Referenz
// (docs.api.wanikani.com, „Spaced Repetition Systems“). Ein Item hat genau
// EINEN Stand, auch wenn Bedeutung und Lesung getrennt abgefragt werden.
//
// Stufe 0 = noch nicht gelernt (Lektion offen), 1–4 Apprentice, 5–6 Guru,
// 7 Master, 8 Enlightened, 9 Burned.

export const STUFEN = [
  { name: 'Lektion',      gruppe: 'lektion' },
  { name: 'Apprentice 1', gruppe: 'apprentice' },
  { name: 'Apprentice 2', gruppe: 'apprentice' },
  { name: 'Apprentice 3', gruppe: 'apprentice' },
  { name: 'Apprentice 4', gruppe: 'apprentice' },
  { name: 'Guru 1',       gruppe: 'guru' },
  { name: 'Guru 2',       gruppe: 'guru' },
  { name: 'Master',       gruppe: 'master' },
  { name: 'Enlightened',  gruppe: 'enlightened' },
  { name: 'Burned',       gruppe: 'burned' },
];

export const BESTANDEN = 5;   // ab hier „sitzt“ ein Item; schaltet Abhängiges frei
export const GEBRANNT = 9;

// Wartezeit in Stunden, NACHDEM ein Item die Stufe erreicht hat. Jeder Wert ist
// eine Stunde kürzer als die runde Zahl (23 h statt 1 Tag), weil der Termin auf
// die volle Stunde abgerundet wird: Wer jeden Tag zur selben Zeit lernt, ist so
// jeden Tag wieder dran und rutscht nicht in den nächsten.
const NORMAL = [null, 4, 8, 23, 47, 167, 335, 719, 2879, null];
// Items der Level 1 und 2 laufen in der Apprentice-Phase doppelt so schnell.
const SCHNELL = [null, 2, 4, 8, 23, 167, 335, 719, 2879, null];

const STUNDE = 3600 * 1000;

export function wartezeitStunden(stufe, itemLevel) {
  return (itemLevel <= 2 ? SCHNELL : NORMAL)[stufe] ?? null;
}

// Nächster Termin: jetzt + Wartezeit, abgerundet auf die volle Stunde (UTC).
// null bei Stufe 0 (noch nicht gelernt) und 9 (gebrannt, kommt nie wieder).
export function termin(stufe, itemLevel, jetzt) {
  const h = wartezeitStunden(stufe, itemLevel);
  if (h == null) return null;
  return Math.floor((jetzt + h * STUNDE) / STUNDE) * STUNDE;
}

// Neue Stufe nach einer Wiederholung. `fehler` zählt ALLE falschen Antworten
// dieses Durchgangs, Bedeutung und Lesung zusammen.
//   ohne Fehler: eine Stufe hoch
//   mit Fehlern: Stufe − ⌈Fehler/2⌉ × Faktor, Faktor 2 ab Guru, sonst 1; nie unter 1
export function neueStufe(stufe, fehler) {
  if (fehler <= 0) return Math.min(stufe + 1, GEBRANNT);
  const faktor = stufe >= BESTANDEN ? 2 : 1;
  return Math.max(1, stufe - Math.ceil(fehler / 2) * faktor);
}

// Zustand eines Items: { srs, started_at, passed_at, burned_at, available_at }
// Zeitstempel als Millisekunden (oder null).

export function nachLektion(itemLevel, jetzt) {
  return {
    srs: 1,
    started_at: jetzt,
    passed_at: null,
    burned_at: null,
    available_at: termin(1, itemLevel, jetzt),
  };
}

export function nachWiederholung(zustand, itemLevel, fehler, jetzt) {
  const srs = neueStufe(zustand.srs, fehler);
  return {
    ...zustand,
    srs,
    // „bestanden“ zählt das ERSTE Erreichen von Guru; fällt das Item später
    // zurück, bleibt der Zeitstempel. Daran hängt das Freischalten.
    passed_at: zustand.passed_at ?? (srs >= BESTANDEN ? jetzt : null),
    burned_at: srs >= GEBRANNT ? (zustand.burned_at ?? jetzt) : null,
    available_at: termin(srs, itemLevel, jetzt),
  };
}

// Ein gebranntes Item zurückholen: zurück nach Apprentice 1.
export function wiederbeleben(zustand, itemLevel, jetzt) {
  return { ...zustand, srs: 1, burned_at: null, available_at: termin(1, itemLevel, jetzt) };
}
