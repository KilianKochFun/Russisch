// Antworten im Tippmodus prüfen.
//
// Ergebnis: 'richtig' | 'falsch' | 'warnung' | 'leer'
//   warnung = Beinahe-Treffer, der NICHT als Fehler zählt; die Karte wackelt
//   und sagt, was fehlt (wie das „Shake“ bei WaniKani). Man korrigiert und
//   schickt nochmal ab.
//
// Die Tippfehler-Toleranz bei Bedeutungen ist eine eigene Regel — WaniKani
// hat seine nicht veröffentlicht. Kurze Wörter müssen exakt stimmen.

import { silben, silbenAusPinyin, silbenAusZhuyin } from './zhuyin.js';

// ── Normalisieren ────────────────────────────────────────────────────────────

const ARTIKEL = /^(der|die|das|ein|eine|einen|the|a|an|to)\s+/;

export function normal(s) {
  return String(s ?? '').toLowerCase().normalize('NFC')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(ARTIKEL, '');
}

function ohneKlammern(s) {
  return s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

export function abstand(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  let vor = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const akt = [i];
    for (let j = 1; j <= n; j++) {
      akt[j] = Math.min(vor[j] + 1, akt[j - 1] + 1, vor[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    vor = akt;
  }
  return vor[n];
}

export function toleranz(laenge) {
  if (laenge <= 3) return 0;
  if (laenge <= 6) return 1;
  if (laenge <= 10) return 2;
  return 3;
}

// ── Bedeutung ────────────────────────────────────────────────────────────────

// Alle Antworten, die als Bedeutung gelten.
export function bedeutungen(item) {
  const d = item.d;
  const quellen = item.typ === 'component' ? [d.name]
    : item.typ === 'kuwort' ? [d.de, d.gloss]
    : [d.de, ...(d.defs_de || []), d.meaning, ...(d.defs || [])];
  const set = new Set();
  for (let q of quellen) {
    if (!q) continue;
    // Steht alles in Klammern („(Pluralsuffix …)“), gilt der Klammerinhalt.
    if (!ohneKlammern(q)) q = q.replace(/[()]/g, ' ');
    const ganz = normal(ohneKlammern(q));
    if (ganz) set.add(ganz);
    for (const teil of ohneKlammern(q).split(/[;,/]/)) {
      const t = normal(teil);
      if (t) set.add(t);
    }
  }
  return [...set];
}

function passtBedeutung(item, eingabe) {
  const e = normal(ohneKlammern(eingabe)) || normal(eingabe);
  if (!e) return false;
  // Toleranz nach dem kürzeren von Eingabe und Antwort: „ich“ ist kein
  // Tippfehler von „dich“.
  return bedeutungen(item).some(k => abstand(e, k) <= toleranz(Math.min(e.length, k.length)));
}

// ── Lesung ───────────────────────────────────────────────────────────────────

function gleicheLaute(a, b) {
  return a.length === b.length && a.every((s, i) => s.laut === b[i].laut);
}

// Vergleicht Eingabe-Silben mit erwarteten Silben.
function vergleicheSilben(ein, soll) {
  if (!gleicheLaute(ein, soll)) return 'anders';
  let fehlt = false;
  for (let i = 0; i < soll.length; i++) {
    const t = ein[i].ton, s = soll[i].ton;
    if (t === s) continue;
    if (t == null) { if (s === 5) continue; fehlt = true; continue; }
    return 'tonFalsch';
  }
  return fehlt ? 'tonFehlt' : 'gleich';
}

// Alle gängigen Lesungen eines Zeichens (die in den TOCFL-Wörtern vorkommen):
// Wie bei WaniKani stehen sie alle auf der Karte, und jede zählt als richtig.
export const lesungen = d => [d.zhuyin, ...(d.auch_lesungen || [])].filter(Boolean);

function pruefeMandarinLesung(item, eingabe) {
  const d = item.d;
  const ein = silben(eingabe);
  if (!ein) {
    if (passtBedeutung(item, eingabe)) return { ergebnis: 'warnung', hinweis: 'Gefragt ist die Lesung, nicht die Bedeutung.' };
    return { ergebnis: 'falsch' };
  }
  const v = vergleicheSilben(ein, silbenAusZhuyin(d.zhuyin));
  if (v === 'gleich') return { ergebnis: 'richtig' };
  if (v === 'tonFehlt') return { ergebnis: 'warnung', hinweis: 'Der Ton fehlt.' };
  const auch = (d.auch_lesungen || []).map(zy => vergleicheSilben(ein, silbenAusZhuyin(zy)));
  if (auch.includes('gleich')) return { ergebnis: 'richtig' };
  if (auch.includes('tonFehlt')) return { ergebnis: 'warnung', hinweis: 'Der Ton fehlt.' };
  for (const w of d.weitere_lesungen || []) {
    if (vergleicheSilben(ein, silbenAusZhuyin(w.zhuyin)) === 'gleich') {
      return { ergebnis: 'warnung', hinweis: 'Das ist eine seltene Lesung. Gesucht ist eine gängige.' };
    }
  }
  // „du“ ist auch eine Pinyin-Silbe — passt die Eingabe aber zur Bedeutung,
  // war wohl die Bedeutung gemeint.
  if (v === 'anders' && passtBedeutung(item, eingabe)) {
    return { ergebnis: 'warnung', hinweis: 'Gefragt ist die Lesung, nicht die Bedeutung.' };
  }
  return { ergebnis: 'falsch', hinweis: v === 'tonFalsch' ? 'Der Laut stimmt, der Ton nicht.' : undefined };
}

// Kandidaten aus Texten wie „dsch“, „w (englisch)“, „(e)“ (kurdische Buchstaben).
export function lesungsKandidaten(text) {
  const k = new Set();
  for (const teil of String(text).split('/')) {
    const t = teil.trim();
    const klammer = [...t.matchAll(/\(([^)]*)\)/g)].map(m => m[1]);
    const ohne = ohneKlammern(t);
    if (ohne) k.add(ohne);
    for (const kl of klammer) if (kl && !ohne) k.add(kl);           // „(e)“ → e
    for (const kl of klammer) if (/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]|^[a-zü]+[0-5]?$/i.test(kl)) k.add(kl); // „(mā)“
    const zahl = ohne.match(/^(\d)\./);
    if (zahl) k.add(zahl[1]);                                         // „1. Ton“ → 1
  }
  return [...k];
}

function gleicheKurzlesung(eingabe, kandidat) {
  const a = silbenAusPinyin(eingabe.replace(/-/g, '')), b = silbenAusPinyin(kandidat.replace(/-/g, ''));
  if (a && b && gleicheLaute(a, b)) return a.every((s, i) => s.ton === b[i].ton);
  const n = s => normal(s.replace(/ü/g, 'v').replace(/-/g, ''));
  return n(eingabe) === n(kandidat) && n(eingabe) !== '';
}

function pruefeKurzlesung(text, eingabe) {
  return lesungsKandidaten(text).some(k => gleicheKurzlesung(eingabe, k))
    ? { ergebnis: 'richtig' } : { ergebnis: 'falsch' };
}

// ── Einstieg ─────────────────────────────────────────────────────────────────

export function erwartet(item, frage) {
  const d = item.d;
  if (frage === 'bedeutung') return d.de || d.name || d.meaning || '';
  if (item.typ === 'character' || item.typ === 'word') return lesungen(d).join(' · ');
  return d.de;
}

// „ni3“ → „nǐ“ (in den Daten stehen beide Schreibweisen). Die App zeigt
// Pinyin nirgends an; nur noch für Skripte und Tests.
const VOKALE = { a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', v: 'ǖǘǚǜ' };
export function zeigePinyin(py) {
  return String(py ?? '').split(' ').map(s => {
    const m = s.match(/^([a-zü:]+)([1-5])$/i);
    if (!m) return s;
    let [, syl, ton] = m;
    syl = syl.replace('u:', 'ü');
    if (ton === '5') return syl;
    const t = Number(ton) - 1;
    const basis = syl.replace(/ü/g, 'v');
    // Regel: a oder e trägt das Zeichen; bei ou das o; sonst der letzte Vokal.
    let pos = basis.search(/[ae]/);
    if (pos < 0) pos = basis.indexOf('ou');
    if (pos < 0) { for (let i = basis.length - 1; i >= 0; i--) if ('iouv'.includes(basis[i])) { pos = i; break; } }
    if (pos < 0) return syl;
    const mit = basis.slice(0, pos) + VOKALE[basis[pos]][t] + basis.slice(pos + 1);
    return mit.replace(/v/g, 'ü');
  }).join(' ');
}

export function pruefe(item, frage, eingabe) {
  if (!String(eingabe ?? '').trim()) return { ergebnis: 'leer' };
  if (frage === 'bedeutung') {
    if ((item.typ === 'character' || item.typ === 'word') && /[ㄅ-ㄩ]/.test(eingabe)) {
      return { ergebnis: 'warnung', hinweis: 'Gefragt ist die Bedeutung, nicht die Lesung.' };
    }
    return passtBedeutung(item, eingabe) ? { ergebnis: 'richtig' } : { ergebnis: 'falsch' };
  }
  if (item.typ === 'character' || item.typ === 'word') return pruefeMandarinLesung(item, eingabe);
  return pruefeKurzlesung(item.d.de, eingabe);   // kurdische Buchstaben
}
