// Alles, was mit Supabase redet: Inhalte, Lernstand, Level, Einstellungen.
//
// Lernstand wird sofort lokal gespeichert und in einer Warteschlange
// (localStorage) an Supabase geschickt. Ohne Netz bleibt sie liegen und geht
// beim nächsten Mal raus. Zeitstempel sind in der App Millisekunden, in der
// Datenbank timestamptz.

import { supabase } from './supabase.js';
import { baueItems } from './sprachen.js';
import { itemMap } from './statistik.js';
import { vereineHoerStand, baueStuecke } from './hoerlogik.js';
import { vereineErfolge } from './dialoge.js';
import { verteileSaetze } from './saetze.js';

let nutzer = null;                       // { id, email }
export function setzeNutzer(u) { nutzer = u; }
export function aktuellerNutzer() { return nutzer; }

const ls = {
  lies(k, sonst) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : sonst; } catch { return sonst; } },
  schreib(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

const ms = t => (t == null ? null : Date.parse(t));
const iso = t => (t == null ? null : new Date(t).toISOString());

// ── Inhalte ──────────────────────────────────────────────────────────────────

// Alle Zeilen einer Sprache aus vocab_items: Karten, Beispielsätze, Gespräche, Hörübungen.
// Werden nur einmal geholt und für unterwegs lokal behalten.
const zeilenLauf = {};
function ladeZeilen(lang) {
  return (zeilenLauf[lang] ||= holeZeilen(lang).catch(e => { delete zeilenLauf[lang]; throw e; }));
}

async function holeZeilen(lang) {
  let zeilen = [];
  try {
    for (let von = 0; ; von += 1000) {
      const { data, error } = await supabase.from('vocab_items')
        .select('item_type, level, position, data')
        .eq('language', lang)
        .order('level').order('item_type').order('position')
        .range(von, von + 999);
      if (error) throw error;
      zeilen.push(...data);
      if (data.length < 1000) break;
    }
    ls.schreib('items:' + lang, zeilen);
  } catch (e) {
    zeilen = ls.lies('items:' + lang, null);
    if (!zeilen) throw new Error('Inhalte nicht geladen: ' + (e.message || e));
  }
  return zeilen;
}

const itemCache = {};
export async function ladeItems(lang) {
  const zeilen = await ladeZeilen(lang);
  return (itemCache[lang] ||= verteileSaetze(baueItems(lang, zeilen), zeilen.filter(z => z.item_type === 'beispielsatz').map(z => z.data)));
}

// Gespräche (je Level eine Zeile 'dialog') und Hörübungen ('hoeren'). Gepflegt
// werden sie mit scripts/inhalte.mjs.
export async function ladeGespraeche(lang) {
  const zeilen = await ladeZeilen(lang);
  const nur = typ => zeilen.filter(z => z.item_type === typ).map(z => z.data);
  const szenen = nur('dialog');
  // Lokale Kopie von vor dem Umzug, ohne Gespräche: beim nächsten Versuch neu holen.
  if (!szenen.length) delete zeilenLauf[lang];
  return { szenen, stuecke: baueStuecke(nur('hoeren'), szenen) };
}

// ── Lernstand ────────────────────────────────────────────────────────────────

const standSchluessel = lang => `stand:${nutzer.id}:${lang}`;

function ausZeile(z) {
  return {
    srs: z.srs,
    started_at: ms(z.started_at), passed_at: ms(z.passed_at),
    burned_at: ms(z.burned_at), available_at: ms(z.available_at),
  };
}

export async function ladeStand(lang) {
  let stand;
  try {
    const zeilen = [];
    for (let von = 0; ; von += 1000) {
      const { data, error } = await supabase.from('lernstand')
        .select('item_key, srs, started_at, passed_at, burned_at, available_at')
        .eq('lang', lang).eq('user_id', nutzer.id).order('item_key')
        .range(von, von + 999);
      if (error) throw error;
      zeilen.push(...data);
      if (data.length < 1000) break;
    }
    stand = new Map(zeilen.map(z => [z.item_key, ausZeile(z)]));
  } catch (e) {
    const lokal = ls.lies(standSchluessel(lang), null);
    if (!lokal) throw new Error('Lernstand nicht geladen: ' + (e.message || e));
    stand = new Map(lokal);
  }
  // Was noch in der Warteschlange steht, ist neuer als der Server.
  for (const w of ls.lies('warteschlange', [])) {
    if (w.tabelle === 'lernstand' && w.zeile.lang === lang && w.zeile.user_id === nutzer.id) {
      stand.set(w.zeile.item_key, ausZeile(w.zeile));
    }
  }
  ls.schreib(standSchluessel(lang), [...stand]);
  return stand;
}

export function speichereZustand(lang, stand, key, zustand) {
  stand.set(key, zustand);
  ls.schreib(standSchluessel(lang), [...stand]);
  einreihen('lernstand', {
    user_id: nutzer.id, lang, item_key: key, srs: zustand.srs,
    started_at: iso(zustand.started_at), passed_at: iso(zustand.passed_at),
    burned_at: iso(zustand.burned_at), available_at: iso(zustand.available_at),
    updated_at: new Date().toISOString(),
  });
}

// ── Antwort-Protokoll und Statistik ──────────────────────────────────────────

// Eine beantwortete Frage einer Wiederholung festhalten. Gibt die Zeile zurück;
// nach „Zurück“ kommt die neue Antwort mit `vorher` und überschreibt dieselbe
// Zeile (gleiche id), statt eine zweite anzulegen.
export function protokolliere(lang, itemKey, frage, richtig, vorher = null) {
  const zeile = {
    id: vorher?.id || crypto.randomUUID(), user_id: nutzer.id, lang, item_key: itemKey, frage, richtig,
    zeit: vorher?.zeit || new Date().toISOString(),
  };
  einreihen('antworten', zeile);
  return zeile;
}

// Für die Widgets: Antworten je Tag (Ortszeit) und Typ, und je Item. Welche
// Typen zählen, entscheidet der Bereich (tageMap in statistik.js).
export async function ladeStatistik(lang) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [tage, items] = await Promise.all([
    supabase.rpc('antwort_tage_typ', { p_lang: lang, p_tz: tz }),
    supabase.rpc('antwort_items', { p_lang: lang }),
  ]);
  if (tage.error) throw tage.error;
  if (items.error) throw items.error;
  return { tageZeilen: tage.data, items: itemMap(items.data) };
}

