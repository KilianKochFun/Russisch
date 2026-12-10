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
import { SPRACHEN, anzeige } from './sprachen.js';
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
        <div class="vorn"><span class="typ">${e(SPRACHEN[ctx.lang].typen[item.typ].titel)}</span>
          <div class="zeichen ${/^[\p{Script=Latin}\s\/\-]+$/u.test(anzeige(item)) ? 'latein' : [...anzeige(item)].length > 2 ? 'lang' : ''}">${e(anzeige(item))}</div></div>
        <div class="antwort"><div class="info" style="border:0;margin:0;padding:0">${infoHtml(item, ctx.items)}</div></div>
      </div>
      <div class="knoepfe">
        <button data-a="zurueck" ${i === 0 ? 'disabled' : ''}>← Zurück</button>
        ${ton ? '<button data-a="hoeren">🔊 Anhören</button>' : ''}
        <button class="haupt" data-a="weiter">${i === paket.length - 1 ? 'Quiz starten →' : 'Weiter →'}</button>
      </div>`;
    if (ton && einstellung().audioAuto) spiele(ton, SPRACHEN[ctx.lang].audio);
    ziel.querySelectorAll('[data-a]').forEach(k => k.onclick = () => ({
      ende: ctx.zurueck,
      zurueck: () => { i--; vorstellen(); },
      weiter: () => { if (i < paket.length - 1) { i++; vorstellen(); } else quiz(); },
      hoeren: () => spiele(ton, SPRACHEN[ctx.lang].audio),
    })[k.dataset.a]());
    const p = einstellung().modus === 'pedal' ? einstellung().pedal : {};
    setzeTasten(ev => {
      const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
      if (k === 'ArrowRight' || k === 'Enter' || k === p.richtig) { ev.preventDefault(); ziel.querySelector('[data-a=weiter]').click(); }
      else if ((k === 'ArrowLeft' || k === p.falsch) && i > 0) { ev.preventDefault(); i--; vorstellen(); }
      else if (k === p.anhoeren && ton) { ev.preventDefault(); spiele(ton, SPRACHEN[ctx.lang].audio); }
    });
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
    ohneNachfrage: true,
    fertig: r => fertig.push(r),
    ende: () => zusammenfassung(ziel, ctx, `${fertig.length} Items geübt`, fertig, {
      unterzeile: 'Üben ändert nichts am SRS.',
      nochmal: 'Nochmal üben',
      nochmalAktion: () => starteUeben(ziel, ctx, items, name),
    }),
  });
}

// ── Gemeinsame Fragen-Schleife ───────────────────────────────────────────────

let tastenExtra = null;
addEventListener('keydown', ev => { if (tastenExtra) tastenExtra(ev); });
function setzeTasten(f) { tastenExtra = f; }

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
    ziel.querySelector('[data-a=ende]').onclick = () => {
      if (!opt.ohneNachfrage && sitzung.angefangen && !confirm('Angefangene Items (eine Frage schon beantwortet) werden nicht gespeichert. Trotzdem aufhören?')) return;
      aufraeumen(); ctx.zurueck();
    };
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
    const k = `<span class="mini typ-${x.item.typ}">${e(anzeige(x.item))}</span>`;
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
      <button data-a="zurueck">← Überblick</button>
      ${nochmal ? `<button class="haupt" data-a="nochmal">${e(nochmal)}</button>` : ''}
    </div>`;
  ziel.querySelector('[data-a=zurueck]').onclick = ctx.zurueck;
  const n = ziel.querySelector('[data-a=nochmal]');
  if (n) n.onclick = nochmalAktion;
}
