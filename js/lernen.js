// Lektionen und Wiederholungen.
//
// Lektion (wie bei WaniKani): ein Paket neuer Items wird vorgestellt, danach
// kommt ein Quiz. Im Quiz zählen Fehler nicht; ein Item ist gelernt, sobald
// alle seine Fragen einmal richtig waren — dann Stufe 1, erste Wiederholung
// nach 4 h (Level 1–2: 2 h).
//
// Wiederholung: alle fälligen Items, Fragen getrennt und gemischt. Ist ein
// Item fertig, wird es sofort nach der WaniKani-Formel ausgewertet und
// gespeichert. Wer mittendrin aufhört, verliert nur die angefangenen Items.

import { escapeHtml as e } from './html.js';
import { SPRACHEN, anzeigeHtml, zeichenKlasse, typName } from './sprachen.js';
import { lektionen, faellig } from './freischalten.js';
import { neueSitzung, ordne } from './sitzung.js';
import { nachLektion, nachWiederholung, STUFEN } from './srs.js';
import { zeigeKarte, aufraeumen } from './karte.js';
import { infoHtml, audioText } from './info.js';
import { spiele } from './audio.js';
import { einstellung, speichereEinstellungen, speichereZustand, protokolliere } from './daten.js';

const typReihenfolge = lang => Object.keys(SPRACHEN[lang].typen);

// ctx: { lang, items, stand, level, zurueck(), nachSpeichern(), lektionenRest() }

// ── Lektionen ────────────────────────────────────────────────────────────────

// `quelle` liefert die offenen Items; Standard sind die normalen Lektionen,
// der Gespräche-Bildschirm übergibt die Sätze eines Bereichs.
export function starteLektionen(ziel, ctx, quelle = null) {
  // Normale Lektionen halten sich an das Tageslimit (lektionenRest), Sätze nicht.
  const offeneItems = quelle || (() => lektionen(ctx.items, ctx.stand, ctx.level, typReihenfolge(ctx.lang)).slice(0, ctx.lektionenRest?.() ?? Infinity));
  const paket = offeneItems().slice(0, einstellung().paket);
  if (!paket.length) return ctx.zurueck();
  let i = 0;

  const vorstellen = () => {
    aufraeumen();
    const item = paket[i];
    const ton = audioText(item, ctx.lang);
    ziel.innerHTML = `
      <div class="kopf"><button class="klein" data-a="ende">← Überblick</button>
        <span class="leise">Lektion ${i + 1} / ${paket.length}</span></div>
      <div class="karte typ-${item.typ}">
        <div class="vorn"><span class="typ">${e(typName(ctx.lang, item.typ))}</span>
          <div class="zeichen ${zeichenKlasse(item)}">${anzeigeHtml(item)}</div></div>
        <div class="antwort"><div class="info" style="border:0;margin:0;padding:0">${infoHtml(item, ctx.items)}</div></div>
      </div>
      <div class="knoepfe">
        <button data-a="zurueck" ${i === 0 ? 'disabled' : ''}>← Zurück ${tasteHtml('falsch')}</button>
        ${ton ? `<button data-a="hoeren">🔊 Anhören ${tasteHtml('anhoeren')}</button>` : ''}
        <button class="haupt" data-a="weiter">${i === paket.length - 1 ? 'Quiz starten →' : 'Weiter →'} ${tasteHtml('richtig')}</button>
      </div>`;
    if (ton && einstellung().audioAuto) spiele(ton, SPRACHEN[ctx.lang].audio);
    ziel.querySelectorAll('[data-a]').forEach(k => k.onclick = () => ({
      ende: ctx.zurueck,
      zurueck: () => { i--; vorstellen(); },
      weiter: () => { if (i < paket.length - 1) { i++; vorstellen(); } else quiz(); },
      hoeren: () => spiele(ton, SPRACHEN[ctx.lang].audio),
    })[k.dataset.a]());
    // In der Lektion gehen die Pedale immer (auch im Tipp-Modus — hier wird nichts getippt).
    const p = einstellung().pedal;
    const weiterKnopf = ziel.querySelector('[data-a=weiter]');
    setzeTasten(ev => {
      const k = tasteVon(ev);
      if (k === 'ArrowRight' || k === 'Enter' || k === p.richtig) { ev.preventDefault(); weiterKnopf.click(); }
      else if ((k === 'ArrowLeft' || k === p.falsch) && i > 0) { ev.preventDefault(); i--; vorstellen(); }
      else if (k === p.anhoeren && ton) { ev.preventDefault(); spiele(ton, SPRACHEN[ctx.lang].audio); }
    }, weiterKnopf);
  };

  const quiz = () => {
    const sitzung = neueSitzung(ordne(paket));
    let gelernt = 0;
    fragenSchleife(ziel, ctx, sitzung, {
      titel: () => `Quiz · ${gelernt} / ${paket.length}`,
      fertig: ({ item }) => {
        speichereZustand(ctx.lang, ctx.stand, item.key, nachLektion(item.level, Date.now()));
        gelernt++;
        ctx.nachSpeichern();
      },
      ende: () => zusammenfassung(ziel, ctx, `${gelernt} neue Items gelernt`, paket.map(i => ({ item: i, fehler: 0 })), {
        nochmal: offeneItems().length ? 'Weitere Lektionen' : null,
        nochmalAktion: () => starteLektionen(ziel, ctx, quelle),
      }),
    });
  };

  vorstellen();
}

