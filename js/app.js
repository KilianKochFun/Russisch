// Einstieg: Anmeldung, Sprachwahl, Überblick je Sprache, Einstellungen, Bestenliste.

import { escapeHtml as e } from './html.js';
import { supabase, getSession, login, logout } from './supabase.js';
import { SPRACHEN, anzeige } from './sprachen.js';
import { STUFEN } from './srs.js';
import { lektionen, faellig, fragenZahl, neuesLevel, hoechstesLevel } from './freischalten.js';
import { lektionenHeute, sperrGrund, kuerzlicheFehler, wackelkandidaten } from './statistik.js';
import { WIDGETS, BRAUCHT_STATISTIK, widgetListe, widgetHtml, kachel } from './widgets.js';
import * as daten from './daten.js';
import { starteLektionen, starteWiederholung, starteUeben } from './lernen.js';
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

function zeigeLogin(fehler = '') {
  aufraeumen();
  app.innerHTML = `
    <div style="text-align:center;margin:40px 0 24px">
      <img src="icon.svg" alt="" width="72" height="72">
      <h1 style="margin:10px 0 4px">Sprachen lernen</h1>
      <div class="leise">Mandarin (Taiwan) · Kurdisch</div>
    </div>
    <form id="f" class="kachel" style="display:grid;gap:12px;max-width:420px;margin:0 auto">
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
  app.querySelector('[data-a=einst]').onclick = () => zeigeEinstellungen();
  const box = app.querySelector('#sprachen');
  for (const [lang, s] of Object.entries(SPRACHEN)) {
    const knopf = document.createElement('button');
    knopf.className = 'sprache kachel';
    knopf.innerHTML = `<div class="gross">${e(s.kurz)}</div><div>${e(s.name)}</div><div class="leise" data-z>lädt …</div>`;
    knopf.onclick = () => zeigeUeberblick(lang);
    box.append(knopf);
    lade(lang).then(z => {
      const n = zahlen(lang);
      knopf.querySelector('[data-z]').textContent = `Level ${z.level} · ${n.nWdh} Wiederholungen · ${n.nLekt} Lektionen`;
    }).catch(err => { knopf.querySelector('[data-z]').textContent = err.message; });
  }
}

// ── Überblick einer Sprache ──────────────────────────────────────────────────

const ansichtLevel = {};   // lang → Level, das das Level-Widget gerade zeigt
let neuZeichnen = null;    // Timer: Überblick neu zeichnen, sobald etwas fällig wird

async function zeigeUeberblick(lang) {
  aufraeumen();
  clearTimeout(neuZeichnen);
  if (!app.querySelector('.widgets')) app.innerHTML = '<p class="leise">Lädt …</p>';
  let z;
  try { z = await lade(lang); } catch (err) { app.innerHTML = `<p>${e(err.message)}</p><button data-a="z">← Zurück</button>`; app.querySelector('button').onclick = zeigeStart; return; }
  const s = SPRACHEN[lang];
  const jetzt = Date.now();
  const { offen, rest, nLekt, nWdh } = zahlen(lang);
  const max = hoechstesLevel(z.items);
  if (!ansichtLevel[lang] || ansichtLevel[lang] > max) ansichtLevel[lang] = z.level;
  const d = { lang, s, items: z.items, stand: z.stand, level: z.level, jetzt, stat: z.stat || null, ansichtLevel: ansichtLevel[lang] };
  const liste = widgetListe(daten.einstellung().widgets).filter(w => w.an);
  const limitText = Number.isFinite(rest) && offen ? `<small>${rest ? `heute noch ${rest}` : 'Tageslimit erreicht'}</small>` : '';

  app.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Sprachen</button><span class="leise">${e(s.name)}</span></div>
    <h1>Level ${z.level}</h1>
    <div class="widgets" data-lang="${e(lang)}">
      <section class="kachel widget breit lernen">
        <div class="zahlen">
          <button class="zahl lektion" data-a="lekt" ${nLekt ? '' : 'disabled'}><b>${nLekt}</b>Lektionen${limitText}</button>
          <button class="zahl wdh" data-a="wdh" ${nWdh ? '' : 'disabled'}><b>${nWdh}</b>Wiederholungen</button>
        </div>
        ${hatGespraeche(z.items) ? '<button class="breit-knopf" data-a="gespraeche">💬 Gespräche nach Bereichen</button>' : ''}
      </section>
      ${liste.map(w => widgetHtml(w.id, d)).join('')}
    </div>
    <div class="knoepfe" style="margin-top:16px"><button data-a="anpassen">⚙ Überblick anpassen</button></div>`;

  const ctx = {
    lang, items: z.items, stand: z.stand, get level() { return z.level; },
    zurueck: () => zeigeUeberblick(lang),
    nachSpeichern: () => pruefeLevel(lang),
    lektionenRest: () => zahlen(lang).rest,
  };
  const box = app.querySelector('.widgets');
  const ersetze = id => { const el = box.querySelector(`[data-w="${id}"]`); if (el) el.outerHTML = widgetHtml(id, d); };
  app.querySelector('[data-a=zurueck]').onclick = zeigeStart;
  app.querySelector('[data-a=lekt]').onclick = () => starteLektionen(app, ctx);
  app.querySelector('[data-a=wdh]').onclick = () => starteWiederholung(app, ctx);
  app.querySelector('[data-a=gespraeche]')?.addEventListener('click', () => zeigeGespraeche(app, ctx));
  app.querySelector('[data-a=anpassen]').onclick = () => zeigeEinstellungen({ zurueck: () => zeigeUeberblick(lang), springe: 'widgets' });
  box.addEventListener('click', ev => {
    const k = ev.target.closest('[data-key]');
    if (k) return zeigeDetail(lang, k.dataset.key);
    const a = ev.target.closest('[data-w-a]');
    if (!a) return;
    const was = a.dataset.wA;
    if (was === 'level-' || was === 'level+') {
      ansichtLevel[lang] = Math.max(1, Math.min(max, ansichtLevel[lang] + (was === 'level+' ? 1 : -1)));
      d.ansichtLevel = ansichtLevel[lang];
      ersetze('level');
    } else if (was === 'tag') {
      box.querySelector('#tagInfo').textContent = a.title;
    } else if (was === 'ueben-fehler' && z.stat?.items) {
      starteUeben(app, ctx, kuerzlicheFehler(z.items, z.stand, z.stat.items, Date.now()), 'Fehler üben');
    } else if (was === 'ueben-wackel' && z.stat?.items) {
      starteUeben(app, ctx, wackelkandidaten(z.items, z.stand, z.stat.items).map(x => x.item), 'Wackelkandidaten');
    }
  });

  // Statistik nachladen (erst die Warteschlange abschicken, damit die eben
  // gemachte Runde schon mitzählt). Bis dahin stehen die alten Zahlen da.
  if (liste.some(w => BRAUCHT_STATISTIK.has(w.id))) {
    daten.abschicken().catch(() => {})
      .then(() => daten.ladeStatistik(lang))
      .then(st => { z.stat = st; }, () => { if (!z.stat) z.stat = 'fehler'; })
      .then(() => {
        if (!box.isConnected) return;
        d.stat = z.stat;
        for (const w of liste) if (BRAUCHT_STATISTIK.has(w.id)) ersetze(w.id);
      });
  }

  // Wird während der Überblick offen ist etwas fällig, Zahlen neu zeichnen.
  const naechster = Math.min(...[...z.stand.values()].filter(x => x.srs >= 1 && x.srs <= 8 && x.available_at > jetzt).map(x => x.available_at));
  if (Number.isFinite(naechster)) {
    neuZeichnen = setTimeout(() => {
      if (box.isConnected && !document.querySelector('.overlay')) zeigeUeberblick(lang);
    }, Math.min(naechster - jetzt + 1000, 3600e3));
  }
}

