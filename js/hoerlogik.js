// Hörverstehen — die reine Logik (ohne Browser, getestet in
// tests/logik.test.mjs). Die Übungen kommen aus der Datenbank (item_type
// 'hoeren'), die Sätze selbst stehen in den Gesprächen ('dialog').
//
// Stand (in settings.data.app2.hoeren):
//   { tag: 'JJJJ-MM-TT', heute: Zahl, stuecke: { [id]: { t: Tag, r: zuletzt richtig 0|1, e: je richtig 0|1, n: wie oft } } }
// Bewusst kein SRS (Kilian, 29.12.2026: kein Rückstand): Falsches
// kommt am nächsten Tag zuerst wieder, sonst Neues und länger nicht Gehörtes.

export const AM_TAG = 10;    // so viele Gespräche hat eine Runde
export const NEU_MAX = 6;    // davon höchstens neu, solange es genug Altes gibt

export const tagVon = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function mische(liste, zufall) {
  const a = [...liste];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(zufall() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const WER = { a: 'andere', d: 'du' };

// Alle Sätze eines Bereichs: „a 要辣嗎？“ → Zeile mit Pinyin und Deutsch.
function saetze(bereich) {
  const m = new Map();
  for (const s of bereich.szenen) for (const v of s.varianten) {
    for (const z of [...v.zeilen, ...Object.values(v.merke || {})]) {
      if (!z.zh) continue;
      const k = `${z.wer === 'du' ? 'd' : 'a'} ${z.zh}`;
      if (!m.has(k)) m.set(k, { wer: z.wer, zh: z.zh, py: z.py, de: z.de });
    }
  }
  return m;
}

// Stücke mit ihren Zeilen. Fehlt ein Satz in den Gesprächen, fällt das Stück weg
// (scripts/inhalte.mjs und der Test melden es vorher).
export function baueStuecke(roh, bereiche) {
  const nach = new Map(bereiche.map(b => [b.nr, saetze(b)]));
  return roh.map(s => ({ ...s, zeilen: s.zeilen.map(z => nach.get(s.bereich)?.get(z)) }))
    .filter(s => s.zeilen.every(Boolean));
}

// Fehler in den Daten, als Liste von Texten.
export function pruefeStuecke(roh, bereiche) {
  const nach = new Map(bereiche.map(b => [b.nr, saetze(b)]));
  const fehler = [], ids = new Set();
  for (const s of roh) {
    if (ids.has(s.id)) fehler.push(`${s.id}: doppelt`);
    ids.add(s.id);
    if (!nach.has(s.bereich)) { fehler.push(`${s.id}: Bereich ${s.bereich} gibt es nicht`); continue; }
    for (const z of s.zeilen) {
      if (!WER[z[0]] || z[1] !== ' ') fehler.push(`${s.id}: „${z}“ ohne Person`);
      else if (!nach.get(s.bereich).has(z)) fehler.push(`${s.id}: „${z}“ steht nicht in den Gesprächen`);
    }
    if (!s.frage?.trim()) fehler.push(`${s.id}: keine Frage`);
    if (s.antworten?.length !== 3 || new Set(s.antworten).size !== 3) fehler.push(`${s.id}: braucht drei verschiedene Antworten`);
  }
  return fehler;
}

export const heuteGehoert = (stand, heute) => (stand?.tag === heute ? stand.heute || 0 : 0);

// Eine Runde: erst früher falsch Verstandenes, dann Neues (der Reihe nach) und
// am längsten nicht Gehörtes; reicht das nicht, mehr Neues und zuletzt Heutiges.
export function baueRunde(stuecke, stand, heute, { anzahl = AM_TAG, zufall = Math.random } = {}) {
  const st = stand?.stuecke || {}, alle = stuecke;
  const nachTag = (a, b) => (st[a.id].t < st[b.id].t ? -1 : st[a.id].t > st[b.id].t ? 1 : 0);
  const gehoert = alle.filter(s => st[s.id]);
  const frueher = gehoert.filter(s => st[s.id].t < heute).sort(nachTag);
  const falsch = frueher.filter(s => !st[s.id].r);
  const richtig = frueher.filter(s => st[s.id].r);
  const neu = alle.filter(s => !st[s.id]);
  const ausHeute = mische(gehoert.filter(s => st[s.id].t >= heute), zufall).sort((a, b) => st[a.id].r - st[b.id].r);
  const runde = [];
  const nimm = (liste, hoechstens = Infinity) => {
    for (const s of liste) {
      if (runde.length >= anzahl || hoechstens <= 0) return;
      if (!runde.includes(s)) { runde.push(s); hoechstens--; }
    }
  };
  nimm(falsch);
  nimm(neu, NEU_MAX);
  nimm(richtig);
  nimm(neu);
  nimm(ausHeute);
  return mische(runde, zufall);
}

export const jeVerstanden = s => !!(s?.e || s?.r);

// Neuer Stand nach einer Antwort (der alte bleibt unverändert).
export function merkeAntwort(stand, id, richtig, heute) {
  const alt = stand?.stuecke?.[id];
  return {
    tag: heute,
    heute: heuteGehoert(stand, heute) + 1,
    stuecke: { ...(stand?.stuecke || {}), [id]: { t: heute, r: richtig ? 1 : 0, e: richtig || jeVerstanden(alt) ? 1 : 0, n: (alt?.n || 0) + 1 } },
  };
}

// Stände von zwei Geräten zusammenführen: je Stück zählt die neuere Antwort.
export function vereineHoerStand(a, b) {
  if (!a || !b) return a || b || undefined;
  const stuecke = { ...a.stuecke };
  for (const [id, s] of Object.entries(b.stuecke || {})) {
    const x = stuecke[id];
    const neuer = !x || s.t > x.t || (s.t === x.t && s.n > x.n) ? s : x;
    stuecke[id] = { ...neuer, e: jeVerstanden(s) || jeVerstanden(x) ? 1 : 0 };
  }
  const tag = (a.tag || '') > (b.tag || '') ? a.tag : b.tag;
  const verschiedene = Object.values(stuecke).filter(s => s.t === tag).length;
  return { tag, heute: Math.max(heuteGehoert(a, tag), heuteGehoert(b, tag), verschiedene), stuecke };
}

// Antworten gemischt: [{ text, richtig }]
export const mischeAntworten = (stueck, zufall = Math.random) => mische(stueck.antworten.map((text, i) => ({ text, richtig: i === 0 })), zufall);

// Je Bereich: wie viele Stücke, wie viele EINMAL verstanden (wie „einmal Guru“ bei den Karten).
export function hoerUebersicht(stuecke, stand) {
  const st = stand?.stuecke || {}, aus = new Map();
  for (const s of stuecke) {
    const b = aus.get(s.bereich) || { bereich: s.bereich, gesamt: 0, verstanden: 0 };
    b.gesamt++;
    if (jeVerstanden(st[s.id])) b.verstanden++;
    aus.set(s.bereich, b);
  }
  return [...aus.values()].sort((a, b) => a.bereich - b.bereich);
}
