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
import { audioText } from './info.js';
import { itemSeite, tipptGerade } from './itemseite.js';
import { beispielListe } from './saetze.js';
import { spiele, vorladen } from './audio.js';
import { einstellung, speichereEinstellungen, speichereZustand, protokolliere } from './daten.js';

const typReihenfolge = lang => Object.keys(SPRACHEN[lang].typen);
const UNGELERNT = { srs: 0, started_at: null, passed_at: null, burned_at: null, available_at: null };

// ctx: { lang, items (alle der Sprache), auswahl (nur die des Bereichs; für
//        Wiederholungen), stand, level, zurueck(), nachSpeichern(), lektionenRest() }

// ── Lektionen ────────────────────────────────────────────────────────────────

// `quelle` liefert die offenen Items; Standard sind die Vokabel-Lektionen, der
// Bereich Gespräche übergibt seine Muster und Wörter.
export function starteLektionen(ziel, ctx, quelle = null) {
  // Vokabeln halten sich an das Tageslimit (lektionenRest), Gespräche nicht.
  const offeneItems = quelle || (() => lektionen(ctx.items, ctx.stand, ctx.level, typReihenfolge(ctx.lang)).slice(0, ctx.lektionenRest?.() ?? Infinity));
  const paket = offeneItems().slice(0, einstellung().paket);
  if (!paket.length) return ctx.zurueck();
  // Ton der ganzen Runde (Items und Beispielsätze) schon im Hintergrund laden
  vorladen(paket.flatMap(i => [audioText(i, ctx.lang), ...beispielListe(i, ctx.items).map(s => s.zh)]), SPRACHEN[ctx.lang].audio);
  let i = 0;

  // Vorstellung wie bei WaniKani: Vollbild-Ansicht mit Reitern (itemseite.js).
  // Pedale wie ihre Lage (Kilian, 13.12.2026): links A/← zurück, rechts
  // C/→/Enter nächster Reiter, nach dem letzten nächstes Item, nach dem
  // letzten Item das Quiz; Mitte B anhören.
  let reiterStart = 0;
  const vorstellen = () => {
    aufraeumen();
    const item = paket[i];
    const ton = audioText(item, ctx.lang);
    const fuss = `
      <div class="is-fuss">
        <div class="is-paket">${paket.map((x, n) => `<button class="mini typ-${x.typ}${n === i ? ' aktuell' : ''}" data-paket="${n}">${anzeigeHtml(x)}</button>`).join('')}</div>
        <button class="haupt" data-a="quiz">Quiz →</button>
      </div>
      <div class="leise klein-text is-tasten">${tasteHtml('richtig')} zurück · ${tasteHtml('anhoeren')} anhören · ${tasteHtml('falsch')} weiter</div>`;
    const seite = itemSeite(ziel, item, ctx, {
      kopfLinks: '<button class="klein" data-a="ende">← Überblick</button>',
      untertitel: `Lektion ${i + 1} / ${paket.length} · ${typName(ctx.lang, item.typ)}`,
      fuss, reiter: reiterStart,
      oeffne: ctx.oeffne,   // Baustein/Wort antippen → Fenster darüber, ✕ führt zurück in die Lektion
    });
    const naechstes = () => { if (i < paket.length - 1) { i++; reiterStart = 0; vorstellen(); } else quiz(); };
    const voriges = () => { if (i > 0) { i--; reiterStart = 'letzter'; vorstellen(); } };
    seite.onWeiterAmEnde = naechstes;
    seite.onZurueckAmAnfang = voriges;
    if (ton && einstellung().audioAuto) spiele(ton, SPRACHEN[ctx.lang].audio);
    ziel.querySelector('[data-a=ende]').onclick = ctx.zurueck;
    ziel.querySelector('[data-a=quiz]').onclick = quiz;
    ziel.querySelectorAll('[data-paket]').forEach(k => k.onclick = () => { i = Number(k.dataset.paket); reiterStart = 0; vorstellen(); });
    const p = einstellung().pedal;
    setzeTasten(ev => {
      if (tipptGerade() || document.querySelector('.overlay')) return;   // Notiz oder offenes Fenster
      const k = tasteVon(ev);
      if (k === 'ArrowRight' || k === 'Enter' || k === p.falsch) { ev.preventDefault(); if (!seite.weiter()) naechstes(); }
      else if (k === 'ArrowLeft' || k === p.richtig) { ev.preventDefault(); if (!seite.zurueck()) voriges(); }
      else if (k === p.anhoeren) { ev.preventDefault(); seite.hoeren(); }
    }, ziel.querySelector('.itemseite'));
  };

  const quiz = () => {
    const sitzung = neueSitzung(ordne(paket));
    let gelernt = 0, gespeichert = null;
    fragenSchleife(ziel, ctx, sitzung, {
      titel: () => `Quiz · ${gelernt} / ${paket.length}`,
      zaehle: () => { gespeichert = null; },
      fertig: ({ item }) => {
        gespeichert = { key: item.key, alt: ctx.stand.get(item.key) };
        speichereZustand(ctx.lang, ctx.stand, item.key, nachLektion(item.level, Date.now()));
        gelernt++;
        ctx.nachSpeichern();
      },
      // Zurückgeholt, nachdem das Item damit gelernt war: wieder ungelernt.
      zurueck: z => {
        if (!z.fertig || gespeichert?.key !== z.item.key) return;
        speichereZustand(ctx.lang, ctx.stand, z.item.key, gespeichert.alt || UNGELERNT);
        gelernt--; gespeichert = null;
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
  const offen = () => faellig(ctx.auswahl || ctx.items, ctx.stand, Date.now());
  const liste = ordne(offen(), einstellung().reihenfolge);
  if (!liste.length) return ctx.zurueck();
  // Ton der fälligen Karten in der Reihenfolge, in der sie drankommen
  vorladen(liste.slice(0, 150).map(i => audioText(i, ctx.lang)), SPRACHEN[ctx.lang].audio);
  const sitzung = neueSitzung(liste);
  const erledigt = [];
  let antworten = 0, richtigeAntworten = 0, letzte = null, ueberschreiben = null, gespeichert = null;
  fragenSchleife(ziel, ctx, sitzung, {
    titel: () => `${sitzung.rest} übrig · ${antworten ? Math.round(100 * richtigeAntworten / antworten) : 100} %`,
    abschluss: true,
    // Jede Antwort ins Protokoll (Statistik). Nach „Zurück“ überschreibt die
    // neue Antwort dieselbe Zeile, statt eine zweite anzulegen.
    zaehle: (richtig, f) => {
      antworten++; if (richtig) richtigeAntworten++;
      letzte = protokolliere(ctx.lang, f.item.key, f.frage, richtig, ueberschreiben);
      ueberschreiben = null; gespeichert = null;
    },
    // Letzte Karte zurückgeholt: Zähler und Protokoll zurück; war das Item
    // damit fertig und gespeichert, den alten Stand wiederherstellen.
    zurueck: z => {
      antworten--; if (z.richtig) richtigeAntworten--;
      if (letzte?.item_key === z.item.key && letzte.frage === z.frage) ueberschreiben = letzte;
      if (z.fertig && gespeichert?.key === z.item.key) {
        speichereZustand(ctx.lang, ctx.stand, z.item.key, gespeichert.alt);
        erledigt.pop();
        gespeichert = null;
        ctx.nachSpeichern();
      }
    },
    fertig: ({ item, fehler }) => {
      const alt = ctx.stand.get(item.key);
      const neu = nachWiederholung(alt, item.level, fehler, Date.now());
      gespeichert = { key: item.key, alt };
      speichereZustand(ctx.lang, ctx.stand, item.key, neu);
      erledigt.push({ item, fehler, von: alt.srs, nach: neu.srs });
      ctx.nachSpeichern();
    },
    ende: () => zusammenfassung(ziel, ctx, `${erledigt.length} Items wiederholt`, erledigt, {
      unterzeile: antworten ? `${richtigeAntworten} von ${antworten} Antworten richtig (${Math.round(100 * richtigeAntworten / antworten)} %)` : '',
      nochmal: offen().length ? 'Weitere Wiederholungen' : null,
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
    titel: () => `${name} · ${sitzung.rest} übrig`,
    fertig: r => fertig.push(r),
    zurueck: z => { if (z.fertig) fertig.pop(); },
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

  // wiederholt: Karte wurde mit „Zurück“ zurückgeholt.
  const zeige = (wiederholt = false) => {
    if (!frage) { aufraeumen(); return opt.ende(); }
    const oben = `
      <div class="kopf sitzung-kopf">
        <button class="klein rund" data-a="ende" title="Zum Überblick">✕</button>
        <span class="leise">${e(opt.titel())}</span>
        ${opt.abschluss ? `<button class="klein" data-a="abschluss" ${sitzung.imAbschluss ? 'disabled' : ''}>${sitzung.imAbschluss ? 'schließt ab …' : 'Abschluss'}</button>` : '<span class="rund"></span>'}
      </div>`;
    zeigeKarte(ziel, {
      item: frage.item, frage: frage.frage, lang: ctx.lang, alle: ctx.items,
      modus: einstellung().modus, oben, wiederholt,
      onAntwort: richtig => {
        opt.zaehle?.(richtig, frage);
        const r = sitzung.antwort(richtig);
        if (r.fertig) opt.fertig(r.fertig);
      },
      // Die letzte Karte zurückholen (nur solange die neue noch zu ist).
      onZurueck: sitzung.kannZurueck ? () => {
        const z = sitzung.zuruecknehmen();
        if (!z) return;
        opt.zurueck?.(z);
        frage = { item: z.item, frage: z.frage };
        zeige(true);
      } : null,
      onWeiter: () => { frage = sitzung.naechste(); zeige(); },
      onModus: neu => { speichereEinstellungen({ modus: neu }); zeige(wiederholt); },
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
      <button data-a="zurueck">← Überblick ${tasteHtml('richtig')}</button>
      ${nochmal ? `<button class="haupt" data-a="nochmal">${e(nochmal)} ${tasteHtml('falsch')}</button>` : ''}
    </div>`;
  ziel.querySelector('[data-a=zurueck]').onclick = ctx.zurueck;
  const n = ziel.querySelector('[data-a=nochmal]');
  if (n) n.onclick = nochmalAktion;
  // Pedale wie ihre Lage: links A = Überblick (zurück), rechts C/Enter = nächste
  // Runde (gibt es keine, auch zum Überblick).
  const p = einstellung().pedal;
  setzeTasten(ev => {
    const k = tasteVon(ev);
    if (k === p.falsch || k === 'Enter') { ev.preventDefault(); (n ? nochmalAktion : ctx.zurueck)(); }
    else if (k === p.richtig || k === 'Escape') { ev.preventDefault(); ctx.zurueck(); }
  }, ziel.querySelector('[data-a=zurueck]'));
}