// Lektionen (mit Tageslimit) und Wiederholungen (Fragen) einer Sprache.
function zahlen(lang) {
  const z = zustand[lang], s = SPRACHEN[lang], jetzt = Date.now();
  const limit = daten.einstellung().tageslimit;
  const offen = lektionen(z.items, z.stand, z.level, Object.keys(s.typen)).length;
  const rest = limit > 0 ? Math.max(0, limit - lektionenHeute(z.items, z.stand, jetzt)) : Infinity;
  return { offen, rest, nLekt: Math.min(offen, rest), nWdh: fragenZahl(faellig(z.items, z.stand, jetzt)) };
}

// Details zu einem Item als Fenster über dem Überblick.
function zeigeDetail(lang, key) {
  const z = zustand[lang];
  const i = z.items.find(x => x.key === key);
  if (!i) return;
  const st = z.stand.get(i.key);
  const gelernt = !!st?.started_at;
  const uhr = t => new Date(t).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  let status, fehlt = '';
  if (st?.burned_at) status = 'Gebrannt, kommt nicht mehr.';
  else if (st?.available_at) status = st.available_at <= Date.now() ? 'Jetzt fällig.' : `Nächste Wiederholung: ${uhr(st.available_at)}.`;
  else {
    const g = sperrGrund(i, z.stand, z.level);
    if (!g) status = 'Kommt in den Lektionen.';
    else if (g.level) status = `Gesperrt: kommt mit Level ${g.level}.`;
    else {
      status = 'Gesperrt: Diese müssen erst einmal auf Guru:';
      const nachKey = new Map(z.items.map(x => [x.key, x]));
      fehlt = `<div class="kacheln" style="margin:8px 0 4px">${g.fehlt.map(k => nachKey.get(k)).filter(Boolean)
        .map(x => kachel(x, { stand: z.stand, level: z.level }, e(x.d.name || x.d.de || ''))).join('')}</div>`;
    }
  }
  document.querySelector('.overlay')?.remove();
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `
    <div class="kachel blatt detail typ-${e(i.typ)}" role="dialog" aria-modal="true">
      <div class="zeile zwischen">
        <span class="zeile" style="gap:12px"><span class="detail-zeichen">${e(anzeige(i))}</span><span class="leise">${e(SPRACHEN[lang].typen[i.typ].titel)}</span></span>
        <span class="zeile">
          <span class="plakette" style="background:var(--${gelernt ? STUFEN[st.srs].gruppe : 'burned'})">${e(gelernt ? STUFEN[st.srs].name : 'nicht gelernt')}</span>
          <button class="klein rund" data-a="zu" aria-label="Schließen">✕</button>
        </span>
      </div>
      <div class="leise" style="margin:6px 0 4px">${e(status)}</div>${fehlt}
      <div class="info" style="margin-top:10px">${infoHtml(i, z.items)}</div>
    </div>`;
  const zu = () => { o.remove(); removeEventListener('keydown', taste); };
  const taste = ev => { if (ev.key === 'Escape') zu(); };
  addEventListener('keydown', taste);
  o.addEventListener('click', ev => {
    if (ev.target === o || ev.target.closest('[data-a=zu]')) return zu();
    const k = ev.target.closest('[data-key]');
    if (k) { zu(); zeigeDetail(lang, k.dataset.key); }
  });
  document.body.append(o);
  o.querySelector('[data-a=zu]').focus();
}

