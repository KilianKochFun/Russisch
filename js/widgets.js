// Widgets des Überblicks (nach dem Vorbild des WaniKani-Dashboards).
//
// Jedes Widget ist eine Karte im Raster. Welche erscheinen und in welcher
// Reihenfolge, steht in den Einstellungen (`widgets`, auf allen Geräten
// gleich). „Lernen“ (Lektionen, Wiederholungen) steht immer oben. Vokabeln und
// Gespräche benutzen dieselben Widgets, nur mit ihren eigenen Karten; das
// Level-Widget der Gespräche hat zusätzlich den Dialog.
//
// widgetHtml(id, d) liefert das HTML; Klicks laufen über data-key (Item-Details)
// und data-w-a (Aktionen) und werden in app.js verdrahtet.

import { escapeHtml as e, ladeHtml } from './html.js';
import { anzeigeHtml, typName } from './sprachen.js';
import { STUFEN } from './srs.js';
import { istFrei, levelFortschritt, hoechstesLevel, vorschau } from './freischalten.js';
import {
  GRUPPEN, wochenVorschau, verteilungJeTyp, kuerzlich, stufenAnteil, quote, erledigt,
  heatmap, lektionenProTag, kuerzlicheFehler, wackelkandidaten, tagSchluessel,
} from './statistik.js';
import { gespraechSperre, ERFOLGE_NOETIG, QUOTE_NOETIG } from './dialoge.js';

export const WIDGETS = [
  { id: 'level',      titel: 'Level-Fortschritt', breit: true },
  { id: 'vorschau24', titel: 'Nächste 24 Stunden' },
  { id: 'woche',      titel: 'Wochenvorschau' },
  { id: 'quote',      titel: 'Trefferquote' },
  { id: 'erledigt',   titel: 'Erledigt' },
  { id: 'heatmap',    titel: 'Lerntage', breit: true },
  { id: 'fehler',     titel: 'Kürzliche Fehler' },
  { id: 'wackel',     titel: 'Wackelkandidaten' },
  { id: 'verteilung', titel: 'Verteilung' },
  { id: 'gelernt',    titel: 'Kürzlich gelernt' },
  { id: 'gebrannt',   titel: 'Kürzlich gebrannt' },
];
const NACH_ID = Object.fromEntries(WIDGETS.map(w => [w.id, w]));
export const BRAUCHT_STATISTIK = new Set(['quote', 'erledigt', 'heatmap', 'fehler', 'wackel']);

// Gespeicherte Liste [{ id, an }] mit allen bekannten Widgets abgleichen:
// unbekannte fallen raus, neue kommen eingeschaltet ans Ende.
export function widgetListe(gespeichert) {
  const liste = (gespeichert || []).filter(w => NACH_ID[w.id]);
  for (const w of WIDGETS) if (!liste.some(x => x.id === w.id)) liste.push({ id: w.id, an: true });
  return liste;
}

const GRUPPEN_NAME = { apprentice: 'Apprentice', guru: 'Guru', master: 'Master', enlightened: 'Enlightened', burned: 'Burned' };
const WOCHENTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const prozent = x => (x == null ? '–' : `${Math.round(100 * x)} %`);

// Eine Item-Kachel. Gelernte Items bekommen unten einen Balken: wie weit bis
// Guru. Wer EINMAL Guru war (passed_at), ist fertig — kein Balken mehr, auch
// wenn es später zurückfällt; es zählt weiter fürs Level-Up (Kilian, 13.12.2026).
export function kachel(i, d, unten = '') {
  const st = d.stand.get(i.key);
  const frei = i.eigeneLektionen ? !gespraechSperre(d.pfad || [], i) : istFrei(i, d.stand, d.level);
  const klasse = st?.burned_at ? 'gebrannt' : st?.passed_at != null ? 'bestanden'
    : st?.started_at ? 'stufe' : frei ? 'frei' : 'gesperrt';
  const titel = st?.started_at ? STUFEN[st.srs].name : frei ? 'Lektion offen' : 'gesperrt';
  const balken = klasse === 'stufe' ? ` style="--s:${stufenAnteil(st)}"` : '';
  const knopf = `<button class="mini typ-${i.typ} ${klasse}" data-key="${e(i.key)}" title="${e(titel)}"${balken}>${anzeigeHtml(i)}</button>`;
  return unten ? `<span class="mini-box">${knopf}<small>${unten}</small></span>` : knopf;
}

const kacheln = (liste, d, unten) => `<div class="kacheln">${liste.map(i => kachel(i, d, unten?.(i))).join('')}</div>`;
const leer = text => `<p class="leise klein-text">${e(text)}</p>`;

