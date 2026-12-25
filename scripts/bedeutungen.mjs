// Bedeutungen, die mit Kilian einzeln festgelegt wurden. Sie gehen vor der
// automatischen Wahl in seed_mandarin.mjs. Nur eintragen, was er entschieden
// hat; die Texte kommen aus HanDeDict/CC-CEDICT (Zählwörter ausgeschrieben).
//
//   node --env-file=.env scripts/bedeutungen.mjs             zeigt alt → neu
//   node --env-file=.env scripts/bedeutungen.mjs --schreiben trägt sie live ein
//
// Geändert werden nur diese Karten, per id: Der Lernstand bleibt.

import { pathToFileURL } from 'node:url';

export const FESTGELEGT = {
  // 25.12.2026: „treffen“ gehört zu ㄓㄨㄥˋ, gelernt wird ㄓㄨㄥ
  'character:中': { de: 'Mitte, Zentrum, Mittelpunkt (S)', defs_de: ['Mitte, Zentrum, Mittelpunkt (S)', 'mittelmäßig (Adj)'] },
  // 25.12.2026: als Wort das Zählwort; das Zeichen 本 bleibt „Wurzel, Stamm“
  'word:本': { de: 'Zählwort für Bücher', defs_de: ['Zählwort für Bücher', 'Wurzel, Stamm, Stängel, Stiel (S, Bot)', 'Basis; Grundlage (S)'] },
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const SUPA = 'https://qqvmovinqupunbsexiev.supabase.co';
  const KEY = process.env.SUPABASE_SECRET_KEY;
  if (!KEY) { console.error('SUPABASE_SECRET_KEY fehlt (mit --env-file=.env starten).'); process.exit(1); }
  const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation' };
  const db = async (pfad, opt = {}) => {
    const r = await fetch(`${SUPA}/rest/v1/${pfad}`, { ...opt, headers });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    return r.json();
  };
  const schreiben = process.argv.includes('--schreiben');
  for (const [key, neu] of Object.entries(FESTGELEGT)) {
    const [typ, zeichen] = key.split(':');
    const zeilen = await db(`vocab_items?language=eq.chinese-tw&item_type=eq.${typ}&data->>zeichen=eq.${encodeURIComponent(zeichen)}&select=id,data`);
    if (zeilen.length !== 1) { console.error(`${key}: ${zeilen.length} Karten gefunden, übersprungen`); process.exitCode = 1; continue; }
    const [{ id, data }] = zeilen;
    if (Object.entries(neu).every(([k, v]) => JSON.stringify(data[k]) === JSON.stringify(v))) { console.log(`${key}: schon eingetragen`); continue; }
    if (schreiben) {
      const [r] = await db(`vocab_items?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ data: { ...data, ...neu } }) });
      if (r?.id !== id) throw new Error(`${key}: nicht gespeichert`);
    }
    console.log(`${key}: ${data.de} → ${neu.de}${schreiben ? '  ✓' : '  (nur Vorschau)'}`);
  }
}
