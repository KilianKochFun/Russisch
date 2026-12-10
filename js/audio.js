// Aussprache aus fertigen Aufnahmen im Supabase-Bucket `audio`
// (erzeugt mit scripts/audio_zh.js). Einmal geladen, liegt jede Datei im
// Cache `audio-v1` und spielt auch offline. Fehlt eine Aufnahme, spricht die
// Stimme des Geräts (Web Speech API, bevorzugt zh-TW) — still bleibt es nur,
// wenn das Gerät keine passende Stimme hat.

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
  if ('speechSynthesis' in globalThis) speechSynthesis.cancel();
}

async function spieleDatei(url, bisEnde, meiner) {
  const a = new Audio(url);
  aktuell = a;
  const ende = new Promise(r => { a.addEventListener('ended', r, { once: true }); a.addEventListener('pause', r, { once: true }); a.addEventListener('error', r, { once: true }); });
  try { await a.play(); } catch { return false; }
  if (meiner !== auftrag) return false;
  if (bisEnde) await ende;
  return true;
}

// ── Ersatz: Stimme des Geräts ────────────────────────────────────────────────
// getVoices() ist beim ersten Aufruf oft noch leer; dann kurz auf
// „voiceschanged“ warten.
function stimmen() {
  const jetzt = speechSynthesis.getVoices();
  if (jetzt.length) return Promise.resolve(jetzt);
  return new Promise(r => {
    const fertig = () => r(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', fertig, { once: true });
    setTimeout(fertig, 1200);
  });
}
const norm = l => l.replace('_', '-').toLowerCase();
async function geraeteStimme(sprache) {
  const alle = await stimmen();
  const s = norm(sprache), basis = s.split('-')[0];
  return alle.find(v => norm(v.lang) === s)
    || alle.find(v => norm(v.lang).startsWith(basis) && /tw|hant|臺|台/i.test(v.lang + v.name))
    || alle.find(v => norm(v.lang).startsWith(basis + '-'))
    || null;
}
async function sprichMitGeraet(text, sprache, bisEnde, meiner) {
  if (!('speechSynthesis' in globalThis)) { globalThis.dispatchEvent?.(new CustomEvent('ton-fehlt')); return false; }
  const v = await geraeteStimme(sprache);
  if (!v) { globalThis.dispatchEvent?.(new CustomEvent('ton-fehlt')); return false; }
  if (meiner !== auftrag) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = v; u.lang = v.lang; u.rate = 0.85;
  const ende = new Promise(r => { u.onend = u.onerror = () => r(); });
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
  if (bisEnde) await ende;
  return true;
}

// Gibt es eine Aussprache (Aufnahme oder Gerätestimme)? Für die 🔊-Knöpfe.
export const hatGeraeteStimme = async sprache => 'speechSynthesis' in globalThis && !!(await geraeteStimme(sprache));

// Gibt true zurück, sobald die Aufnahme läuft (bisEnde: sobald sie zu Ende
// ist), false, wenn es keine gibt oder sie nicht abspielt.
// `ton` ist ein Text oder { datei, text }: datei = eigene Aufnahme im Repo
// (CNS-Silbe, genau die gelernte Lesung), text = Ersatz, falls sie nicht lädt.
export async function spiele(ton, sprache, { bisEnde = false } = {}) {
  if (!ton || !sprache) return false;
  stopp();
  const meiner = auftrag;
  if (typeof ton === 'object') {
    if (ton.datei && await spieleDatei(ton.datei, bisEnde, meiner)) return true;
    if (meiner !== auftrag) return false;
    ton = ton.text;
    if (!ton) return false;
  }
  const text = ton;
  const p = pfad(sprache, text.trim());
  if (fehlt.has(p)) return sprichMitGeraet(text.trim(), sprache, bisEnde, meiner);
  let blob;
  try { blob = await lade(p); } catch { blob = null; }
  if (meiner !== auftrag) return false;
  if (!blob) return sprichMitGeraet(text.trim(), sprache, bisEnde, meiner);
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