// Griff und „Ausblenden“ sind immer im HTML, sichtbar nur beim Anpassen.
function rahmen(id, inhalt, kopfRechts = '') {
  const w = NACH_ID[id];
  return `<section class="kachel widget${w.breit ? ' breit' : ''}" data-w="${id}">
    <div class="widget-kopf"><span class="w-griff" aria-hidden="true">⠿</span><h3>${e(w.titel)}</h3>
      <span class="w-rechts">${kopfRechts}</span>
      <button class="klein w-aus" data-w-aus="${id}">Ausblenden</button></div>
    <div class="w-inhalt">${inhalt}</div></section>`;
}

// ── Raster ───────────────────────────────────────────────────────────────────
// Das Raster hat 6 Teilspalten. Je nach Breite stehen 1, 2 oder 3 Widgets in
// einer Reihe; breite Widgets nehmen die ganze Reihe. Bleiben vor einem breiten
// Widget (oder am Ende) 1 oder 2 übrig, teilen sie sich die Reihe — so gibt es
// keine Löcher, und alle Karten einer Reihe sind gleich hoch.
export function spannen(breit, spalten) {
  const out = [];
  let lauf = [];
  const schliesse = () => {
    const rest = lauf.length % spalten;
    lauf.forEach((i, n) => { out[i] = rest && n >= lauf.length - rest ? 6 / rest : 6 / spalten; });
    lauf = [];
  };
  breit.forEach((b, i) => { if (b) { schliesse(); out[i] = 6; } else lauf.push(i); });
  schliesse();
  return out;
}

export function spaltenFuer(breite) { return breite >= 900 ? 3 : breite >= 580 ? 2 : 1; }

export function ordneRaster(box) {
  const teile = [...box.children].filter(el => el.classList.contains('widget'));
  const s = spannen(teile.map(el => el.classList.contains('breit')), spaltenFuer(box.clientWidth));
  teile.forEach((el, i) => { el.style.gridColumn = `span ${s[i]}`; });
}

// d: { lang, s, typen, items (nur die des Bereichs), stand, level, jetzt,
//      stat (null = lädt, 'fehler', { tage, items }), ansichtLevel,
//      dazu bei Gesprächen pfad (lernpfad) und szenen }
export function widgetHtml(id, d) {
  if (BRAUCHT_STATISTIK.has(id) && !d.stat) return rahmen(id, ladeHtml('lädt …', true));
  if (BRAUCHT_STATISTIK.has(id) && d.stat === 'fehler') return rahmen(id, `<p class="fehler-klein">⚠ Statistik gerade nicht erreichbar (offline oder Server pausiert).</p>`);
  switch (id) {
    case 'level': return d.pfad ? gespraechLevelWidget(d) : levelWidget(d);
    case 'vorschau24': return rahmen(id, vorschau24(d));
    case 'woche': return rahmen(id, woche(d));
    case 'quote': return rahmen(id, quoteWidget(d));
    case 'erledigt': return rahmen(id, erledigtWidget(d));
    case 'heatmap': return rahmen(id, heatmapWidget(d));
    case 'fehler': return fehlerWidget(d);
    case 'wackel': return wackelWidget(d);
    case 'verteilung': return rahmen(id, verteilungWidget(d));
    case 'gelernt': {
      const l = kuerzlich(d.items, d.stand, 'started_at', d.jetzt, 30, 40);
      return rahmen(id, l.length ? kacheln(l, d) : leer('In den letzten 30 Tagen nichts Neues gelernt.'));
    }
    case 'gebrannt': {
      const l = kuerzlich(d.items, d.stand, 'burned_at', d.jetzt, 30, 40);
      return rahmen(id, l.length ? kacheln(l, d) : leer('In den letzten 30 Tagen nichts gebrannt.'));
    }
  }
  return '';
}

// ── Level ────────────────────────────────────────────────────────────────────

// ‹ Level 2 › oben rechts; auch gesperrte Level lassen sich ansehen.
const blaettern = (L, max, zeichen) => `<div class="blaettern">
      <button class="klein" data-w-a="level-" ${L <= 1 ? 'disabled' : ''} aria-label="Level zurück">‹</button>
      <span>Level ${L}${zeichen}</span>
      <button class="klein" data-w-a="level+" ${L >= max ? 'disabled' : ''} aria-label="Level vor">›</button></div>`;

const kasten = (typ, name, n, von) => `<div class="kasten typ-rand-${typ}"><span>${e(name)}</span><b>${n} / ${von}</b>
      <div class="balken"><div class="typ-bg-${typ}" style="width:${von ? 100 * Math.min(n, von) / von : 0}%"></div></div></div>`;