// ── Wiederholungen ───────────────────────────────────────────────────────────

export function starteWiederholung(ziel, ctx) {
  const liste = ordne(faellig(ctx.items, ctx.stand, Date.now()), einstellung().reihenfolge);
  if (!liste.length) return ctx.zurueck();
  const sitzung = neueSitzung(liste);
  const erledigt = [];
  let antworten = 0, richtigeAntworten = 0, letzte = null;
  fragenSchleife(ziel, ctx, sitzung, {
    titel: () => `${sitzung.offeneFragen} übrig · ${antworten ? Math.round(100 * richtigeAntworten / antworten) : 100} %`,
    abschluss: true,
    // Jede Antwort ins Protokoll (Statistik); „Doch richtig“ korrigiert dieselbe Zeile.
    zaehle: (richtig, f) => {
      antworten++; if (richtig) richtigeAntworten++;
      letzte = protokolliere(ctx.lang, f.item.key, f.frage, richtig);
    },
    doch: f => {
      richtigeAntworten++;
      if (letzte?.item_key === f.item.key && letzte.frage === f.frage) letzte = protokolliere(ctx.lang, f.item.key, f.frage, true, letzte);
    },
    fertig: ({ item, fehler }) => {
      const alt = ctx.stand.get(item.key);
      const neu = nachWiederholung(alt, item.level, fehler, Date.now());
      speichereZustand(ctx.lang, ctx.stand, item.key, neu);
      erledigt.push({ item, fehler, von: alt.srs, nach: neu.srs });
      ctx.nachSpeichern();
    },
    ende: () => zusammenfassung(ziel, ctx, `${erledigt.length} Items wiederholt`, erledigt, {
      unterzeile: antworten ? `${richtigeAntworten} von ${antworten} Antworten richtig (${Math.round(100 * richtigeAntworten / antworten)} %)` : '',
      nochmal: faellig(ctx.items, ctx.stand, Date.now()).length ? 'Weitere Wiederholungen' : null,
      nochmalAktion: () => starteWiederholung(ziel, ctx),
    }),
  });
}

// ── Nachüben ─────────────────────────────────────────────────────────────────

// Kürzliche Fehler oder Wackelkandidaten noch einmal durchgehen — ohne
// Einfluss aufs SRS und ohne Protokoll (wie „Extra Study“ bei WaniKani).
export function starteUeben(ziel, ctx, items, name) {
  if (!items.length) return ctx.zurueck();
  const sitzung = neueSitzung(ordne(items));
  const fertig = [];
  fragenSchleife(ziel, ctx, sitzung, {
    titel: () => `${name} · ${sitzung.offeneFragen} übrig`,
    fertig: r => fertig.push(r),
    ende: () => zusammenfassung(ziel, ctx, `${fertig.length} Items geübt`, fertig, {
      unterzeile: 'Üben ändert nichts am SRS.',
      nochmal: 'Nochmal üben',
      nochmalAktion: () => starteUeben(ziel, ctx, items, name),
    }),
  });
}

// ── Gemeinsame Fragen-Schleife ───────────────────────────────────────────────

// Pedale/Tasten gelten nur, solange der Bildschirm, für den sie gesetzt wurden,
// noch zu sehen ist (`fuer`). Vorher löste z. B. Enter im Überblick noch
// „Weiter“ einer verlassenen Lektion aus.
let tastenExtra = null, tastenFuer = null;
// Ein Tastendruck löst nur EINE Aktion aus: Hat die Karte ihn schon verarbeitet
// (preventDefault), nicht noch einmal — sonst startete das letzte A im Quiz
// gleich die nächste Runde auf der Zusammenfassung.
addEventListener('keydown', ev => {
  if (!tastenExtra || ev.defaultPrevented) return;
  if (tastenFuer && !tastenFuer.isConnected) { tastenExtra = null; return; }
  tastenExtra(ev);
});
function setzeTasten(f, fuer = null) { tastenExtra = f; tastenFuer = fuer; }
const tasteVon = ev => (ev.key.length === 1 ? ev.key.toLowerCase() : ev.key);
const tasteHtml = k => `<span class="taste">${e(einstellung().pedal[k].toUpperCase())}</span>`;

