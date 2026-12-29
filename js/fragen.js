// Fragen und Vorschläge (Kilian, 25.12.2026): ein Feld an jeder Karte und an
// jeder Dialog-Szene, getrennt von den Eselsbrücken. Kilian sagt, wann sie
// durchgesehen werden; die Antwort kommt über scripts/fragen.mjs und steht
// danach direkt unter der Frage. Tabelle: meldungen.
//
// Status: offen → geaendert (Karte angepasst) oder bleibt (mit Begründung)
//         → erledigt (vom Nutzer abgehakt oder zurückgezogen).

import { escapeHtml as e } from './html.js';
import { anzeige, anzeigeHtml, typName } from './sprachen.js';
import { speichereFrage, frageEntwurf } from './daten.js';

export const szeneKey = (nr, id) => `szene:${nr}:${id}`;
export const istBeantwortet = f => (f.status === 'geaendert' || f.status === 'bleibt') && !!f.antwort;

export function fragenZahl(fragen) {
  return { offen: fragen.filter(f => f.status === 'offen').length, beantwortet: fragen.filter(istBeantwortet).length };
}

// Beschriftung des Knopfs zur Liste: „💬 Fragen · 1 Antwort · 2 offen“
export function fragenKnopf(fragen) {
  const n = fragenZahl(fragen);
  return `💬 Fragen${n.beantwortet ? ` · <b>${n.beantwortet} ${n.beantwortet === 1 ? 'Antwort' : 'Antworten'}</b>` : ''}${n.offen ? ` · ${n.offen} offen` : ''}`;
}

const tag = t => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });

function eintragHtml(f) {
  const da = istBeantwortet(f);
  return `<div class="fr-eintrag${da ? ' da' : ''}">
    <div class="fr-text">${e(f.text)}</div>
    ${f.antwort ? `<div class="fr-antwort">${e(f.antwort)}</div>` : ''}
    <div class="fr-fuss leise klein-text"><span>${tag(f.created_at)} · ${da ? (f.status === 'geaendert' ? 'beantwortet, Karte angepasst' : 'beantwortet') : f.status === 'offen' ? 'offen' : 'erledigt'}</span>
      ${f.status === 'erledigt' ? '' : `<button class="klein" data-fr-zu="${e(f.uid)}">${da ? 'Erledigt' : 'Zurückziehen'}</button>`}</div>
  </div>`;
}

function blockInnen(ctx, key) {
  const eigene = ctx.fragen.filter(f => f.card_key === key && f.status !== 'erledigt');
  const entwurf = frageEntwurf.lies(ctx.lang, key);
  return `${eigene.map(eintragHtml).join('')}
    <details ${entwurf ? 'open' : ''}><summary>💬 Frage oder Vorschlag</summary>
      <textarea rows="2" maxlength="1000" aria-label="Frage oder Vorschlag" placeholder="Stimmt etwas nicht? Was würdest du ändern?">${e(entwurf)}</textarea>
      <button class="klein haupt" data-fr-senden>Senden</button></details>`;
}

// Der Block unter einer Karte oder Szene.
export const fragenBlock = (ctx, key) => (ctx.fragen ? `<section class="fragen" data-fragen="${e(key)}">${blockInnen(ctx, key)}</section>` : '');

const schliesse = (ctx, uid) => {
  const f = ctx.fragen.find(x => x.uid === uid);
  if (!f) return;
  f.status = 'erledigt';
  speichereFrage(ctx.lang, ctx.fragen, f);
};