// ── Notizen und Verlauf eines Items ──────────────────────────────────────────

// Eigene Eselsbrücken je Item → Map key → { bedeutung, lesung }
export async function ladeNotizen(lang) {
  const lokal = ls.lies(`notizen:${nutzer.id}:${lang}`, []);
  try {
    const { data, error } = await supabase.from('notizen').select('item_key, bedeutung, lesung')
      .eq('user_id', nutzer.id).eq('lang', lang);
    if (error) throw error;
    const m = new Map(data.map(z => [z.item_key, { bedeutung: z.bedeutung, lesung: z.lesung }]));
    for (const w of ls.lies('warteschlange', [])) {
      if (w.tabelle === 'notizen' && w.zeile.lang === lang) m.set(w.zeile.item_key, { bedeutung: w.zeile.bedeutung, lesung: w.zeile.lesung });
    }
    ls.schreib(`notizen:${nutzer.id}:${lang}`, [...m]);
    return m;
  } catch { return new Map(lokal); }
}

export function speichereNotiz(lang, notizen, key, notiz) {
  notizen.set(key, notiz);
  ls.schreib(`notizen:${nutzer.id}:${lang}`, [...notizen]);
  einreihen('notizen', { user_id: nutzer.id, lang, item_key: key, bedeutung: notiz.bedeutung || '', lesung: notiz.lesung || '', updated_at: new Date().toISOString() });
}

// ── Fragen und Vorschläge (Tabelle meldungen, js/fragen.js) ──────────────────

// Eigene Fragen einer Sprache, älteste zuerst. `antwort` und die Status
// 'geaendert' / 'bleibt' setzt scripts/fragen.mjs von außen.
export async function ladeFragen(lang) {
  const ort = `fragen:${nutzer.id}:${lang}`;
  let liste;
  try {
    const { data, error } = await supabase.from('meldungen')
      .select('uid, card_key, anzeige, text, status, antwort, created_at')
      .eq('user_id', nutzer.id).eq('lang', lang).order('created_at');
    if (error) throw error;
    liste = data;
  } catch { liste = ls.lies(ort, []); }
  // Was noch in der Warteschlange steht, ist neuer als der Server.
  for (const w of ls.lies('warteschlange', [])) {
    if (w.tabelle !== 'meldungen' || w.zeile.lang !== lang || w.zeile.user_id !== nutzer.id) continue;
    const alt = liste.find(f => f.uid === w.zeile.uid);
    if (alt) Object.assign(alt, w.zeile); else liste.push({ antwort: null, ...w.zeile });
  }
  ls.schreib(ort, liste);
  return liste;
}

// Neue Frage oder geänderter Status; `fragen` ist die Liste aus ladeFragen().
export function speichereFrage(lang, fragen, frage) {
  if (!fragen.includes(frage)) fragen.push(frage);
  ls.schreib(`fragen:${nutzer.id}:${lang}`, fragen);
  // Ohne `antwort`: die schreibt nur scripts/fragen.mjs.
  einreihen('meldungen', {
    uid: frage.uid, user_id: nutzer.id, lang, card_key: frage.card_key, anzeige: frage.anzeige,
    text: frage.text, status: frage.status, created_at: frage.created_at, updated_at: new Date().toISOString(),
  });
}

