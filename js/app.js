// Einstieg: Anmeldung, Startseite (Vokabeln | Gespräche), Überblick je Bereich,
// Einstellungen, Bestenliste.

import { escapeHtml as e, ladeHtml, fehlerText, fehlerHtml } from './html.js';
import { supabase, getSession, login, logout } from './supabase.js';
import { LANG, SPRACHEN, anzeigeHtml, typName, typenVon } from './sprachen.js';
import { STUFEN } from './srs.js';
import { lektionen, faellig, neuesLevel, hoechstesLevel } from './freischalten.js';
import { lektionenHeute, sperrGrund, kuerzlicheFehler, wackelkandidaten, tageMap } from './statistik.js';
import { WIDGETS, BRAUCHT_STATISTIK, widgetListe, widgetHtml, kachel, ordneRaster } from './widgets.js';
import * as daten from './daten.js';
import { starteLektionen, starteWiederholung, starteUeben } from './lernen.js';
import { stopp } from './audio.js';
import { itemSeite, tipptGerade } from './itemseite.js';
import { aufraeumen } from './karte.js';
import { pfadVon as pfadAus, zeigeLesen, zeigeChat, zeigeSchema } from './gespraeche.js';
import { offeneLektionen, aktuellesLevel, erreichtesLevel, gespraechSperre, ERFOLGE_NOETIG, QUOTE_NOETIG } from './dialoge.js';
import { zeigeFragen, fragenKnopf } from './fragen.js';
import { starteHoeren, zeigeStueck, heuteText } from './hoeren.js';
import { verdrahteDeutsch } from './saetze.js';

const app = document.getElementById('app');
verdrahteDeutsch(() => daten.einstellung().satzDeutsch !== false, an => daten.speichereEinstellungen({ satzDeutsch: an }));
const zustand = {};   // lang → { items, stand, level, notizen, fragen, szenen, stuecke }

if ('serviceWorker' in navigator) {
  // Nach einem Update übernimmt der neue Service Worker sofort (skipWaiting).
  // Dann einmal neu laden, damit nicht die alte Version aus dem Cache weiterläuft
  // — aber nie mitten in einer Lektion oder Wiederholung.
  const hatteAlten = !!navigator.serviceWorker.controller;
  let neuGeladen = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hatteAlten || neuGeladen) return;
    if (document.querySelector('#app .widgets, #app #bereiche, #app form#f')) { neuGeladen = true; location.reload(); }
    else toast('Neue Version da — nach dieser Runde einmal neu laden.', 6000);
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Ladekreis im 🔊-Knopf, solange eine Aufnahme lädt (erst nach 150 ms, damit es
// bei Aufnahmen aus dem Zwischenspeicher nicht flackert). Betroffen: die Knöpfe
// des aktuellen Items und der Satz-Knopf mit genau diesem Text.
let tonTimer = null;
addEventListener('ton-status', ev => {
  clearTimeout(tonTimer);
  document.querySelectorAll('.ton-laedt').forEach(k => { k.classList.remove('ton-laedt'); k.querySelector('.ton-kreisel')?.remove(); k.removeAttribute('aria-busy'); });
  if (!ev.detail.laedt) return;
  const text = ev.detail.text;
  tonTimer = setTimeout(() => {
    // Gehört der Ton zu einem Satz-Knopf, dreht nur der; sonst die Knöpfe des Items.
    // Nur echte Knöpfe, nicht das große Zeichen (das man auch zum Anhören antippen kann).
    const satz = [...document.querySelectorAll('button[data-spiel], button[data-ton-text]')].filter(k => (k.dataset.spiel ?? k.dataset.tonText) === text);
    const knoepfe = satz.length ? satz : [...document.querySelectorAll('button[data-a=hoeren], button.is-ton')];
    for (const k of knoepfe) {
      k.classList.add('ton-laedt');
      k.setAttribute('aria-busy', 'true');
      k.insertAdjacentHTML('afterbegin', '<span class="ton-kreisel" aria-hidden="true"></span>');
    }
  }, 150);
});

// Kein Ton möglich (keine Aufnahme und keine chinesische Gerätestimme): sagen statt still bleiben.
let tonHinweisZeit = 0;
addEventListener('ton-fehlt', () => {
  if (Date.now() - tonHinweisZeit < 15000) return;
  tonHinweisZeit = Date.now();
  toast('Kein Ton: Dafür gibt es noch keine Aufnahme, und dieser Browser hat keine chinesische Stimme.', 5000);
});

function toast(text, ms = 3000) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = text;
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

// Nur melden, wenn wirklich etwas hängt (offline oder Fehler) — dass eine
// Antwort eine Sekunde in der Warteschlange liegt, ist normal.
daten.beiSyncAenderung(({ offen, problem }) => {
  const el = document.getElementById('sync');
  el.hidden = !problem;
  el.textContent = !navigator.onLine
    ? `Offline · ${offen} Antwort${offen > 1 ? 'en' : ''} werden gespeichert, sobald wieder Netz da ist`
    : `${offen} Antwort${offen > 1 ? 'en' : ''} noch nicht gespeichert · neuer Versuch läuft`;
});

// ── Start ────────────────────────────────────────────────────────────────────

async function start() {
  const s = await getSession().catch(() => null);
  if (!s) return zeigeLogin();
  daten.setzeNutzer({ id: s.user.id, email: s.user.email });
  await daten.ladeEinstellungen();
  daten.abschicken();
  zeigeStart();
}

function zeigeLogin(fehler = '', mail = '') {
  aufraeumen();
  app.innerHTML = `
    <div style="text-align:center;margin:40px 0 24px">
      <img src="icon.svg" alt="" width="72" height="72">
      <h1 style="margin:10px 0 4px">Mandarin (Taiwan)</h1>
      <p class="leise" style="margin:0">mit traditionellen Zeichen</p>
    </div>
    <form id="f" class="kachel" style="display:grid;gap:12px;max-width:420px;margin:0 auto">
      <input type="email" name="mail" placeholder="E-Mail" autocomplete="username" required value="${e(mail)}">
      <input type="password" name="pw" placeholder="Passwort" autocomplete="current-password" required>
      <button class="haupt">Anmelden</button>
      ${fehler ? `<div class="fehler-klein" role="alert">⚠ ${e(fehler)}</div>` : ''}
    </form>`;
  app.querySelector('#f').onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const knopf = ev.target.querySelector('button');
    knopf.disabled = true;
    knopf.innerHTML = '<span class="kreisel" aria-hidden="true"></span>Melde an …';
    try { await login(f.get('mail'), f.get('pw')); start(); }
    catch (err) { zeigeLogin(fehlerText(err), f.get('mail')); }
  };
}

