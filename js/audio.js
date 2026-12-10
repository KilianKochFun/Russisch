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

// Läuft für eine Datei schon ein Download (z. B. vom Vorladen), denselben
// abwarten statt doppelt zu laden.
const imFlug = new Map();
function lade(p) {
  if (!imFlug.has(p)) imFlug.set(p, ladeEcht(p).finally(() => imFlug.delete(p)));
  return imFlug.get(p);
}

// ── Vorladen im Hintergrund ──────────────────────────────────────────────────
// Lädt Aufnahmen schon in den Cache, bevor man 🔊 drückt (höchstens 3 zugleich,
// in der übergebenen Reihenfolge). Was schon da ist, wird übersprungen.
const vorladeSchlange = [];
const schonVorgemerkt = new Set();
let vorladeAktiv = 0;
export function vorladen(liste, sprache) {
  if (!sprache || typeof caches === 'undefined') return;
  for (const ton of liste || []) {
    const text = typeof ton === 'object' ? (ton?.schluessel || ton?.text) : ton;
    if (!text) continue;
    const p = pfad(sprache, String(text).trim());
    if (schonVorgemerkt.has(p) || fehlt.has(p)) continue;
    schonVorgemerkt.add(p);
    vorladeSchlange.push(p);
  }
  pumpe();
}
function pumpe() {
  while (vorladeAktiv < 3 && vorladeSchlange.length) {
    const p = vorladeSchlange.shift();
    vorladeAktiv++;
    lade(p).catch(() => {}).finally(() => { vorladeAktiv--; pumpe(); });
  }
}

async function ladeEcht(p) {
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
  status(false);
  if (bisEnde) await ende;
  return true;
}

// Gibt es eine Aussprache (Aufnahme oder Gerätestimme)? Für die 🔊-Knöpfe.
export const hatGeraeteStimme = async sprache => 'speechSynthesis' in globalThis && !!(await geraeteStimme(sprache));

// Gibt true zurück, sobald die Aufnahme läuft (bisEnde: sobald sie zu Ende
// ist), false, wenn es keine gibt oder sie nicht abspielt.
// `ton` ist ein Text oder { schluessel, text }: schluessel = wonach die Aufnahme
// heißt (bei Einzelzeichen das Bopomofo der gelernten Lesung, z. B. „ㄇㄚˊ“ für
// 麼 — Google spricht so genau diese Lesung), text = was die Gerätestimme im
// Notfall vorliest.
// Lädt eine Aufnahme, meldet das (für den Ladekreis im 🔊-Knopf): 'ton-status'
// mit { laedt: true, text } beim Start und { laedt: false } sobald es spielt
// oder nichts spielen kann.
const status = (laedt, text = '') => globalThis.dispatchEvent?.(new CustomEvent('ton-status', { detail: { laedt, text } }));

export async function spiele(ton, sprache, opt = {}) {
  const text = typeof ton === 'object' ? (ton?.schluessel || ton?.text) : ton;
  if (!ton || !sprache || !text) return false;
  status(true, text);
  try { return await spieleIntern(ton, sprache, opt); } finally { status(false); }
}

async function spieleIntern(ton, sprache, { bisEnde = false } = {}) {
  stopp();
  const meiner = auftrag;
  const text = typeof ton === 'object' ? (ton.schluessel || ton.text) : ton;
  const ersatz = String((typeof ton === 'object' ? ton.text : ton) || text).trim();
  const p = pfad(sprache, text.trim());
  if (fehlt.has(p)) return sprichMitGeraet(ersatz, sprache, bisEnde, meiner);
  let blob;
  try { blob = await lade(p); } catch { blob = null; }
  if (meiner !== auftrag) return false;
  if (!blob) return sprichMitGeraet(ersatz, sprache, bisEnde, meiner);
  const url = URL.createObjectURL(blob);
  const a = new Audio(url);
  aktuell = a;
  const ende = new Promise(r => {
    a.addEventListener('ended', r, { once: true });
    a.addEventListener('pause', r, { once: true });   // stopp() beendet auch
  }).then(() => URL.revokeObjectURL(url));
  try { await a.play(); } catch { URL.revokeObjectURL(url); return false; }
  status(false);
  if (bisEnde) await ende;
  return true;
}