function levelWidget(d) {
  const L = d.ansichtLevel, max = hoechstesLevel(d.items);
  const typen = d.typen.filter(t => !d.s.typen[t].ohneLevel);
  const kaesten = typen.map(typ => {
    const l = d.items.filter(i => i.typ === typ && i.level === L);
    return l.length ? kasten(typ, typName(d.lang, typ, true), l.filter(i => d.stand.get(i.key)?.passed_at != null).length, l.length) : '';
  }).join('');
  const f = levelFortschritt(d.items, d.stand, d.s.levelTyp, L);
  const levelTitel = d.s.typen[d.s.levelTyp].mehrzahl;
  const status = L < d.level ? 'Geschafft.'
    : L > d.level ? `Wird frei, sobald du Level ${L} erreichst.`
    : f.noetig - f.bestanden > 0 ? `Noch <b>${f.noetig - f.bestanden}</b> ${e(levelTitel)} auf Guru bis Level ${L + 1} (nötig sind 90 %, also ${f.noetig} von ${f.gesamt}).`
    : 'Level-Up steht an.';
  const gruppen = typen.map(typ => {
    const l = d.items.filter(i => i.typ === typ && i.level === L);
    return l.length ? `<h4>${e(typName(d.lang, typ, true))}</h4>${kacheln(l, d)}` : '';
  }).join('');
  return rahmen('level', `<div class="kaesten">${kaesten}</div><p class="klein-text">${status}</p>${gruppen}`,
    blaettern(L, max, L === d.level ? '' : L < d.level ? ' ✓' : ' 🔒'));
}

// Dasselbe für Gespräche: Level = Situation mit Karten und Dialogen. Durchlesen
// und „Muster & Kontext“ gehen immer; Hören und Sprechen, sobald 90 % der Karten sitzen.
function gespraechLevelWidget(d) {
  const p = d.pfad.find(x => x.nr === d.ansichtLevel);
  const b = d.szenen.find(x => x.nr === p.nr);
  const naechstes = d.pfad.find(x => x.nr > p.nr);
  const quote = Math.round(QUOTE_NOETIG * 100);
  const fehlt = [
    p.fehlt.karten && `<b>${p.fehlt.karten}</b> ${p.fehlt.karten === 1 ? 'Karte' : 'Karten'} auf Guru`,
    p.fehlt.hoeren && `<b>${p.fehlt.hoeren}</b> ${p.fehlt.hoeren === 1 ? 'Hörgespräch' : 'Hörgespräche'} verstehen`,
    p.fehlt.sprechen && `<b>${p.fehlt.sprechen}</b> ${p.fehlt.sprechen === 1 ? 'Gespräch' : 'Gespräche'} mit mindestens ${quote} % sprechen`,
  ].filter(Boolean);
  const status = !p.frei ? `Wird frei, sobald du Level ${p.nr - 1} geschafft hast. Ansehen kannst du alles schon.`
    : p.geschafft ? 'Geschafft. Üben kannst du jederzeit weiter.'
    : !p.dialogeFrei ? `Noch ${fehlt[0]}, dann gehen Hören und Sprechen auf (${p.karten.noetig} von ${p.karten.gesamt} Karten).`
    : `${naechstes ? `Bis Level ${naechstes.nr} fehlen` : 'Es fehlen'} noch: ${fehlt.join(' · ')}.`;
  const gruppe = typ => `<h4>${e(typName(d.lang, typ, true).replace('Gesprächswörter', 'Wörter'))}</h4>
    ${kacheln(d.items.filter(i => i.typ === typ && i.d.bereich === p.nr).sort((x, y) => x.position - y.position), d)}`;
  const punkte = Array.from({ length: ERFOLGE_NOETIG }, (_, k) => `<i class="${k < p.erfolge ? 'voll' : ''}"></i>`).join('');
  const schloss = p.frei && !p.dialogeFrei ? ' 🔒' : '';
  return rahmen('level', `
    <p class="level-situation"><b>${e(b.titel)}</b> <span class="leise">· ${e(b.situation)}</span></p>
    <div class="kaesten">
      ${kasten('muster', '句型 Muster', p.muster.guru, p.muster.gesamt)}
      ${kasten('gwort', '生詞 Wörter', p.woerter.guru, p.woerter.gesamt)}
      ${kasten('dialog', '聽力 Hören', p.hoeren.verstanden, p.hoeren.gesamt)}
      ${kasten('dialog', '對話 Sprechen', p.erfolge, ERFOLGE_NOETIG)}
    </div>
    <p class="klein-text">${status}</p>
    ${gruppe('muster')}
    ${gruppe('gwort')}
    <h4>對話 Dialoge${schloss}</h4>
    ${p.dialogeFrei ? `<div class="dialog-punkte"><span class="punkte">${punkte}</span><span class="leise klein-text">${p.erfolge} / ${ERFOLGE_NOETIG} Gespräche mit ≥ ${quote} % gesprochen</span></div>` : ''}
    <div class="zeile dialog-knoepfe">
      ${p.dialogeFrei ? `<button class="haupt" data-w-a="hoeren" ${p.hoeren.gesamt ? '' : 'disabled'}>🎧 Hören</button><button class="haupt" data-w-a="chat">💬 Sprechen</button>` : ''}
      <button data-w-a="lesen">📖 Dialoge durchlesen</button>
      ${b.schema ? '<button data-w-a="schema">📋 Muster &amp; Kontext</button>' : ''}
    </div>
    ${p.dialogeFrei ? `<div class="szenen-liste"><span class="leise klein-text">Szenen einzeln sprechen:</span>
      ${b.szenen.map(s => `<button class="klein" data-w-a="szene" data-szene="${e(s.id)}">${e(s.titel)}</button>`).join('')}</div>` : ''}`,
    blaettern(p.nr, d.pfad.at(-1).nr, p.geschafft ? ' ✓' : p.frei ? '' : ' 🔒'));
}