async function lade(lang) {
  if (!zustand[lang]) {
    const [items, stand, level, notizen, fragen, gespraeche] = await Promise.all([
      daten.ladeItems(lang), daten.ladeStand(lang), daten.ladeLevel(lang), daten.ladeNotizen(lang), daten.ladeFragen(lang), daten.ladeGespraeche(lang)]);
    zustand[lang] = { items, stand, level, notizen, fragen, ...gespraeche };
    pruefeLevel(lang, false);
  }
  return zustand[lang];
}

// Lernpfad der Gespräche (Level, was frei ist) aus dem aktuellen Stand.
const pfadVon = lang => pfadAus(zustand[lang]);

// Karten und Stand laden; klappt das nicht, Fehler mit „Nochmal versuchen“ zeigen → null.
async function ladeOderFehler(lang, nochmal) {
  if (!zustand[lang]) app.innerHTML = ladeHtml(`${SPRACHEN[lang].name} lädt …`);
  try { return await lade(lang); } catch (err) {
    app.innerHTML = `<h1>${e(SPRACHEN[lang].name)}</h1>
      ${fehlerHtml(err, [{ a: 'nochmal', text: 'Nochmal versuchen', haupt: true }])}`;
    app.querySelector('[data-a=nochmal]').onclick = nochmal;
    addEventListener('online', () => { if (app.querySelector('.fehlerbox')) nochmal(); }, { once: true });
    return null;
  }
}

// Was Lektionen, Wiederholungen und Item-Fenster brauchen. `bereich` null =
// alle Karten („Alle Wiederholungen“, Fragenliste).
function kontext(lang, bereich, zurueck) {
  const z = zustand[lang], typen = typenVon(lang, bereich);
  return {
    lang, items: z.items, auswahl: z.items.filter(i => typen.includes(i.typ)),
    stand: z.stand, notizen: z.notizen, fragen: z.fragen, szenen: z.szenen, stuecke: z.stuecke, get level() { return z.level; },
    zurueck,
    oeffne: k => zeigeDetail(lang, k),
    nachSpeichern: () => pruefeLevel(lang),
    lektionenRest: () => zahlen(lang, bereich).rest,
  };
}

// Sobald etwas fällig wird, den Bildschirm neu zeichnen (nur, wenn er noch da ist).
let neuZeichnen = null;
function planeNeuZeichnen(lang, el, zeichne) {
  clearTimeout(neuZeichnen);
  const jetzt = Date.now();
  const naechster = Math.min(...[...zustand[lang].stand.values()].filter(x => x.srs >= 1 && x.srs <= 8 && x.available_at > jetzt).map(x => x.available_at));
  if (!Number.isFinite(naechster)) return;
  neuZeichnen = setTimeout(() => { if (el.isConnected && !document.querySelector('.overlay')) zeichne(); }, Math.min(naechster - jetzt + 1000, 3600e3));
}

function pruefeLevel(lang, melden = true) {
  const z = zustand[lang];
  const neu = neuesLevel(z.items, z.stand, SPRACHEN[lang].levelTyp, z.level);
  if (neu > z.level) {
    z.level = neu;
    daten.speichereLevel(lang, neu);
    if (melden) toast(`🎉 Level ${neu} erreicht — neue Lektionen sind frei.`, 5000);
  }
  // Gespräche: eigenes Level, aus Karten, Hören und Sprechen zusammen
  if (!z.szenen.length || !z.stuecke.length) return;
  const pfad = pfadVon(lang), erreicht = erreichtesLevel(pfad);
  // Muster und Wörter sitzen: Hören und Sprechen gehen auf
  const offen = pfad.filter(p => p.dialogeFrei).length, neuOffen = pfad.find(p => p.aktuell && p.dialogeFrei);
  if (melden && neuOffen && offen > z.dialogeOffen) toast(`🎉 Muster und Wörter sitzen: Hören und Sprechen von Level ${neuOffen.nr} sind frei.`, 6000);
  z.dialogeOffen = offen;
  if (erreicht > (daten.einstellung().gespraechLevel || 1)) {
    daten.speichereEinstellungen({ gespraechLevel: erreicht });
    const p = pfad.find(x => x.nr === erreicht);
    if (melden) delete ansichtLevel.gespraeche;        // der Überblick springt zum neuen Level
    if (melden) toast(p ? `🎉 Gespräche: Level ${p.nr} (${p.titel}) ist frei.` : '🎉 Alle Gesprächs-Level geschafft!', 6000);
  }
}