function fragenSchleife(ziel, ctx, sitzung, opt) {
  setzeTasten(null);
  let frage = sitzung.naechste();

  const zeige = () => {
    if (!frage) { aufraeumen(); return opt.ende(); }
    const oben = `
      <div class="kopf sitzung-kopf">
        <button class="klein rund" data-a="ende" title="Zum Überblick">✕</button>
        <span class="leise">${e(opt.titel())}</span>
        ${opt.abschluss ? `<button class="klein" data-a="abschluss" ${sitzung.imAbschluss ? 'disabled' : ''}>${sitzung.imAbschluss ? 'schließt ab …' : 'Abschluss'}</button>` : '<span class="rund"></span>'}
      </div>`;
    zeigeKarte(ziel, {
      item: frage.item, frage: frage.frage, lang: ctx.lang, alle: ctx.items,
      modus: einstellung().modus, oben,
      onAntwort: richtig => {
        opt.zaehle?.(richtig, frage);
        const r = sitzung.antwort(richtig);
        if (r.fertig) opt.fertig(r.fertig);
      },
      onDochRichtig: () => {
        opt.doch?.(frage);
        const r = sitzung.dochRichtig();
        if (r.fertig) opt.fertig(r.fertig);
      },
      onWeiter: () => { frage = sitzung.naechste(); zeige(); },
      onModus: neu => { speichereEinstellungen({ modus: neu }); zeige(); },
    });
    // Ohne Nachfrage: Fertige Items sind schon gespeichert; ein angefangenes
    // (nur eine Frage beantwortet) bleibt einfach offen und kommt wieder.
    ziel.querySelector('[data-a=ende]').onclick = () => { aufraeumen(); ctx.zurueck(); };
    const ab = ziel.querySelector('[data-a=abschluss]');
    if (ab) ab.onclick = () => { sitzung.abschliessen(); ab.disabled = true; ab.textContent = 'schließt ab …'; };
  };
  zeige();
}

function zusammenfassung(ziel, ctx, titel, liste, { unterzeile = '', nochmal, nochmalAktion }) {
  setzeTasten(null);
  const gut = liste.filter(x => !x.fehler), schlecht = liste.filter(x => x.fehler);
  // Unter jeder Kachel die neue Stufe mit Pfeil — auch auf dem Tablet sichtbar.
  const kachel = x => {
    const k = `<span class="mini typ-${x.item.typ}">${anzeigeHtml(x.item)}</span>`;
    if (x.von == null) return k;
    const pfeil = x.nach > x.von ? '<span class="hoch">↑</span>' : x.nach < x.von ? '<span class="runter">↓</span>' : '';
    return `<span class="mini-box">${k}<small>${pfeil} ${e(STUFEN[x.nach].name)}</small></span>`;
  };
  ziel.innerHTML = `
    <h1>${e(titel)}</h1>
    ${unterzeile ? `<p class="leise">${e(unterzeile)}</p>` : ''}
    ${schlecht.length ? `<h2>Mit Fehlern (${schlecht.length})</h2><div class="kacheln">${schlecht.map(kachel).join('')}</div>` : ''}
    ${gut.length ? `<h2>Richtig (${gut.length})</h2><div class="kacheln">${gut.map(kachel).join('')}</div>` : ''}
    <div class="knoepfe" style="margin-top:22px">
      <button data-a="zurueck">← Überblick ${tasteHtml(nochmal ? 'falsch' : 'richtig')}</button>
      ${nochmal ? `<button class="haupt" data-a="nochmal">${e(nochmal)} ${tasteHtml('richtig')}</button>` : ''}
    </div>`;
  ziel.querySelector('[data-a=zurueck]').onclick = ctx.zurueck;
  const n = ziel.querySelector('[data-a=nochmal]');
  if (n) n.onclick = nochmalAktion;
  // Pedale: A = nächste Runde (gibt es keine, zum Überblick), C = Überblick.
  const p = einstellung().pedal;
  setzeTasten(ev => {
    const k = tasteVon(ev);
    if (k === p.richtig || k === 'Enter') { ev.preventDefault(); (n ? nochmalAktion : ctx.zurueck)(); }
    else if (k === p.falsch || k === 'Escape') { ev.preventDefault(); ctx.zurueck(); }
  }, ziel.querySelector('[data-a=zurueck]'));
}