// Angefangener, noch nicht gesendeter Text (geht sonst beim Weiterblättern verloren).
export const frageEntwurf = {
  lies: (lang, key) => ls.lies(`frage-entwurf:${nutzer.id}:${lang}:${key}`, ''),
  schreib(lang, key, text) {
    const k = `frage-entwurf:${nutzer.id}:${lang}:${key}`;
    if (text.trim()) ls.schreib(k, text); else try { localStorage.removeItem(k); } catch {}
  },
};

// Alle Antworten zu einem Item (für den Fortschritt-Reiter), älteste zuerst.
export async function ladeAntwortenItem(lang, key) {
  const { data, error } = await supabase.from('antworten').select('frage, richtig, zeit')
    .eq('user_id', nutzer.id).eq('lang', lang).eq('item_key', key).order('zeit');
  if (error) throw error;
  return data;
}

// ── Level ────────────────────────────────────────────────────────────────────

export async function ladeLevel(lang) {
  const lokal = ls.lies(`level:${nutzer.id}:${lang}`, 1);
  try {
    const { data, error } = await supabase.from('lernlevel').select('level')
      .eq('user_id', nutzer.id).eq('lang', lang).maybeSingle();
    if (error) throw error;
    return Math.max(data?.level ?? 1, lokal);
  } catch { return lokal; }
}

export function speichereLevel(lang, level) {
  ls.schreib(`level:${nutzer.id}:${lang}`, level);
  einreihen('lernlevel', { user_id: nutzer.id, lang, level, updated_at: new Date().toISOString() });
}

// ── Einstellungen ────────────────────────────────────────────────────────────

export const STANDARD = {
  modus: 'tippen',                                   // 'tippen' | 'pedal'
  pedal: { richtig: 'a', anhoeren: 'b', falsch: 'c' },
  paket: 5,                                          // Lektionen pro Paket
  reihenfolge: 'gemischt',                           // | 'niedrig-zuerst'
  audioAuto: true,
  satzDeutsch: true,                                 // deutsche Übersetzung unter Sätzen (js/saetze.js)
  widgets: null,                                     // [{ id, an }] — null = alle in Standardreihenfolge
  widgetsGespraeche: null,                           // dasselbe für den Bereich Gespräche
  tageslimit: 0,                                     // höchstens so viele neue Lektionen pro Tag (0 = aus)
  dialogReihenfolge: 'ton',                          // Gesprächs-Chat: 'ton' (erst hören) | 'text'
  dialogZhuyin: true,                                // Zhuyin unter dem Mandarin im Chat
  gespraechErfolge: {},                              // { [Level]: geschaffte Gespräche ≥ 80 % } (js/dialoge.js)
  gespraechLevel: 1,                                 // bis zu welchem Gesprächs-Level man gekommen ist (sinkt nie)
  hoeren: null,                                      // Stand beim Hörverstehen (js/hoerlogik.js)
};

let einstellungen = null;

export async function ladeEinstellungen() {
  const lokal = ls.lies('einstellungen:' + nutzer.id, null);
  try {
    const { data } = await supabase.from('settings').select('data').eq('user_id', nutzer.id).maybeSingle();
    einstellungen = { ...STANDARD, ...(data?.data?.app2 || lokal || {}) };
    // Offline Gelerntes nicht verlieren.
    if (lokal) einstellungen = { ...einstellungen, ...vereineFortschritt(einstellungen, lokal) };
  } catch { einstellungen = { ...STANDARD, ...(lokal || {}) }; }
  return einstellungen;
}

export function einstellung() { return einstellungen || STANDARD; }

export async function speichereEinstellungen(neu) {
  einstellungen = { ...einstellung(), ...neu };
  ls.schreib('einstellungen:' + nutzer.id, einstellungen);
  try {
    // settings.data enthält noch Felder der alten App; nur app2 ersetzen.
    const { data } = await supabase.from('settings').select('data').eq('user_id', nutzer.id).maybeSingle();
    // Fortschritt kommt von mehreren Geräten: zusammenführen statt überschreiben.
    uebernimmFortschritt(data?.data?.app2);
    await supabase.from('settings').upsert({
      user_id: nutzer.id, data: { ...(data?.data || {}), app2: einstellungen }, updated_at: new Date().toISOString(),
    });
  } catch {}
}