// ── Start: Vokabeln oder Gespräche ───────────────────────────────────────────
// Zwei getrennte Bereiche, jeder mit eigenem Überblick. Gemeinsam gibt es nur
// die Wiederholungen, als Knopf darüber (Kilian, 25.12.2026).

// Jede Zahl in eine eigene Zeile, direkt vor ihr Wort — vorher brach
// „Level 1 · 28 Wiederholungen · 0 Lektionen“ so um, dass die Zahlen am
// falschen Wort hingen.
const zahlenHtml = n => `<span><b>${n.nWdh}</b> Wiederholungen</span><span><b>${n.nLekt}</b> Lektionen</span>`;

async function zeigeStart() {
  aufraeumen();
  const lang = LANG, s = SPRACHEN[lang];
  const z = await ladeOderFehler(lang, zeigeStart);
  if (!z) return;
  const alle = zahlen(lang);
  const pfad = pfadVon(lang), dran = pfad.find(p => p.aktuell) ?? pfad.at(-1);
  const level = { vokabeln: z.level, gespraeche: aktuellesLevel(pfad) };
  const hoerZeile = !z.stuecke.length || !dran ? '' : `<span>${dran.dialogeFrei ? `Hören: ${heuteText()}` : '🔒 Hören und Sprechen'}</span>`;
  app.innerHTML = `
    <h1>${e(s.name)}</h1>
    <button class="alle-wdh" data-a="alle" ${alle.nWdh ? '' : 'disabled'}><span>Alle Wiederholungen<small class="leise">Vokabeln und Gespräche zusammen</small></span><b>${alle.nWdh}</b></button>
    <div class="raster" id="bereiche">${Object.entries(s.bereiche).map(([id, b]) => `
      <button class="sprache kachel" data-bereich="${id}"><div class="gross">${e(b.nativ)}</div><div>${e(b.titel)}</div>
        <div class="leise" data-z><span>Level ${level[id]}</span>${zahlenHtml(zahlen(lang, id))}${id === 'gespraeche' ? hoerZeile : ''}</div></button>`).join('')}</div>
    <div class="knoepfe" style="margin-top:22px">
      <button data-a="fragen">${fragenKnopf(z.fragen)}</button>
      <button data-a="liste">🏆 Bestenliste</button>
      <button data-a="einst">⚙ Einstellungen</button>
    </div>`;
  app.querySelector('[data-a=alle]').onclick = () => starteWiederholung(app, kontext(lang, null, zeigeStart));
  app.querySelector('[data-a=fragen]').onclick = () => oeffneFragen(lang, zeigeStart);
  app.querySelector('[data-a=liste]').onclick = zeigeBestenliste;
  app.querySelector('[data-a=einst]').onclick = () => zeigeEinstellungen();
  app.querySelectorAll('[data-bereich]').forEach(k => k.onclick = () => zeigeUeberblick(lang, k.dataset.bereich));
  planeNeuZeichnen(lang, app.querySelector('#bereiche'), zeigeStart);
}

// Alle Fragen und Vorschläge; von dort zur Karte oder zur Dialog-Szene.
function oeffneFragen(lang, zurueck) {
  aufraeumen();
  const hier = () => oeffneFragen(lang, zurueck);
  zeigeFragen(app, {
    ...kontext(lang, null, zurueck),
    oeffneSzene: (nr, id) => {
      const b = zustand[lang].szenen.find(x => x.nr === nr);
      if (b) zeigeLesen(app, kontext(lang, 'gespraeche', hier), b, id);
    },
    oeffneHoeren: id => zeigeStueck(app, kontext(lang, null, hier), id),
  });
}

// ── Überblick eines Bereichs ─────────────────────────────────────────────────

const ansichtLevel = {};   // Bereich → Level, das das Level-Widget gerade zeigt
let anpassen = false;      // Überblick im Anpassen-Modus (Karten ziehen, aus-/einblenden)

// Wie viele Wochen die Heatmap bei dieser Breite zeigt (Kästchen ~16–18 px).
const heatWochen = breite => Math.max(12, Math.min(53, Math.floor((breite - 34 + 3) / 19)));