// ── Vorschau ─────────────────────────────────────────────────────────────────

function vorschau24(d) {
  const STUNDE = 3600e3;
  const proStunde = Array(24).fill(0);
  for (const x of vorschau(d.items, d.stand, d.jetzt, 24)) proStunde[Math.min(23, Math.floor((x.zeit - d.jetzt) / STUNDE))] += x.anzahl;
  const maxS = Math.max(1, ...proStunde);
  const summe = proStunde.reduce((a, b) => a + b, 0);
  if (!summe) return leer('In den nächsten 24 Stunden kommt nichts dazu.');
  const uhr = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return `
    <div class="zeile zwischen leise klein-text"><span>nächste Stunde: <b>${proStunde[0]}</b></span><span>in 24 h: <b>${summe}</b></span></div>
    <div class="saeulen">${proStunde.map((n, i) => `<div style="height:${n ? 8 + 92 * n / maxS : 0}%" title="bis ${e(uhr(d.jetzt + (i + 1) * STUNDE))}: ${n}"></div>`).join('')}</div>
    <div class="achse"><span>jetzt</span><span>+6 h</span><span>+12 h</span><span>+18 h</span><span>+24 h</span></div>`;
}

function woche(d) {
  const v = wochenVorschau(d.items, d.stand, d.jetzt, 7);
  const maxNeu = Math.max(1, ...v.tage.map(t => t.neu));
  const name = (t, i) => i === 0 ? 'heute' : i === 1 ? 'morgen' : `${WOCHENTAG[new Date(t.beginn).getDay()]} ${new Date(t.beginn).getDate()}.`;
  return `<div class="leise klein-text" style="margin-bottom:6px">jetzt fällig: <b>${v.jetztFaellig}</b></div>
    <div class="wochenliste">${v.tage.map((t, i) => `
      <span>${name(t, i)}</span>
      <div class="balken duenn"><div style="width:${100 * t.neu / maxNeu}%"></div></div>
      <span class="leise">+${t.neu}</span><b>${t.summe}</b>`).join('')}</div>`;
}

// ── Statistik ────────────────────────────────────────────────────────────────

function quoteWidget(d) {
  const q = quote(d.stat.tage, d.jetzt);
  if (!q.jetzt.antworten) return leer('Noch keine Wiederholungen in den letzten 7 Tagen.');
  return `<div class="grosszahl">${prozent(q.anteil)}</div>
    <div class="leise klein-text">${q.jetzt.richtig} von ${q.jetzt.antworten} Antworten richtig · letzte 7 Tage</div>
    <div class="leise klein-text">Vorwoche: <b>${prozent(q.anteilVorher)}</b></div>`;
}

function erledigtWidget(d) {
  const r = erledigt(d.stat.tage, d.jetzt);
  return `<div class="dreier">
    <div><b>${r.woche}</b><span>7 Tage</span><small class="leise">davor ${r.vorwoche}</small></div>
    <div><b>${r.monat}</b><span>dieser Monat</span><small class="leise">Vormonat ${r.vormonat}</small></div>
    <div><b>${r.gesamt}</b><span>gesamt</span></div></div>
    <div class="leise klein-text" style="margin-top:8px">Eine Wiederholung = ${d.pfad ? 'eine Karte' : 'Bedeutung und Lesung eines Items'}.</div>`;
}

