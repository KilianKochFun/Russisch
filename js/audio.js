// Aussprache aus fertigen Aufnahmen im Supabase-Bucket `audio`
// (erzeugt mit scripts/audio_zh.js). Einmal geladen, liegt jede Datei im
// Cache `audio-v1` und spielt auch offline. Fehlt eine Aufnahme, bleibt es still.

import { supabase } from './supabase.js';

const CACHE = 'audio-v1';
const fehlt = new Set();
let aktuell = null;
let auftrag = 0;

// Muss mit audioPfad() in scripts/audio_zh.js übereinstimmen.
function pfad(sprache, text) {
  return `${sprache}/${[...text].map(c => c.codePointAt(0).toString(16)).join('-')}.mp3`;
}

async function lade(p) {
  const schluessel = new Request('audio-cache/' + p);
  const cache = await caches.open(CACHE).catch(() => null);
  const treffer = await cache?.match(schluessel);
  if (treffer) return treffer.blob();
  const { data, error } = await supabase.storage.from('audio').download(p);
  if (error || !data) { fehlt.add(p); return null; }
  cache?.put(schluessel, new Response(data, { headers: { 'Content-Type': 'audio/mpeg' } }));
  return data;
}

export function stopp() {
  auftrag++;
  if (aktuell) { aktuell.pause(); aktuell = null; }
}

// Gibt true zurück, sobald die Aufnahme läuft (bisEnde: sobald sie zu Ende
// ist), false, wenn es keine gibt oder sie nicht abspielt.
export async function spiele(text, sprache, { bisEnde = false } = {}) {
  if (!text || !sprache) return false;
  stopp();
  const meiner = auftrag;
  const p = pfad(sprache, text.trim());
  if (fehlt.has(p)) return false;
  let blob;
  try { blob = await lade(p); } catch { return false; }
  if (!blob || meiner !== auftrag) return false;
  const url = URL.createObjectURL(blob);
  const a = new Audio(url);
  aktuell = a;
  const ende = new Promise(r => {
    a.addEventListener('ended', r, { once: true });
    a.addEventListener('pause', r, { once: true });   // stopp() beendet auch
  }).then(() => URL.revokeObjectURL(url));
  try { await a.play(); } catch { URL.revokeObjectURL(url); return false; }
  if (bisEnde) await ende;
  return true;
}