async function zeigeUeberblick(lang, bereich) {
  aufraeumen();
  clearTimeout(neuZeichnen);
  const nochmal = () => zeigeUeberblick(lang, bereich);
  const z = await ladeOderFehler(lang, nochmal);
  if (!z) return;
  const s = SPRACHEN[lang], gespraeche = bereich === 'gespraeche';
  if (gespraeche && !z.szenen.length) Object.assign(z, await daten.ladeGespraeche(lang).catch(() => ({})));
  if (gespraeche && !z.szenen.length) {
    app.innerHTML = `<div class="kopf"><button class="klein" data-a="zurueck">← Zurück</button></div>
      ${fehlerHtml(new Error('Die Dialoge ließen sich nicht laden.'), [{ a: 'nochmal', text: 'Nochmal versuchen', haupt: true }])}`;
    app.querySelector('[data-a=zurueck]').onclick = zeigeStart;
    app.querySelector('[data-a=nochmal]').onclick = nochmal;
    return;
  }
  const jetzt = Date.now();
  const typen = typenVon(lang, bereich);
  const eigene = z.items.filter(i => typen.includes(i.typ));
  const { offen, rest, nLekt, nWdh } = zahlen(lang, bereich);
  const pfad = gespraeche ? pfadVon(lang) : null;
  const level = gespraeche ? aktuellesLevel(pfad) : z.level;
  const max = gespraeche ? pfad.at(-1).nr : hoechstesLevel(eigene);
  const ort = bereich;
  if (!ansichtLevel[ort] || ansichtLevel[ort] > max) ansichtLevel[ort] = level;
  // Statistik nur aus den Antworten dieses Bereichs
  const statistik = () => (z.stat && z.stat !== 'fehler' ? { tage: tageMap(z.stat.tageZeilen, typen), items: z.stat.items } : z.stat || null);
  const d = { lang, s, typen, items: eigene, stand: z.stand, level, jetzt, stat: statistik(), ansichtLevel: ansichtLevel[ort], pfad, szenen: z.szenen };
  d.heatWochen = heatWochen(app.clientWidth - 32);
  const widgetFeld = gespraeche ? 'widgetsGespraeche' : 'widgets';
  const alle = widgetListe(daten.einstellung()[widgetFeld]);
  const liste = alle.filter(w => w.an);
  const titel = Object.fromEntries(WIDGETS.map(w => [w.id, w.titel]));
  // Steht 0 da, sagen, warum: Tageslimit, oder neue Zeichen warten auf ihre
  // Bausteine (Guru).
  const wartend = eigene.filter(i => !i.ohneLevel && i.level <= z.level && !z.stand.get(i.key)?.started_at).length;
  const jetztDran = pfad?.find(p => p.aktuell) ?? pfad?.at(-1);
  const nochKarten = jetztDran && !jetztDran.dialogeFrei ? `noch ${jetztDran.fehlt.karten} ${jetztDran.fehlt.karten === 1 ? 'Karte' : 'Karten'} bis Guru` : '';
  const limitText = gespraeche ? ''
    : Number.isFinite(rest) && offen ? `<small>${rest ? `heute noch ${rest}` : 'Tageslimit erreicht'}</small>`
    : !offen && wartend ? `<small>${wartend} weitere kommen, sobald ihre Bausteine Guru sind</small>` : '';

  app.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Start</button></div>
    <h1>${e(s.bereiche[bereich].titel)} · Level ${level}</h1>
    ${anpassen ? `<div class="anpass-leiste">
      <span>Karten am <b>⠿</b> ziehen, um sie umzustellen.</span>
      <span class="zeile" style="gap:8px"><button class="klein" data-a="standard">Standard</button><button class="klein haupt" data-a="fertig">Fertig</button></span>
    </div>` : ''}
    <div class="widgets${anpassen ? ' anpassen' : ''}" data-bereich="${e(bereich)}">
      <section class="kachel widget breit lernen">${gespraeche ? '<div class="haelften"><div><h3>1. Muster und Wörter</h3>' : ''}
        <div class="zahlen">
          <button class="zahl lektion" data-a="lekt" ${nLekt ? '' : 'disabled'}><b>${nLekt}</b>Lektionen${limitText}</button>
          <button class="zahl wdh" data-a="wdh" ${nWdh ? '' : 'disabled'}><b>${nWdh}</b>Wiederholungen</button>
        </div>${gespraeche ? `</div><div><h3>2. Hören und Sprechen${nochKarten ? ' 🔒' : ''}</h3>
        <div class="zahlen">
          <button class="zahl" data-a="hoeren" ${z.stuecke.length && !nochKarten ? '' : 'disabled'}><b>${jetztDran.hoeren.verstanden}<i> / ${jetztDran.hoeren.gesamt}</i></b>🎧 Hören<small>${nochKarten || heuteText()}</small></button>
          <button class="zahl" data-a="chat" ${nochKarten ? 'disabled' : ''}><b>${jetztDran.erfolge}<i> / ${ERFOLGE_NOETIG}</i></b>💬 Sprechen<small>${nochKarten || `Gespräche ab ${Math.round(QUOTE_NOETIG * 100)} %`}</small></button>
        </div></div></div>` : ''}
      </section>
      ${liste.map(w => widgetHtml(w.id, d)).join('')}
    </div>
    ${anpassen ? `<h2>Ausgeblendet</h2><div class="ablage">${alle.filter(w => !w.an).map(w =>
      `<button data-w-ein="${w.id}">+ ${e(titel[w.id])}</button>`).join('') || '<span class="leise">Nichts ausgeblendet.</span>'}</div>`
      : `<div class="knoepfe" style="margin-top:16px"><button data-a="anpassen">⚙ Überblick anpassen</button><button data-a="fragen">${fragenKnopf(z.fragen)}</button></div>`}`;

  const ctx = kontext(lang, bereich, nochmal);
  const szenenVon = nr => z.szenen.find(b => b.nr === nr);
  const box = app.querySelector('.widgets');
  const ersetze = id => { const el = box.querySelector(`[data-w="${id}"]`); if (el) { el.outerHTML = widgetHtml(id, d); ordneRaster(box); } };
  ordneRaster(box);
  // Gleich hohe, lückenlose Reihen bei jeder Breite; Heatmap so breit wie Platz ist.
  const ro = new ResizeObserver(() => {
    if (!box.isConnected) return ro.disconnect();
    ordneRaster(box);
    const w = heatWochen(box.clientWidth);
    if (w !== d.heatWochen) { d.heatWochen = w; ersetze('heatmap'); }
  });
  ro.observe(box);
  app.querySelector('[data-a=zurueck]').onclick = () => { anpassen = false; zeigeStart(); };
  app.querySelector('[data-a=lekt]').onclick = () => starteLektionen(app, ctx, gespraeche ? () => offeneLektionen(pfadVon(lang)) : null);
  app.querySelector('[data-a=wdh]').onclick = () => starteWiederholung(app, ctx);
  app.querySelector('[data-a=chat]')?.addEventListener('click', () => zeigeChat(app, ctx, szenenVon(jetztDran.nr)));
  // Oben: aktuelles Level, dazu Falsches und länger nicht Gehörtes aus früheren
  app.querySelector('[data-a=hoeren]')?.addEventListener('click', () => starteHoeren(app, ctx, z.stuecke.filter(x => x.bereich <= jetztDran.nr)));
  app.querySelector('[data-a=fragen]')?.addEventListener('click', () => oeffneFragen(lang, nochmal));
  // ── Anpassen ──
  const speichereWidgets = l => { daten.speichereEinstellungen({ [widgetFeld]: l }); nochmal(); };
  const reihenfolge = () => [
    ...[...box.querySelectorAll(':scope > .widget[data-w]')].map(el => ({ id: el.dataset.w, an: true })),
    ...alle.filter(w => !w.an),
  ];
  app.querySelector('[data-a=anpassen]')?.addEventListener('click', () => { anpassen = true; nochmal(); });
  app.querySelector('[data-a=fertig]')?.addEventListener('click', () => { anpassen = false; nochmal(); });
  app.querySelector('[data-a=standard]')?.addEventListener('click', () => speichereWidgets(null));
  app.querySelectorAll('[data-w-ein]').forEach(k => k.onclick = () =>
    speichereWidgets([...alle.filter(w => w.an), { id: k.dataset.wEin, an: true }, ...alle.filter(w => !w.an && w.id !== k.dataset.wEin)]));
  if (anpassen) {
    box.addEventListener('pointerdown', ev => {
      const kopf = ev.target.closest('.widget[data-w] > .widget-kopf');
      if (!kopf || ev.target.closest('button')) return;
      ziehe(box, kopf.parentElement, ev, () => speichereWidgets(reihenfolge()));
    });
  }
  box.addEventListener('click', ev => {
    const aus = ev.target.closest('[data-w-aus]');
    if (aus) return speichereWidgets(alle.map(w => w.id === aus.dataset.wAus ? { ...w, an: false } : w));
    if (anpassen) return;
    const k = ev.target.closest('[data-key]');
    if (k) return zeigeDetail(lang, k.dataset.key);
    const a = ev.target.closest('[data-w-a]');
    if (!a) return;
    const was = a.dataset.wA;
    if (was === 'level-' || was === 'level+') {
      ansichtLevel[ort] = Math.max(1, Math.min(max, ansichtLevel[ort] + (was === 'level+' ? 1 : -1)));
      d.ansichtLevel = ansichtLevel[ort];
      ersetze('level');
    } else if (was === 'lesen') {
      zeigeLesen(app, ctx, szenenVon(d.ansichtLevel));
    } else if (was === 'hoeren') {
      starteHoeren(app, ctx, z.stuecke.filter(x => x.bereich === d.ansichtLevel));
    } else if (was === 'schema') {
      zeigeSchema(app, ctx, szenenVon(d.ansichtLevel));
    } else if (was === 'chat' || was === 'szene') {
      zeigeChat(app, ctx, szenenVon(d.ansichtLevel), a.dataset.szene || null);
    } else if (was === 'tag') {
      box.querySelector('#tagInfo').textContent = a.title;
    } else if (was === 'ueben-fehler' && z.stat?.items) {
      starteUeben(app, ctx, kuerzlicheFehler(eigene, z.stand, z.stat.items, Date.now()), 'Fehler üben');
    } else if (was === 'ueben-wackel' && z.stat?.items) {
      starteUeben(app, ctx, wackelkandidaten(eigene, z.stand, z.stat.items).map(x => x.item), 'Wackelkandidaten');
    }
  });

  // Statistik nachladen (erst die Warteschlange abschicken, damit die eben
  // gemachte Runde schon mitzählt). Bis dahin stehen die alten Zahlen da.
  if (liste.some(w => BRAUCHT_STATISTIK.has(w.id)) && !(anpassen && z.stat)) {
    daten.abschicken().catch(() => {})
      .then(() => daten.ladeStatistik(lang))
      .then(st => { z.stat = st; }, () => { if (!z.stat) z.stat = 'fehler'; })
      .then(() => {
        if (!box.isConnected) return;
        d.stat = statistik();
        for (const w of liste) if (BRAUCHT_STATISTIK.has(w.id)) ersetze(w.id);
      });
  }

  planeNeuZeichnen(lang, box, nochmal);
}

// Eine Karte ziehen (Maus und Finger): Ein Abbild folgt dem Zeiger, die Karte
// selbst wandert als Platzhalter durchs Raster. Losgelassen → speichern.
function ziehe(box, el, ev, fertig) {
  ev.preventDefault();
  const r = el.getBoundingClientRect();
  const dx = ev.clientX - r.left, dy = ev.clientY - r.top;
  const geist = el.cloneNode(true);
  geist.classList.add('geist');
  Object.assign(geist.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  document.body.append(geist);
  el.classList.add('platzhalter');
  let rahmen = 0, x = ev.clientX, y = ev.clientY;
  const schritt = () => {
    rahmen = 0;
    geist.style.left = x - dx + 'px';
    geist.style.top = y - dy + 'px';
    if (y < 70) scrollBy(0, -14); else if (y > innerHeight - 70) scrollBy(0, 14);
    const unter = document.elementFromPoint(x, y)?.closest('.widget[data-w]');
    if (!unter || unter === el || unter.parentElement !== box) return;
    const u = unter.getBoundingClientRect();
    const davor = unter.classList.contains('breit') || el.classList.contains('breit')
      ? y < u.top + u.height / 2 : x < u.left + u.width / 2;
    if (davor && unter.previousElementSibling !== el) unter.before(el);
    else if (!davor && unter.nextElementSibling !== el) unter.after(el);
    ordneRaster(box);
  };
  const bewege = e => { x = e.clientX; y = e.clientY; if (!rahmen) rahmen = requestAnimationFrame(schritt); };
  const los = () => {
    removeEventListener('pointermove', bewege);
    removeEventListener('pointerup', los);
    removeEventListener('pointercancel', los);
    cancelAnimationFrame(rahmen);
    geist.remove();
    el.classList.remove('platzhalter');
    fertig();
  };
  addEventListener('pointermove', bewege);
  addEventListener('pointerup', los);
  addEventListener('pointercancel', los);
}

// Lektionen und Wiederholungen (Items) eines Bereichs, ohne Bereich aller
// Karten. Das Tageslimit gilt nur für Vokabeln, nicht für Gesprächskarten.
function zahlen(lang, bereich = null) {
  const z = zustand[lang], jetzt = Date.now(), typen = typenVon(lang, bereich);
  const eigene = z.items.filter(i => typen.includes(i.typ));
  const limit = daten.einstellung().tageslimit;
  const offen = lektionen(eigene, z.stand, z.level, typen).length;
  const rest = limit > 0 ? Math.max(0, limit - lektionenHeute(z.items, z.stand, jetzt)) : Infinity;
  const gespraech = bereich === 'vokabeln' || !z.szenen.length ? 0 : offeneLektionen(pfadVon(lang)).length;
  return { offen, rest, nLekt: Math.min(offen, rest) + gespraech, nWdh: faellig(eigene, z.stand, jetzt).length };
}

// Details zu einem Item: Vollbild-Fenster mit Reitern (itemseite.js).
// Springt man darin zu einem Baustein, Zeichen oder Wort, merkt sich das Fenster
// den Weg: „← 你“ oben, C auf dem ersten Reiter, Rücktaste und die Zurück-Geste
// des Browsers gehen einen Schritt zurück; ✕ oder Escape schließen ganz.
// Pedale sonst: A nächster Reiter, C voriger, B anhören.
let detailVerlaufGemerkt = false;   // ein Eintrag im Browser-Verlauf, solange das Fenster offen ist
let detailZurueck = null;           // was die Zurück-Geste tut, solange das Fenster offen ist

addEventListener('popstate', () => { if (detailZurueck) { const f = detailZurueck; detailVerlaufGemerkt = false; f(); } });

function zeigeDetail(lang, key, verlauf = []) {
  const z = zustand[lang];
  const i = z.items.find(x => x.key === key);
  if (!i) return;
  const st = z.stand.get(i.key);
  let hinweis = '';
  if (!st?.started_at) {
    const g = sperrGrund(i, z.stand, z.level);
    const nachKey = new Map(z.items.map(x => [x.key, x]));
    const sperre = i.eigeneLektionen ? gespraechSperre(pfadVon(lang), i) : null;
    hinweis = sperre ? `Gesperrt: ${e(sperre)}`
      : !g ? 'Kommt in den Lektionen.'
      : g.level ? `Gesperrt: kommt mit Level ${g.level}.`
      : `Gesperrt: Diese müssen erst einmal auf Guru:<div class="kacheln" style="margin-top:8px">${g.fehlt.map(k => nachKey.get(k)).filter(Boolean)
          .map(x => kachel(x, { stand: z.stand, level: z.level }, e(x.d.name || x.d.de || ''))).join('')}</div>`;
  }
  const vorher = verlauf.length ? z.items.find(x => x.key === verlauf.at(-1)) : null;
  document.querySelector('.overlay')?.remove();
  const o = document.createElement('div');
  o.className = 'overlay vollbild';
  o.innerHTML = '<div class="vollbild-inhalt"></div>';
  document.body.append(o);
  const ctx = { lang, items: z.items, stand: z.stand, level: z.level, notizen: z.notizen, fragen: z.fragen };
  const seite = itemSeite(o.firstElementChild, i, ctx, {
    kopfLinks: `<span class="zeile" style="gap:6px"><button class="klein" data-a="zu" aria-label="Schließen">✕</button>${vorher
      ? `<button class="klein" data-a="zurueck-item" title="Zurück zum vorigen">← ${anzeigeHtml(vorher)}</button>` : ''}</span>`,
    hinweis,
    oeffne: k => { if (k !== key) { aufraeumenFenster(); zeigeDetail(lang, k, [...verlauf, key]); } },
  });
  const zurueck = () => {
    if (!vorher) return zu();
    aufraeumenFenster();
    zeigeDetail(lang, vorher.key, verlauf.slice(0, -1));
  };
  seite.onZurueckAmAnfang = () => { if (vorher) zurueck(); };
  const p = daten.einstellung().pedal;
  const taste = ev => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName) || tipptGerade()) return;
    const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    if (k === 'Escape') { ev.preventDefault(); zu(); }
    else if (k === 'Backspace' && vorher) { ev.preventDefault(); zurueck(); }
    // wie die Lage der Pedale: links A zurück, rechts C weiter
    else if (k === p.falsch || k === 'ArrowRight') { ev.preventDefault(); seite.weiter(); }
    else if (k === p.richtig || k === 'ArrowLeft') { ev.preventDefault(); if (!seite.zurueck() && vorher) zurueck(); }
    else if (k === p.anhoeren) { ev.preventDefault(); seite.hoeren(); }
  };
  function aufraeumenFenster() { stopp(); o.remove(); removeEventListener('keydown', taste); }
  function zu() {
    aufraeumenFenster();
    detailZurueck = null;
    if (detailVerlaufGemerkt) { detailVerlaufGemerkt = false; history.back(); }
  }
  // Zurück-Geste: ein Schritt zurück im Fenster, beim ersten Item schließen.
  if (!detailVerlaufGemerkt) { history.pushState({ detail: true }, ''); detailVerlaufGemerkt = true; }
  detailZurueck = () => {
    if (vorher) { history.pushState({ detail: true }, ''); detailVerlaufGemerkt = true; zurueck(); }
    else { aufraeumenFenster(); detailZurueck = null; }
  };
  addEventListener('keydown', taste);
  o.querySelector('[data-a=zu]').onclick = zu;
  o.querySelector('[data-a=zurueck-item]')?.addEventListener('click', zurueck);
  o.querySelector('[data-a=zu]').focus();
}

// Kommt man zurück in die App (anderes Gerät hat gelernt, Zeit ist vergangen),
// Stand neu holen — aber nur auf Startseite und Überblick, nie mitten in einer Runde.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !daten.aktuellerNutzer()) return;
  if (!app.querySelector('.widgets, #bereiche')) return;
  await daten.abschicken().catch(() => {});
  await daten.frischeFortschritt().catch(() => {});
  for (const lang of Object.keys(zustand)) {
    try {
      zustand[lang].stand = await daten.ladeStand(lang);
      zustand[lang].level = Math.max(zustand[lang].level, await daten.ladeLevel(lang));
      zustand[lang].fragen = await daten.ladeFragen(lang);
    } catch {}
  }
  const box = app.querySelector('.widgets');
  if (box) zeigeUeberblick(LANG, box.dataset.bereich);
  else if (app.querySelector('#bereiche')) zeigeStart();
});

// ── Einstellungen ────────────────────────────────────────────────────────────

// opt: { zurueck (Standard: Startseite) }
async function zeigeEinstellungen(opt = {}) {
  aufraeumen();
  const zurueck = opt.zurueck || zeigeStart;
  const ein = daten.einstellung();
  const name = await daten.eigenerName().catch(() => '');
  const pedalZeile = (k, nr, text) => `
    <div class="pedal-zeile"><span class="leise">Pedal ${nr}</span><span>${e(text)}</span>
      <button class="taste-knopf" data-pedal="${k}" title="Antippen, dann das Pedal drücken">${e(ein.pedal[k].toUpperCase())}</button></div>`;
  app.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Zurück</button></div>
    <h1>Einstellungen</h1>
    <div class="kachel" style="display:grid;gap:14px">
      <label>Eingabe auf den Karten
        <select name="modus"><option value="tippen">Tippen</option><option value="pedal">Pedal (selbst bewerten)</option></select></label>
      <label>Neue Items pro Lektion
        <input type="number" name="paket" min="1" max="20" value="${ein.paket}"></label>
      <label>Höchstens neue Lektionen pro Tag (0 = kein Limit)
        <input type="number" name="tageslimit" min="0" max="500" value="${ein.tageslimit || 0}"></label>
      <label>Reihenfolge der Wiederholungen
        <select name="reihenfolge"><option value="gemischt">gemischt</option><option value="niedrig-zuerst">niedrige Level zuerst</option></select></label>
      <label class="zeile"><input type="checkbox" name="audioAuto" ${ein.audioAuto ? 'checked' : ''}> Aussprache automatisch abspielen</label>
      <label class="zeile"><input type="checkbox" name="satzDeutsch" ${ein.satzDeutsch ? 'checked' : ''}> Deutsche Übersetzung unter Sätzen gleich zeigen</label>
    </div>
    <h2>Pedal-Tasten</h2>
    <div class="kachel" style="display:grid;gap:10px">
      ${pedalZeile('richtig', 1, 'Richtig')}
      ${pedalZeile('anhoeren', 2, 'Aufdecken / Weiter / Anhören')}
      ${pedalZeile('falsch', 3, 'Falsch / Zurück')}
      <div class="leise" id="pedalHinweis" style="font-size:.9rem">Zum Ändern die Taste antippen und dann das Pedal drücken.</div>
    </div>
    <h2>Bestenliste</h2>
    <div class="kachel zeile"><input type="text" name="name" maxlength="24" placeholder="Anzeigename" value="${e(name)}" style="flex:1">
      <button data-a="name">Speichern</button></div>
    <div class="knoepfe" style="margin-top:22px"><button data-a="logout">Abmelden</button></div>`;
  const neu = () => zeigeEinstellungen(opt);
  app.querySelector('[name=modus]').value = ein.modus;
  app.querySelector('[name=reihenfolge]').value = ein.reihenfolge;
  app.querySelector('[data-a=zurueck]').onclick = zurueck;
  for (const n of ['modus', 'reihenfolge']) app.querySelector(`[name=${n}]`).onchange = ev => daten.speichereEinstellungen({ [n]: ev.target.value });
  app.querySelector('[name=paket]').onchange = ev => daten.speichereEinstellungen({ paket: Math.max(1, Math.min(20, Number(ev.target.value) || 5)) });
  app.querySelector('[name=tageslimit]').onchange = ev => daten.speichereEinstellungen({ tageslimit: Math.max(0, Math.min(500, Math.floor(Number(ev.target.value)) || 0)) });
  app.querySelector('[name=audioAuto]').onchange = ev => daten.speichereEinstellungen({ audioAuto: ev.target.checked });
  app.querySelector('[name=satzDeutsch]').onchange = ev => daten.speichereEinstellungen({ satzDeutsch: ev.target.checked });
  app.querySelector('[data-a=name]').onclick = async () => {
    try { await daten.setzeName(app.querySelector('[name=name]').value); toast('Name gespeichert'); } catch (err) { toast(fehlerText(err)); }
  };
  app.querySelector('[data-a=logout]').onclick = async () => { await logout(); location.reload(); };
  app.querySelectorAll('[data-pedal]').forEach(k => k.onclick = () => {
    const hinweis = app.querySelector('#pedalHinweis');
    hinweis.textContent = 'Jetzt das Pedal (oder die Taste) drücken …';
    k.textContent = '…';
    k.classList.add('wartet');
    const fang = ev => {
      ev.preventDefault();
      removeEventListener('keydown', fang, true);
      const taste = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
      daten.speichereEinstellungen({ pedal: { ...daten.einstellung().pedal, [k.dataset.pedal]: taste } });
      neu();
    };
    addEventListener('keydown', fang, true);
  });
}