// Klicks und Eingaben aller Blöcke in `el`. `anzeigeVon(key)` liefert, was auf
// der Karte steht (Zusammenhang beim Durchsehen).
export function verdrahteFragen(el, ctx, anzeigeVon) {
  if (!ctx.fragen) return;
  const blockVon = ev => ev.target.closest('[data-fragen]');
  const senden = block => {
    const key = block.dataset.fragen, text = block.querySelector('textarea').value.trim();
    if (!text) return;
    speichereFrage(ctx.lang, ctx.fragen, {
      uid: crypto.randomUUID(), card_key: key, anzeige: anzeigeVon(key), text, status: 'offen', antwort: null, created_at: new Date().toISOString(),
    });
    frageEntwurf.schreib(ctx.lang, key, '');
    block.innerHTML = blockInnen(ctx, key);
  };
  el.addEventListener('input', ev => { const b = blockVon(ev); if (b) frageEntwurf.schreib(ctx.lang, b.dataset.fragen, ev.target.value); });
  el.addEventListener('keydown', ev => {
    const b = blockVon(ev);
    if (!b || ev.target.tagName !== 'TEXTAREA') return;
    if (ev.key === 'Escape') ev.target.blur();
    else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); senden(b); }
  });
  el.addEventListener('click', ev => {
    const b = blockVon(ev);
    if (!b) return;
    if (ev.target.closest('[data-fr-senden]')) return senden(b);
    const zu = ev.target.closest('[data-fr-zu]');
    if (zu) { schliesse(ctx, zu.dataset.frZu); b.innerHTML = blockInnen(ctx, b.dataset.fragen); }
  });
}

// Was auf der Karte steht, als kurzer Text: „對 · richtig“.
export const kartenText = item => [anzeige(item), item.d.de || item.d.name].filter(Boolean).join(' · ');

// ── Liste aller Fragen ───────────────────────────────────────────────────────

// ctx dazu: oeffne(key) für Karten, oeffneSzene(nr, id) für Dialoge, oeffneHoeren(id)
export function zeigeFragen(ziel, ctx) {
  const nachKey = new Map(ctx.items.map(i => [i.key, i]));
  const kopf = f => {
    const i = nachKey.get(f.card_key);
    return i ? `<button class="is-verweis" data-fr-key="${e(i.key)}"><span class="mini typ-${i.typ}">${anzeigeHtml(i)}</span><span>${e(i.d.de || i.d.name || '')}<br><small class="leise">${e(typName(ctx.lang, i.typ))}</small></span></button>`
      : `<button class="is-verweis fr-szene" data-fr-key="${e(f.card_key)}"><span>💬 ${e(f.anzeige || f.card_key)}</span></button>`;
  };
  const liste = l => l.map(f => `<div class="kachel fr-karte">${kopf(f)}${eintragHtml(f)}</div>`).join('');
  const neueste = l => [...l].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const da = neueste(ctx.fragen.filter(istBeantwortet));
  const zu = neueste(ctx.fragen.filter(f => f.status === 'erledigt'));
  const offen = neueste(ctx.fragen.filter(f => !da.includes(f) && !zu.includes(f)));
  ziel.innerHTML = `
    <div class="kopf"><button class="klein" data-a="zurueck">← Zurück</button></div>
    <h1>Fragen und Vorschläge</h1>
    <p class="leise">Neue schreibst du direkt an der Karte oder am Dialog, unter „Frage oder Vorschlag“.</p>
    ${da.length ? `<h2>Beantwortet (${da.length})</h2><div class="fr-liste">${liste(da)}</div>` : ''}
    ${offen.length ? `<h2>Offen (${offen.length})</h2><div class="fr-liste">${liste(offen)}</div>` : ''}
    ${da.length || offen.length ? '' : '<p>Gerade ist nichts offen.</p>'}
    ${zu.length ? `<details class="fr-alt"><summary>Erledigt (${zu.length})</summary><div class="fr-liste">${liste(zu)}</div></details>` : ''}`;
  ziel.querySelector('[data-a=zurueck]').onclick = ctx.zurueck;
  ziel.querySelectorAll('[data-fr-zu]').forEach(k => k.onclick = () => { schliesse(ctx, k.dataset.frZu); zeigeFragen(ziel, ctx); });
  ziel.querySelectorAll('[data-fr-key]').forEach(k => k.onclick = () => {
    const [art, nr, id] = k.dataset.frKey.split(':');
    if (art === 'szene') ctx.oeffneSzene(Number(nr), id);
    else if (art === 'hoeren') ctx.oeffneHoeren(nr);
    else ctx.oeffne(k.dataset.frKey);
  });
}
