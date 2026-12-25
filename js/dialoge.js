// Gespräche als Chat — die reine Logik (ohne Browser, getestet in
// tests/logik.test.mjs). Daten: data/mandarin/dialoge.json.
//
// Ein Bereich (z. B. Convenience Store) besteht aus Szenen (Reinkommen,
// Bezahlen …), jede mit mehreren Varianten. Ein Gespräch nimmt einen
// zufälligen Weg durch den „ablauf“: Die Reihenfolge bleibt logisch, die
// Varianten, optionale Szenen und Rückfragen wechseln — damit man es nicht
// gleich auswendig kann (Kilian, 13.12.2026).
//
// Zeile: { wer: 'andere' | 'du' | 'info', zh, py, de, szene }.

import { zhuyinAusPinyin } from './zhuyin.js';

function mische(liste, zufall) {
  const a = [...liste];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(zufall() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const waehle = (liste, zufall) => liste[Math.floor(zufall() * liste.length)];

// Zeilen einer Variante; {ref} wird aus dem Gemerkten eingesetzt (fehlt es,
// fällt die Zeile weg — z. B. kein Gesamtpreis, wenn man nach dem Preis fragt).
function zeilenVon(variante, merke, szene) {
  const aus = [];
  for (const z of variante.zeilen) {
    if (z.ref) { if (merke[z.ref]) aus.push({ ...merke[z.ref], szene }); }
    else aus.push({ ...z, szene });
  }
  return aus;
}

// Ein ganzes Gespräch: zufälliger Weg durch den Ablauf eines Bereichs.
export function erzeugeGespraech(bereich, zufall = Math.random) {
  const szene = id => bereich.szenen.find(s => s.id === id);
  const merkmale = new Set();
  const merke = {};
  const zeilen = [];
  const passt = s => !s.braucht || merkmale.has(s.braucht);
  const nimm = s => {
    const v = waehle(s.varianten, zufall);
    for (const m of v.setzt || []) merkmale.add(m);
    Object.assign(merke, v.merke || {});
    zeilen.push(...zeilenVon(v, merke, s.id));
  };
  for (const schritt of bereich.ablauf) {
    if (schritt.szene) {
      const s = szene(schritt.szene);
      if (!passt(s)) continue;
      if (schritt.chance != null && zufall() >= schritt.chance) continue;
      nimm(s);
    } else if (schritt.auswahl) {
      const moeglich = mische(schritt.auswahl.map(szene).filter(passt), zufall);
      if (!moeglich.length) continue;
      const min = Math.min(schritt.min ?? 1, moeglich.length);
      const max = Math.min(schritt.max ?? moeglich.length, moeglich.length);
      moeglich.slice(0, min + Math.floor(zufall() * (max - min + 1))).forEach(nimm);
    }
  }
  return zeilen;
}

// Eine Szene einzeln üben: alle ihre Varianten in zufälliger Reihenfolge,
// getrennt durch eine Info-Zeile. Gemerktes (Preis) aus einer zufälligen
// Variante des Bereichs.
export function szenenUebung(bereich, id, zufall = Math.random) {
  const s = bereich.szenen.find(x => x.id === id);
  const merkeListe = bereich.szenen.flatMap(x => x.varianten.map(v => v.merke).filter(Boolean));
  const varianten = mische(s.varianten, zufall);
  return varianten.flatMap((v, i) => [
    { wer: 'info', de: `${s.titel} · ${i + 1} von ${varianten.length}`, szene: s.id, trenner: true },
    ...zeilenVon(v, waehle(merkeListe, zufall) || {}, s.id),
  ]);
}

// Alle Sätze eines Bereichs (für Aufnahmen und Prüfung).
export function alleSaetze(bereich) {
  const s = [];
  for (const sz of bereich.szenen) for (const v of sz.varianten) {
    for (const z of v.zeilen) if (z.zh) s.push(z);
    for (const z of Object.values(v.merke || {})) if (z.zh) s.push(z);
  }
  return s;
}

// Schema-Blatt eines Bereichs (Satzmuster, Wörter, Kontext): die Beispiele
// sind Sätze aus den Szenen — hier mit Pinyin und Deutsch nachgeschlagen.
export function schemaBeispiele(b, muster) {
  const saetze = new Map(alleSaetze(b).map(z => [z.zh, z]));
  return (muster.beispiele || []).map(zh => saetze.get(zh)).filter(Boolean);
}

const silbenFehler = z => {
  const hanzi = [...z.zh].filter(c => /\p{Script=Han}/u.test(c)).length;
  const silben = z.py.split(' ').filter(t => /^[a-zü:]+[1-5]$/.test(t)).length;
  if (hanzi !== silben) return `„${z.zh}“: ${hanzi} Zeichen, aber ${silben} Silben`;
  try { zhuyinAusPinyin(z.py); } catch (err) { return `„${z.zh}“: ${err.message}`; }
  return null;
};

// Prüft einen Bereich; gibt eine Liste von Fehlern zurück (leer = gut).
export function pruefeBereich(b) {
  const fehler = [];
  if (b.schema) {
    const saetze = new Set(alleSaetze(b).map(z => z.zh));
    for (const m of b.schema.muster || []) {
      if (!m.zh || !m.py || !m.de) { fehler.push(`Muster „${m.zh}“: zh, py oder de fehlt`); continue; }
      const f = silbenFehler(m); if (f) fehler.push('Muster ' + f);
      for (const bsp of m.beispiele || []) if (!saetze.has(bsp)) fehler.push(`Muster „${m.zh}“: Beispiel „${bsp}“ kommt in keiner Szene vor`);
    }
    for (const w of b.schema.woerter || []) {
      if (!w.zh || !w.py || !w.de) { fehler.push(`Wort „${w.zh}“: zh, py oder de fehlt`); continue; }
      const f = silbenFehler(w); if (f) fehler.push('Wort ' + f);
    }
  }
  const ids = new Set(b.szenen.map(s => s.id));
  const merkmale = new Set(b.szenen.flatMap(s => s.varianten.flatMap(v => v.setzt || [])));
  const refs = new Set(b.szenen.flatMap(s => s.varianten.flatMap(v => Object.keys(v.merke || {}))));
  for (const schritt of b.ablauf) {
    for (const id of schritt.szene ? [schritt.szene] : schritt.auswahl || []) if (!ids.has(id)) fehler.push(`Ablauf: Szene „${id}“ fehlt`);
  }
  for (const s of b.szenen) {
    if (!s.varianten?.length) fehler.push(`${s.id}: keine Varianten`);
    if (s.braucht && !merkmale.has(s.braucht)) fehler.push(`${s.id}: braucht „${s.braucht}“, das nie gesetzt wird`);
    for (const v of s.varianten || []) for (const z of v.zeilen) {
      if (z.ref) { if (!refs.has(z.ref)) fehler.push(`${s.id}: ref „${z.ref}“ wird nirgends gemerkt`); }
      else if (z.wer === 'info') { if (!z.de) fehler.push(`${s.id}: Info ohne Text`); }
      else if (z.wer !== 'du' && z.wer !== 'andere') fehler.push(`${s.id}: unbekanntes wer „${z.wer}“`);
    }
  }
  for (const z of alleSaetze(b)) {
    if (!z.py || !z.de) { fehler.push(`„${z.zh}“: Pinyin oder Deutsch fehlt`); continue; }
    const f = silbenFehler(z); if (f) fehler.push(f);
  }
  return fehler;
}

// Wie eine Zeile aufgedeckt wird, Schritt für Schritt (Kilian, 13.12.2026):
// - andere, „Ton zuerst“: erst nur hören → Mandarin → Deutsch
// - andere, „Text zuerst“: Mandarin mit Ton → Deutsch
// - du: erst Deutsch (was du sagen willst) → Mandarin mit Ton
// - info: steht einfach da
export function stufen(zeile, reihenfolge) {
  if (zeile.wer === 'info') return [];
  if (zeile.wer === 'du') return ['de', 'zh'];
  return reihenfolge === 'ton' ? ['ton', 'zh', 'de'] : ['zh', 'de'];
}

// ── Lernpfad der Gespräche (Kilian, 13.12.2026) ──────────────────────────────
// Ein Level ist ein Bereich (nr). Darin erst die Muster, dann die Wörter (beides
// Karten mit SRS), dann der Dialog (ohne SRS). Die nächste Stufe wird frei,
// wenn ⌈90 %⌉ der vorigen EINMAL Guru waren (wie der Level-Aufstieg der
// Zeichen). Ein Level ist geschafft nach 3 ganzen Gesprächen, in denen man
// mindestens 80 % der eigenen Zeilen wusste; dann wird das nächste frei.
// `erfolge`: { [nr]: Anzahl geschaffter Gespräche } (Einstellungen, synchron).

export const ERFOLGE_NOETIG = 3;
export const QUOTE_NOETIG = 0.8;
export const ANTEIL_GURU = 0.9;

export const gespraechGeschafft = (gewusst, bewertet) => bewertet > 0 && gewusst / bewertet >= QUOTE_NOETIG;

export function lernpfad(bereiche, items, stand, erfolge = {}) {
  const sortiert = [...bereiche].sort((a, b) => a.nr - b.nr);
  const aktuell = sortiert.find(b => (erfolge[b.nr] || 0) < ERFOLGE_NOETIG)?.nr ?? Infinity;
  return sortiert.map(b => {
    const stufe = typ => {
      const liste = items.filter(i => i.typ === typ && i.d.bereich === b.nr).sort((x, y) => x.position - y.position);
      const guru = liste.filter(i => stand.get(i.key)?.passed_at != null).length;
      const noetig = Math.ceil(liste.length * ANTEIL_GURU);
      return { gesamt: liste.length, guru, noetig, fertig: guru >= noetig, neu: liste.filter(i => stand.get(i.key)?.started_at == null) };
    };
    const muster = stufe('muster'), woerter = stufe('gwort');
    const frei = b.nr <= aktuell;
    const erfolg = erfolge[b.nr] || 0;
    return {
      nr: b.nr, titel: b.titel, frei, aktuell: b.nr === aktuell,
      geschafft: erfolg >= ERFOLGE_NOETIG, erfolge: Math.min(erfolg, ERFOLGE_NOETIG),
      muster, woerter,
      woerterFrei: frei && muster.fertig,
      dialogFrei: frei && muster.fertig && woerter.fertig,
    };
  });
}

// Offene Lektionen im Bereich Gespräche: je freiem Level erst die Muster, dann
// (sobald frei) die Wörter.
export function offeneLektionen(pfad) {
  return pfad.filter(p => p.frei).flatMap(p => [...p.muster.neu, ...(p.woerterFrei ? p.woerter.neu : [])]);
}

// Das Level, an dem man gerade ist; sind alle geschafft, das letzte.
export const aktuellesLevel = pfad => pfad.find(p => p.aktuell)?.nr ?? pfad.at(-1)?.nr ?? 1;

// Ist eine Gesprächskarte schon frei? Und wenn nicht, warum (Text für das
// Item-Fenster) — null heißt frei.
export function gespraechSperre(pfad, item) {
  const p = pfad.find(x => x.nr === item.d.bereich);
  if (!p) return null;
  if (!p.frei) return `kommt mit Level ${p.nr} (${p.titel}).`;
  if (item.typ === 'gwort' && !p.woerterFrei) {
    const n = p.muster.noetig - p.muster.guru;
    return `kommt nach den Mustern, noch ${n} auf Guru.`;
  }
  return null;
}

// Alle Dialoge eines Levels zum Durchlesen: jede Szene in der Reihenfolge des
// Ablaufs, jede Variante ganz. Wo eine Variante etwas Gemerktes einsetzt (den
// Preis zum Gekauften), steht das erste Beispiel, markiert mit `beispiel`.
export function leseSzenen(bereich) {
  const ids = bereich.ablauf.flatMap(s => s.szene ? [s.szene] : s.auswahl || []);
  const reihe = [...new Set([...ids, ...bereich.szenen.map(s => s.id)])];
  const merke = {};
  for (const s of bereich.szenen) for (const v of s.varianten) {
    for (const [k, z] of Object.entries(v.merke || {})) merke[k] ??= z;
  }
  return reihe.map(id => bereich.szenen.find(s => s.id === id)).filter(Boolean).map(s => ({
    id: s.id, titel: s.titel,
    varianten: s.varianten.map(v => v.zeilen
      .map(z => z.ref ? (merke[z.ref] ? { ...merke[z.ref], beispiel: true } : null) : z)
      .filter(Boolean)),
  }));
}

// Was die Aufnahme eines Satzmusters sagt: genau das, was im Muster steht —
// die Lücke wird zur kurzen Pause, nichts vom Beispiel dazu (Kilian,
// 13.12.2026). „你會說＿嗎？“ → „你會說，嗎？“, „不好意思，＿“ → „不好意思“,
// „A還是B？“ → „還是？“.
export function musterTon(zh) {
  return zh.replace(/[A-Za-z]+/g, '＿').replace(/＿/g, '，')
    .replace(/^[，\s]+/, '')
    .replace(/[，\s]+([。？！]?)$/, '$1')
    .replace(/，{2,}/g, '，');
}

// Wonach die Aufnahme eines Musters heißt: bleibt nur EIN Zeichen übrig
// („＿位。“, „＿呢？“), über sein Bopomofo (Google spricht dann genau diese
// Lesung, wie bei den Einzelzeichen), sonst der Text von musterTon().
export function musterTonSchluessel(zh, zhuyin) {
  const t = musterTon(zh);
  const han = [...t].filter(c => /\p{Script=Han}/u.test(c)).length;
  return han === 1 ? zhuyin.replace(/＿/g, '').trim() : t;
}