// ── Bestenliste ──────────────────────────────────────────────────────────────

async function zeigeBestenliste() {
  aufraeumen();
  app.innerHTML = ladeHtml('Bestenliste lädt …');
  let zeilen = [];
  try { zeilen = await daten.rangliste(); } catch (err) {
    app.innerHTML = `<div class="kopf"><button class="klein" data-a="zurueck">← Start</button></div>
      ${fehlerHtml(err, [{ a: 'nochmal', text: 'Nochmal versuchen', haupt: true }])}`;
    app.querySelector('[data-a=zurueck]').onclick = zeigeStart;
    app.querySelector('[data-a=nochmal]').onclick = zeigeBestenliste;
    return;
  }
  const l = (zeilen || []).filter(z => z.lang === LANG).sort((a, b) => b.level - a.level || b.guru - a.guru);
  const html = l.length ? `<div class="kachel"><table>
      <tr><th>Name</th><th>Level</th><th>gelernt</th><th>Guru+</th><th>gebrannt</th></tr>
      ${l.map(z => `<tr><td>${e(z.name)}</td><td>${z.level}</td><td>${z.gelernt}</td><td>${z.guru}</td><td>${z.gebrannt}</td></tr>`).join('')}
    </table></div>` : '';
  app.innerHTML = `<div class="kopf"><button class="klein" data-a="zurueck">← Start</button></div>
    <h1>Bestenliste</h1>${html || '<p class="leise">Noch keine Einträge.</p>'}`;
  app.querySelector('[data-a=zurueck]').onclick = zeigeStart;
}

supabase.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') zeigeLogin(); });
start();
