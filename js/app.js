// Einstieg: Anmeldung, Sprachwahl, Überblick je Sprache, Einstellungen, Bestenliste.

import { escapeHtml as e } from './html.js';
import { supabase, getSession, login, logout } from './supabase.js';
import { SPRACHEN, anzeige } from './sprachen.js';
import { STUFEN } from './srs.js';
import { lektionen, faellig, levelFortschritt, neuesLevel, verteilung, vorschau, istFrei } from './freischalten.js';
import * as daten from './daten.js';
import { starteLektionen, starteWiederholung } from './lernen.js';
import { infoHtml } from './info.js';
import { aufraeumen } from './karte.js';
import { zeigeGespraeche, hatGespraeche } from './gespraeche.js';

const app = document.getElementById('app');
const zustand = {};   // lang → { items, stand, level }

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

function toast(text, ms = 3000) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = text;
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

daten.beiSyncAenderung(n => {
  document.getElementById('sync').textContent = n ? `${n} Änderung${n > 1 ? 'en' : ''} noch nicht gespeichert` : '';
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

function zeigeLogin(fehler = '') {
  aufraeumen();
  app.innerHTML = `
    <h1>Anmelden</h1>
    <form id="f" class="kachel" style="display:grid;gap:12px">
      <input type="email" name="mail" placeholder="E-Mail" autocomplete="username" required>
      <input type="password" name="pw" placeholder="Passwort" autocomplete="current-password" required>
      <button class="haupt">Anmelden</button>
      <div class="hinweis">${e(fehler)}</div>
    </form>`;
  app.querySelector('#f').onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    try { await login(f.get('mail'), f.get('pw')); start(); }
    catch (err) { zeigeLogin(err.message || 'Anmeldung fehlgeschlagen'); }
  };
}

async function lade(lang) {
  if (!zustand[lang]) {
    const [items, stand, level] = await Promise.all([daten.ladeItems(lang), daten.ladeStand(lang), daten.ladeLevel(lang)]);
    zustand[lang] = { items, stand, level };
    pruefeLevel(lang, false);
  }
  return zustand[lang];
}

function pruefeLevel(lang, melden = true) {
  const z = zustand[lang];
  const neu = neuesLevel(z.items, z.stand, SPRACHEN[lang].levelTyp, z.level);
  if (neu > z.level) {
    z.level = neu;
    daten.speichereLevel(lang, neu);
    if (melden) toast(`🎉 Level ${neu} erreicht — neue Lektionen sind frei.`, 5000);
  }
}

// ── Sprachwahl ───────────────────────────────────────────────────────────────

async function zeigeStart() {
  aufraeumen();
  app.innerHTML = `<h1>Sprachen</h1><div class="raster" id="sprachen"></div>
    <div class="knoepfe" style="margin-top:22px">
      <button data-a="liste">🏆 Bestenliste</button>
      <button data-a="einst">⚙ Einstellungen</button>
    </div>`;
  app.querySelector('[data-a=liste]').onclick = zeigeBestenliste;
  app.querySelector('[data-a=einst]').onclick = zeigeEinstellungen;
  const box = app.querySelector('#sprachen');
  for (const [lang, s] of Object.entries(SPRACHEN)) {
    const knopf = document.createElement('button');
    knopf.className = 'sprache kachel';
    knopf.innerHTML = `<div class="gross">${e(s.kurz)}</div><div>${e(s.name)}</div><div class="leise" data-z>lädt …</div>`;
    knopf.onclick = () => zeigeUeberblick(lang);
    box.append(knopf);
    lade(lang).then(z => {
      const jetzt = Date.now();
      knopf.querySelector('[data-z]').textContent =
        `Level ${z.level} · ${faellig(z.items, z.stand, jetzt).length} Wiederholungen · ${lektionen(z.items, z.stand, z.level, Object.keys(s.typen)).length} Lektionen`;
    }).catch(err => { knopf.querySelector('[data-z]').textContent = err.message; });
  }
}

// ── Überblick einer Sprache ──────────────────────────────────────────────────

async function zeigeUeberblick(lang) {
  aufraeumen();
  app.innerHTML = '<p class="leise">Lädt …</p>';
  let z;
  try { z = await lade(lang); } catch (err) { app.innerHTML = `<p>${e(err.message)}</p><button data-a="z">← Zurück</button>`; app.querySelector('button').onclick = zeigeStart; return; }
  const s = SPRACHEN[lang];
  const jetzt = Date.now();
  const nLekt = lektionen(z.items, z.stand, z.level, Object.keys(s.typen)).length;
  const nWdh = faellig(z.items, z.stand, jetzt).length;
  const f = levelFortschritt(z.items, z.stand, s.levelTyp, z.level);
  const v = verteilung(z.items, z.stand);
  const vs = vorschau(z.items, z.stand, jetzt, 24);
  const uhr = t => new Date(t).toLocaleTimeString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  let summe = nWdh;

  const levelItems = z.items.filter(i => !i.ohneLevel && i.level === z.level);
  const kachel = i => {
    const st = z.stand.get(i.key);
    const frei = istFrei(i, z.stand, z.level);
    // gesperrt = grau, frei = blass in Typfarbe, gelernt = Typfarbe, gebrannt = dunkel
    const klasse = st?.burned_at ? 'gebrannt' : st?.started_at ? '' : frei ? 'frei' : 'gesperrt';
    return `<button class="mini typ-${i.typ} ${klasse}" data-key="${e(i.key)}"
      title="${e(st?.started_at ? STUFEN[st.srs].name : frei ? 'Lektion offen' : 'gesperrt')}">${e(anzeige(i))}</button>`;
  };
  const gruppe = (typ, titel) => {
    const l = levelItems.filter(i => i.typ === typ);
    return l.length ? `<h2>${e(titel)} (${l.length})</h2><div class="kacheln">${l.map(kachel).join('')}</div>` : '';
  };

  app.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Sprachen</button><span class="leise">${e(s.name)}</span></div>
    <h1>Level ${z.level}</h1>
    <div class="kachel" style="margin-bottom:12px">
      <div class="zeile zwischen"><span>${e(s.typen[s.levelTyp].titel)} auf Guru</span><span>${f.bestanden} / ${f.noetig} nötig (von ${f.gesamt})</span></div>
      <div class="balken" style="margin-top:8px"><div style="width:${f.noetig ? Math.min(100, 100 * f.bestanden / f.noetig) : 100}%"></div></div>
    </div>
    <div class="zahlen">
      <button class="zahl lektion kachel" data-a="lekt" ${nLekt ? '' : 'disabled'}><b>${nLekt}</b>Lektionen</button>
      <button class="zahl wdh kachel" data-a="wdh" ${nWdh ? '' : 'disabled'}><b>${nWdh}</b>Wiederholungen</button>
    </div>
    ${hatGespraeche(z.items) ? '<div class="knoepfe"><button data-a="gespraeche">💬 Gespräche nach Bereichen</button></div>' : ''}
    <h2>Nächste 24 Stunden</h2>
    <div class="kachel vorschau">${vs.length ? vs.map(x => { summe += x.anzahl; return `<div><span>${e(uhr(x.zeit))}</span><span>+${x.anzahl} (${summe})</span></div>`; }).join('') : '<span class="leise">Nichts Neues fällig.</span>'}</div>
    <h2>Stand</h2>
    <div class="gruppen">
      ${['apprentice', 'guru', 'master', 'enlightened', 'burned'].map(g => `<div style="background:var(--${g})"><b>${v[g]}</b>${g[0].toUpperCase() + g.slice(1)}</div>`).join('')}
    </div>
    ${Object.entries(s.typen).filter(([, t]) => !t.ohneLevel).map(([typ, t]) => gruppe(typ, t.titel)).join('')}
    <div id="detail"></div>`;

  app.querySelector('[data-a=zurueck]').onclick = zeigeStart;
  const ctx = {
    lang, items: z.items, stand: z.stand, get level() { return z.level; },
    zurueck: () => zeigeUeberblick(lang),
    nachSpeichern: () => pruefeLevel(lang),
  };
  app.querySelector('[data-a=lekt]').onclick = () => starteLektionen(app, ctx);
  app.querySelector('[data-a=wdh]').onclick = () => starteWiederholung(app, ctx);
  app.querySelector('[data-a=gespraeche]')?.addEventListener('click', () => zeigeGespraeche(app, ctx));
  app.querySelectorAll('[data-key]').forEach(k => k.onclick = () => {
    const i = z.items.find(x => x.key === k.dataset.key);
    const st = z.stand.get(i.key);
    const naechste = st?.available_at ? `nächste Wiederholung ${uhr(st.available_at)}` : st?.burned_at ? 'gebrannt' : '';
    app.querySelector('#detail').innerHTML = `
      <h2><span class="cjk">${e(anzeige(i))}</span> · ${e(st?.started_at ? STUFEN[st.srs].name : 'noch nicht gelernt')} ${e(naechste)}</h2>
      <div class="kachel info" style="margin:0">${infoHtml(i, z.items)}</div>`;
    app.querySelector('#detail').scrollIntoView({ behavior: 'smooth' });
  });
}

// ── Einstellungen ────────────────────────────────────────────────────────────

async function zeigeEinstellungen() {
  aufraeumen();
  const ein = daten.einstellung();
  const name = await daten.eigenerName().catch(() => '');
  const pedalZeile = (k, titel) => `
    <div class="zeile zwischen"><span>${e(titel)}</span>
      <button class="klein" data-pedal="${k}">Taste: <b>${e(ein.pedal[k].toUpperCase())}</b> — neu belegen</button></div>`;
  app.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Sprachen</button></div>
    <h1>Einstellungen</h1>
    <div class="kachel" style="display:grid;gap:14px">
      <label>Eingabe auf den Karten
        <select name="modus"><option value="tippen">Tippen</option><option value="pedal">Pedal (selbst bewerten)</option></select></label>
      <label>Neue Items pro Lektion
        <input type="number" name="paket" min="1" max="20" value="${ein.paket}"></label>
      <label>Reihenfolge der Wiederholungen
        <select name="reihenfolge"><option value="gemischt">gemischt</option><option value="niedrig-zuerst">niedrige Level zuerst</option></select></label>
      <label class="zeile"><input type="checkbox" name="audioAuto" ${ein.audioAuto ? 'checked' : ''}> Aussprache automatisch abspielen</label>
    </div>
    <h2>Pedal-Tasten</h2>
    <div class="kachel" style="display:grid;gap:10px">
      ${pedalZeile('richtig', 'Aufdecken / Richtig')}
      ${pedalZeile('anhoeren', 'Anhören / Doch richtig')}
      ${pedalZeile('falsch', 'Falsch')}
      <div class="hinweis" id="pedalHinweis"></div>
    </div>
    <h2>Bestenliste</h2>
    <div class="kachel zeile"><input type="text" name="name" maxlength="24" placeholder="Anzeigename" value="${e(name)}" style="flex:1">
      <button data-a="name">Speichern</button></div>
    <div class="knoepfe" style="margin-top:22px"><button data-a="logout">Abmelden</button></div>`;
  app.querySelector('[name=modus]').value = ein.modus;
  app.querySelector('[name=reihenfolge]').value = ein.reihenfolge;
  app.querySelector('[data-a=zurueck]').onclick = zeigeStart;
  for (const n of ['modus', 'reihenfolge']) app.querySelector(`[name=${n}]`).onchange = ev => daten.speichereEinstellungen({ [n]: ev.target.value });
  app.querySelector('[name=paket]').onchange = ev => daten.speichereEinstellungen({ paket: Math.max(1, Math.min(20, Number(ev.target.value) || 5)) });
  app.querySelector('[name=audioAuto]').onchange = ev => daten.speichereEinstellungen({ audioAuto: ev.target.checked });
  app.querySelector('[data-a=name]').onclick = async () => {
    try { await daten.setzeName(app.querySelector('[name=name]').value); toast('Name gespeichert'); } catch (err) { toast(err.message); }
  };
  app.querySelector('[data-a=logout]').onclick = async () => { await logout(); location.reload(); };
  app.querySelectorAll('[data-pedal]').forEach(k => k.onclick = () => {
    const hinweis = app.querySelector('#pedalHinweis');
    hinweis.textContent = 'Jetzt das Pedal (oder die Taste) drücken …';
    const fang = ev => {
      ev.preventDefault();
      removeEventListener('keydown', fang, true);
      const taste = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
      daten.speichereEinstellungen({ pedal: { ...daten.einstellung().pedal, [k.dataset.pedal]: taste } });
      zeigeEinstellungen();
    };
    addEventListener('keydown', fang, true);
  });
}

// ── Bestenliste ──────────────────────────────────────────────────────────────

async function zeigeBestenliste() {
  aufraeumen();
  app.innerHTML = '<p class="leise">Lädt …</p>';
  let zeilen = [];
  try { zeilen = await daten.rangliste(); } catch (err) { zeilen = null; app.innerHTML = `<p>${e(err.message)}</p>`; }
  const html = Object.entries(SPRACHEN).map(([lang, s]) => {
    const l = (zeilen || []).filter(z => z.lang === lang).sort((a, b) => b.level - a.level || b.guru - a.guru);
    if (!l.length) return '';
    return `<h2>${e(s.name)}</h2><div class="kachel"><table>
      <tr><th>Name</th><th>Level</th><th>gelernt</th><th>Guru+</th><th>gebrannt</th></tr>
      ${l.map(z => `<tr><td>${e(z.name)}</td><td>${z.level}</td><td>${z.gelernt}</td><td>${z.guru}</td><td>${z.gebrannt}</td></tr>`).join('')}
    </table></div>`;
  }).join('');
  app.innerHTML = `<div class="kopf"><button class="klein" data-a="zurueck">← Sprachen</button></div>
    <h1>Bestenliste</h1>${html || '<p class="leise">Noch keine Einträge.</p>'}`;
  app.querySelector('[data-a=zurueck]').onclick = zeigeStart;
}

supabase.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') zeigeLogin(); });
start();