// Kommt man zurück in die App (anderes Gerät hat gelernt, Zeit ist vergangen),
// Stand neu holen — aber nur auf Sprachwahl und Überblick, nie mitten in einer Runde.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !daten.aktuellerNutzer()) return;
  if (!app.querySelector('.widgets, #sprachen')) return;
  await daten.abschicken().catch(() => {});
  for (const lang of Object.keys(zustand)) {
    try {
      zustand[lang].stand = await daten.ladeStand(lang);
      zustand[lang].level = Math.max(zustand[lang].level, await daten.ladeLevel(lang));
    } catch {}
  }
  const box = app.querySelector('.widgets');
  if (box) zeigeUeberblick(box.dataset.lang);
  else if (app.querySelector('#sprachen')) zeigeStart();
});

// ── Einstellungen ────────────────────────────────────────────────────────────

// opt: { zurueck (Standard: Sprachwahl), springe: 'widgets' }
async function zeigeEinstellungen(opt = {}) {
  aufraeumen();
  const zurueck = opt.zurueck || zeigeStart;
  const ein = daten.einstellung();
  const name = await daten.eigenerName().catch(() => '');
  const widgets = widgetListe(ein.widgets);
  const titel = Object.fromEntries(WIDGETS.map(w => [w.id, w.titel]));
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
    </div>
    <h2 id="widgets">Überblick</h2>
    <div class="kachel" style="display:grid;gap:6px">
      ${widgets.map((w, n) => `
        <div class="widget-zeile">
          <label class="zeile"><input type="checkbox" data-w-an="${w.id}" ${w.an ? 'checked' : ''}> ${e(titel[w.id])}</label>
          <span class="zeile" style="gap:6px">
            <button class="klein" data-w-hoch="${n}" ${n === 0 ? 'disabled' : ''} aria-label="nach oben">↑</button>
            <button class="klein" data-w-runter="${n}" ${n === widgets.length - 1 ? 'disabled' : ''} aria-label="nach unten">↓</button>
          </span>
        </div>`).join('')}
      <div class="leise klein-text">„Lernen“ (Lektionen, Wiederholungen, Gespräche) steht immer oben. Gilt auf allen Geräten.</div>
    </div>
    <h2>Pedal-Tasten</h2>
    <div class="kachel" style="display:grid;gap:10px">
      ${pedalZeile('richtig', 1, 'Aufdecken / Richtig')}
      ${pedalZeile('anhoeren', 2, 'Anhören / Doch richtig')}
      ${pedalZeile('falsch', 3, 'Falsch')}
      <div class="leise" id="pedalHinweis" style="font-size:.9rem">Zum Ändern die Taste antippen und dann das Pedal drücken.</div>
    </div>
    <h2>Bestenliste</h2>
    <div class="kachel zeile"><input type="text" name="name" maxlength="24" placeholder="Anzeigename" value="${e(name)}" style="flex:1">
      <button data-a="name">Speichern</button></div>
    <div class="knoepfe" style="margin-top:22px"><button data-a="logout">Abmelden</button></div>`;
  const neu = () => zeigeEinstellungen({ ...opt, springe: null });
  app.querySelector('[name=modus]').value = ein.modus;
  app.querySelector('[name=reihenfolge]').value = ein.reihenfolge;
  app.querySelector('[data-a=zurueck]').onclick = zurueck;
  for (const n of ['modus', 'reihenfolge']) app.querySelector(`[name=${n}]`).onchange = ev => daten.speichereEinstellungen({ [n]: ev.target.value });
  app.querySelector('[name=paket]').onchange = ev => daten.speichereEinstellungen({ paket: Math.max(1, Math.min(20, Number(ev.target.value) || 5)) });
  app.querySelector('[name=tageslimit]').onchange = ev => daten.speichereEinstellungen({ tageslimit: Math.max(0, Math.min(500, Math.floor(Number(ev.target.value)) || 0)) });
  app.querySelector('[name=audioAuto]').onchange = ev => daten.speichereEinstellungen({ audioAuto: ev.target.checked });
  const speichereWidgets = l => { daten.speichereEinstellungen({ widgets: l }); neu(); };
  app.querySelectorAll('[data-w-an]').forEach(k => k.onchange = () =>
    speichereWidgets(widgets.map(w => w.id === k.dataset.wAn ? { ...w, an: k.checked } : w)));
  const tausche = (a, b) => { const l = [...widgets]; [l[a], l[b]] = [l[b], l[a]]; speichereWidgets(l); };
  app.querySelectorAll('[data-w-hoch]').forEach(k => k.onclick = () => tausche(+k.dataset.wHoch, +k.dataset.wHoch - 1));
  app.querySelectorAll('[data-w-runter]').forEach(k => k.onclick = () => tausche(+k.dataset.wRunter, +k.dataset.wRunter + 1));
  app.querySelector('[data-a=name]').onclick = async () => {
    try { await daten.setzeName(app.querySelector('[name=name]').value); toast('Name gespeichert'); } catch (err) { toast(err.message); }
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
  if (opt.springe) app.querySelector('#' + opt.springe)?.scrollIntoView();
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
