// Welche Sprachen es gibt und wie aus einer Zeile von `vocab_items` ein Lern-Item wird.
//
// Ein Item hat: key (stabil, unabhängig von der Datenbank-ID), typ, level,
// fragen ('bedeutung' und/oder 'lesung'), voraus (keys, die erst bestanden sein
// müssen) und die Rohdaten. Die Logik in srs.js, freischalten.js und
// sitzung.js kennt keine Sprache — alles Sprachspezifische steht hier.

export const SPRACHEN = {
  'chinese-tw': {
    name: 'Mandarin (Taiwan)',
    kurz: '中文',
    audio: 'zh-TW',
    // Wie bei WaniKani zählen für den Level-Aufstieg nur die Zeichen.
    levelTyp: 'character',
    // Zhuyin ist kein Lernstoff: Kilian kann es lesen. Alle Lesungen werden
    // in Zhuyin angezeigt; Pinyin wird nur als Eingabe angenommen.
    typen: {
      component: { titel: 'Baustein', mehrzahl: 'Bausteine', nativ: '部件', fragen: ['bedeutung'] },
      character: { titel: 'Zeichen',  mehrzahl: 'Zeichen',   nativ: '字',   fragen: ['bedeutung', 'lesung'] },
      word:      { titel: 'Wort',     mehrzahl: 'Wörter',    nativ: '詞',   fragen: ['bedeutung', 'lesung'] },
      // Sätze aus den Gesprächen: werden über den Gespräche-Bildschirm gelernt
      // (nicht in den normalen Lektionen), laufen dann im selben SRS mit.
      // Nur Bedeutung, selbst bewertet — eine getippte Übersetzung ließe sich
      // nicht verlässlich prüfen.
      satz:      { titel: 'Satz',     mehrzahl: 'Sätze',     nativ: '句子', fragen: ['bedeutung'], ohneLevel: true, eigeneLektionen: true, selbstBewerten: true },
    },
  },
  kurdish: {
    name: 'Kurdisch (Kurmancî)',
    kurz: 'Kurdî',
    audio: null,
    // Kurdisch hat keine Bausteine; ein Level ist geschafft, wenn 90 % seiner
    // Wörter sitzen.
    levelTyp: 'kuwort',
    typen: {
      alfabe: { titel: 'Buchstabe', mehrzahl: 'Buchstaben', nativ: 'tîp', fragen: ['lesung'], ohneLevel: true },
      kuwort: { titel: 'Wort',      mehrzahl: 'Wörter',     nativ: 'peyv', fragen: ['bedeutung'] },
    },
  },
};

export const FRAGE_TITEL = { bedeutung: 'Bedeutung', lesung: 'Lesung' };

// Typname mit dem Wort der Sprache davor: „字 Zeichen“, „peyv Wörter“.
export function typName(lang, typ, mehrzahl = false) {
  const t = SPRACHEN[lang].typen[typ];
  return `${t.nativ ? t.nativ + ' ' : ''}${mehrzahl ? t.mehrzahl : t.titel}`;
}

// Stabiler Schlüssel je Item. Kurdische Wörter über ihre id, weil dasselbe
// Wort mehrmals vorkommt (ew, jin, mêr, roj).
export function itemKey(typ, d) {
  switch (typ) {
    case 'alfabe': return 'alfabe:' + d.form;
    case 'kuwort': return 'kuwort:' + (d.id || d.wort);
    case 'satz':   return 'satz:' + d.zh;
    default:       return typ + ':' + d.zeichen;
  }
}

// Was auf der Vorderseite steht.
export function anzeige(item) {
  const d = item.d;
  return d.zeichen || d.zh || d.wort || d.form || '?';
}

// Zeilen aus vocab_items → Items mit Voraussetzungen.
export function baueItems(lang, zeilen) {
  const typen = SPRACHEN[lang].typen;
  const items = [];
  for (const z of zeilen) {
    const t = typen[z.item_type];
    if (!t) continue;
    items.push({
      key: itemKey(z.item_type, z.data),
      typ: z.item_type,
      level: z.level,
      position: z.position,
      fragen: t.fragen,
      ohneLevel: !!t.ohneLevel,
      eigeneLektionen: !!t.eigeneLektionen,
      selbstBewerten: !!t.selbstBewerten,
      voraus: [],
      d: z.data,
    });
  }
  const nachKey = new Map(items.map(i => [i.key, i]));

  if (lang === 'chinese-tw') {
    for (const it of items) {
      if (it.typ === 'character') {
        // Ein Zeichen braucht seine Bausteine. Hat es keine Zerlegung (一, 人 …),
        // ist es selbst sein Baustein — wie bei WaniKani, wo 一 als Kanji erst
        // kommt, wenn das Radikal 一 sitzt.
        const teile = (it.d.zerlegung || []).map(t => t.z);
        const quellen = teile.length ? teile : [it.d.zeichen];
        for (const z of quellen) {
          const k = nachKey.has('component:' + z) ? 'component:' + z
                  : (z !== it.d.zeichen && nachKey.has('character:' + z)) ? 'character:' + z
                  : null;
          if (k && !it.voraus.includes(k)) it.voraus.push(k);
        }
      } else if (it.typ === 'word') {
        // Ein Wort braucht jedes seiner Zeichen.
        for (const z of new Set(it.d.zeichen)) {
          if (nachKey.has('character:' + z)) it.voraus.push('character:' + z);
        }
      }
    }
  }
  return items;
}