const vereineFortschritt = (a, b) => ({
  hoeren: vereineHoerStand(a.hoeren, b.hoeren) || null,
  gespraechErfolge: vereineErfolge(a.gespraechErfolge, b.gespraechErfolge),
  gespraechLevel: Math.max(a.gespraechLevel || 1, b.gespraechLevel || 1),
});
function uebernimmFortschritt(fern) {
  if (!fern) return;
  einstellungen = { ...einstellung(), ...vereineFortschritt(fern, einstellung()) };
  ls.schreib('einstellungen:' + nutzer.id, einstellungen);
}

// Beim Zurückkehren in die App: was inzwischen auf einem anderen Gerät dazukam.
export async function frischeFortschritt() {
  const { data } = await supabase.from('settings').select('data').eq('user_id', nutzer.id).maybeSingle();
  uebernimmFortschritt(data?.data?.app2);
}

// ── Bestenliste und Name ─────────────────────────────────────────────────────

export async function rangliste() {
  const { data, error } = await supabase.rpc('rangliste');
  if (error) throw error;
  return data;
}

export async function eigenerName() {
  const { data } = await supabase.from('profiles').select('name').eq('user_id', nutzer.id).maybeSingle();
  return data?.name || '';
}

export async function setzeName(name) {
  const { error } = await supabase.from('profiles').upsert({ user_id: nutzer.id, name: name.trim(), updated_at: new Date().toISOString() });
  if (error) throw error;
}

// ── Warteschlange ────────────────────────────────────────────────────────────

const SCHLUESSEL = { lernstand: ['user_id', 'lang', 'item_key'], lernlevel: ['user_id', 'lang'], antworten: ['id'], notizen: ['user_id', 'lang', 'item_key'], meldungen: ['uid'] };
let timer = null;
let letzterFehler = false;
const beobachter = new Set();
// Beobachter bekommen { offen, problem }: problem = offline oder letzter Versuch
// gescheitert. Im Normalfall (kurz in der Warteschlange) ist das kein Thema.
export function beiSyncAenderung(f) { beobachter.add(f); }
function melde() {
  const offen = ls.lies('warteschlange', []).length;
  const problem = offen > 0 && (!navigator.onLine || letzterFehler);
  beobachter.forEach(f => f({ offen, problem }));
}

function einreihen(tabelle, zeile) {
  const id = SCHLUESSEL[tabelle].map(k => zeile[k]).join('|');
  const liste = ls.lies('warteschlange', []).filter(w => !(w.tabelle === tabelle && w.id === id));
  liste.push({ tabelle, id, zeile });
  ls.schreib('warteschlange', liste);
  melde();
  clearTimeout(timer);
  timer = setTimeout(abschicken, 800);
}

// Kommt während des Hochladens etwas Neues dazu, wird danach gleich noch
// einmal geschickt (vorher blieb die letzte Antwort einer Sitzung liegen, bis
// man wieder etwas beantwortete). Scheitert es, wird es in 20 s neu versucht.
// abschicken() lässt sich abwarten; läuft schon ein Versuch, bekommt man dessen Promise.
let laeuft = null, nochmal = false;
export function abschicken() {
  if (!navigator.onLine) { melde(); return Promise.resolve(); }
  if (laeuft) { nochmal = true; return laeuft; }
  laeuft = senden();
  return laeuft;
}

async function senden() {
  // Erst nach dem Zuweisen von `laeuft` weitermachen — sonst setzte ein
  // sofort fertiger Durchlauf (leere Warteschlange) `laeuft` zu früh zurück.
  await null;
  let fehler = false;
  try {
    const liste = ls.lies('warteschlange', []);
    for (const tabelle of Object.keys(SCHLUESSEL)) {
      const teil = liste.filter(w => w.tabelle === tabelle);
      if (!teil.length) continue;
      const { error } = await supabase.from(tabelle)
        .upsert(teil.map(w => w.zeile), { onConflict: SCHLUESSEL[tabelle].join(',') });
      if (error) { console.warn('Speichern fehlgeschlagen:', error.message); fehler = true; continue; }
      // Nur entfernen, was inzwischen nicht neu eingereiht wurde.
      const jetzt = ls.lies('warteschlange', []);
      ls.schreib('warteschlange', jetzt.filter(w => !teil.some(t => t.tabelle === w.tabelle && t.id === w.id && JSON.stringify(t.zeile) === JSON.stringify(w.zeile))));
    }
  } catch (e) {
    console.warn('Speichern fehlgeschlagen:', e.message);
    fehler = true;
  } finally {
    laeuft = null;
    letzterFehler = fehler;
    melde();
    const offen = ls.lies('warteschlange', []).length;
    if (offen && (nochmal || fehler)) {
      clearTimeout(timer);
      timer = setTimeout(abschicken, fehler ? 20000 : 300);
    }
    nochmal = false;
  }
}

export function offeneAenderungen() { return ls.lies('warteschlange', []).length; }

addEventListener('online', abschicken);
addEventListener('offline', melde);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') abschicken(); });