function heatmapWidget(d) {
  // So viele Wochen, wie in die Breite passen (d.heatWochen, aus app.js).
  const h = heatmap(d.stat.tage, lektionenProTag(d.items, d.stand), d.jetzt, d.heatWochen || 26);
  const stufe = n => (!n ? 0 : Math.min(4, 1 + Math.floor(3 * n / Math.max(1, h.max))));
  // Monatsname über der ersten Woche eines Monats; den angeschnittenen Monat
  // ganz links nur, wenn er noch mindestens 3 Wochen breit ist.
  const monat = sp => new Date(sp[0].beginn).getMonth();
  const wechsel = h.spalten.findIndex(sp => monat(sp) !== monat(h.spalten[0]));
  const monate = h.spalten.map((sp, i) => {
    const neu = i === 0 ? (wechsel === -1 || wechsel >= 3) : monat(sp) !== monat(h.spalten[i - 1]);
    return neu ? `<span>${new Date(sp[0].beginn).toLocaleDateString('de-DE', { month: 'short' })}</span>` : '<span></span>';
  }).join('');
  const zellen = h.spalten.map(sp => sp.map(z => z.zukunft ? '<i class="hz zukunft"></i>'
    : `<i class="hz s${stufe(z.antworten + z.lektionen)}" data-w-a="tag" data-tag="${z.schluessel}" title="${e(tagText(z))}"></i>`).join('')).join('');
  const heute = h.spalten.at(-1).find(z => z.schluessel === tagSchluessel(d.jetzt));
  return `<div class="heat-monate" style="--w:${h.spalten.length}">${monate}</div>
    <div class="heat" style="--w:${h.spalten.length}">${zellen}</div>
    <div class="zeile zwischen klein-text" style="margin-top:8px">
      <span class="leise" id="tagInfo">${e(tagText(heute))}</span>
      <span class="legende leise">weniger <i class="hz s1"></i><i class="hz s2"></i><i class="hz s3"></i><i class="hz s4"></i> mehr</span></div>`;
}

export function tagText(z) {
  if (!z) return '';
  const datum = new Date(z.beginn).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
  return `${datum}: ${z.wiederholungen} Wiederholungen${z.antworten > z.richtig ? ` (${z.antworten - z.richtig} falsche Antworten)` : ''}, ${z.lektionen} Lektionen`;
}

function fehlerWidget(d) {
  const l = kuerzlicheFehler(d.items, d.stand, d.stat.items, d.jetzt, 24);
  const knopf = l.length ? `<button class="klein" data-w-a="ueben-fehler">Nachüben (${l.length})</button>` : '';
  return rahmen('fehler', l.length ? kacheln(l, d) + leer('Nachüben ändert nichts am SRS.') : leer('Keine Fehler in den letzten 24 Stunden.'), knopf);
}

function wackelWidget(d) {
  const l = wackelkandidaten(d.items, d.stand, d.stat.items);
  const knopf = l.length ? `<button class="klein" data-w-a="ueben-wackel">Nachüben (${l.length})</button>` : '';
  const quoteVon = new Map(l.map(x => [x.item.key, x.quote]));
  return rahmen('wackel', l.length
    ? kacheln(l.map(x => x.item), d, i => prozent(quoteVon.get(i.key))) + leer('Unter 75 % richtig, mindestens 4 Antworten.')
    : leer('Nichts wackelt: Kein Item liegt unter 75 % richtig.'), knopf);
}

function verteilungWidget(d) {
  // Wie bei WaniKani: Zeilen = Stufen, je Typ eine farbige Zahl, rechts die Summe.
  const typen = d.typen;
  const v = verteilungJeTyp(d.items, d.stand, typen);
  const legende = typen.map(t => `<span><i class="punkt typ-bg-${t}"></i>${e(typName(d.lang, t, true))}</span>`).join('');
  const zeilen = GRUPPEN.map(g => `<div class="vt-zeile">
    <span class="vt-name"><i class="punkt" style="background:var(--${g})"></i>${GRUPPEN_NAME[g]}</span>
    <span class="vt-zahlen">${typen.map(t => `<span class="pille typ-bg-${t}${v[g][t] ? '' : ' null'}" title="${e(d.s.typen[t].mehrzahl)}">${v[g][t]}</span>`).join('')}</span>
    <b class="vt-summe">${v[g].gesamt}</b></div>`).join('');
  return `<div class="legende-typen leise">${legende}</div>${zeilen}`;
}
