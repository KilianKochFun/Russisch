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
    // Zwei getrennte Bereiche mit eigenem Level, eigenen Lektionen,
    // Wiederholungen und eigener Statistik (Kilian, 25.12.2026). Die Daten
    // liegen zusammen und unterscheiden sich nur im Typ.
    bereiche: {
      vokabeln:   { titel: 'Vokabeln',  nativ: '字詞', typen: ['component', 'character', 'word'] },
      gespraeche: { titel: 'Gespräche', nativ: '對話', typen: ['muster', 'gwort'] },
    },
    // Zhuyin ist kein Lernstoff: Kilian kann es lesen. Alle Lesungen werden
    // in Zhuyin angezeigt; Pinyin wird nur als Eingabe angenommen.
    typen: {
      component: { titel: 'Baustein', mehrzahl: 'Bausteine', nativ: '部件', fragen: ['bedeutung'] },
      character: { titel: 'Zeichen',  mehrzahl: 'Zeichen',   nativ: '字',   fragen: ['bedeutung', 'lesung'] },
      word:      { titel: 'Wort',     mehrzahl: 'Wörter',    nativ: '詞',   fragen: ['bedeutung', 'lesung'] },
      // Gespräche (eigener Lernpfad, Level = Bereich, js/gespraeche.js):
      // Satzmuster und Wörter je Situation, mit eigenen Lektionen und
      // Wiederholungen. Auf der Karte vorn Deutsch, gefragt ist das Mandarin,
      // selbst bewertet.
      muster:    { titel: 'Muster',   mehrzahl: 'Muster',    nativ: '句型', fragen: ['bedeutung'], ohneLevel: true, eigeneLektionen: true, selbstBewerten: true },
      gwort:     { titel: 'Gesprächswort', mehrzahl: 'Gesprächswörter', nativ: '生詞', fragen: ['bedeutung'], ohneLevel: true, eigeneLektionen: true, selbstBewerten: true },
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

// Typen eines Bereichs; ohne Bereich (Kurdisch, „Alle Wiederholungen“) alle.
export function typenVon(lang, bereich = null) {
  const s = SPRACHEN[lang];
  return bereich ? s.bereiche[bereich].typen : Object.keys(s.typen);
}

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
    case 'muster': return 'muster:' + d.zh;
    case 'gwort':  return 'gwort:' + d.zh;
    case 'component': return 'component:' + (d.key || d.zeichen);   // CNS-Bausteine ohne Zeichen: 'cns49'
    default:       return typ + ':' + d.zeichen;
  }
}

// Was auf der Vorderseite steht (als Text; Bausteine ohne Zeichen: ihr Name).
export function anzeige(item) {
  const d = item.d;
  return d.zeichen || d.zh || d.wort || d.form || d.name || '?';
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Dasselbe als HTML: Bausteine ohne eigenes Unicode-Zeichen kommen als Bild der
// Taiwan-Norm-Form (CNS11643 全字庫, bilder/bausteine/<id>.png).
export function anzeigeHtml(item) {
  const d = item.d;
  return d.bild && !d.zeichen ? `<img class="bstn" src="${esc(d.bild)}" alt="${esc(d.name || '')}">` : esc(anzeige(item));
}

// Schriftgröße auf der Karte: lateinisch kleiner, lange Wörter kleiner.
export function zeichenKlasse(item) {
  if (item.typ === 'muster') return 'satz';
  if (item.d.bild && !item.d.zeichen) return '';
  const text = anzeige(item);
  return /^[\p{Script=Latin}\s\/\-]+$/u.test(text) ? 'latein' : [...text].length > 2 ? 'lang' : '';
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
        // Neue Daten (scripts/seed_mandarin.mjs) nennen den Schlüssel direkt.
        if ((it.d.zerlegung || []).some(t => t.key)) {
          for (const t of it.d.zerlegung) if (t.key && nachKey.has(t.key) && !it.voraus.includes(t.key)) it.voraus.push(t.key);
          continue;
        }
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
