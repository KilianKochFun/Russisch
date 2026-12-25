// Bedeutungen, die mit Kilian einzeln festgelegt wurden. Sie gehen vor der
// automatischen Wahl in seed_mandarin.mjs. Nur eintragen, was er entschieden
// hat; die Texte kommen aus HanDeDict/CC-CEDICT (Zählwörter ausgeschrieben).
//
//   node --env-file=.env scripts/seed_mandarin.mjs --level 5 --abgleich             zeigt alt → neu
//   node --env-file=.env scripts/seed_mandarin.mjs --level 5 --abgleich --schreiben trägt es live ein

export const FESTGELEGT = {
  // 25.12.2026: „treffen“ gehört zu ㄓㄨㄥˋ, gelernt wird ㄓㄨㄥ
  'character:中': { de: 'Mitte, Zentrum, Mittelpunkt (S)', defs_de: ['Mitte, Zentrum, Mittelpunkt (S)', 'mittelmäßig (Adj)'] },
  // 25.12.2026: als Wort das Zählwort; das Zeichen 本 bleibt „Wurzel, Stamm“
  'word:本': { de: 'Zählwort für Bücher', defs_de: ['Zählwort für Bücher', 'Wurzel, Stamm, Stängel, Stiel (S, Bot)', 'Basis; Grundlage (S)'] },
  // Englisch aus dem CC-CEDICT-Eintrag [Tai2], passend zu ㄊㄞˊ und zum Deutschen
  'character:台': { meaning: 'Taiwan (abbr.)', defs: ['Taiwan (abbr.)'] },
};
