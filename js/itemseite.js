// Ausführliche Item-Ansicht wie bei WaniKani: Kopf in der Typfarbe mit großem
// Zeichen und Bedeutung, darunter Reiter je nach Typ (Bausteine, Bedeutung,
// Lesung, In Wörtern, Kontext, Fortschritt). Dieselbe Ansicht dient in der
// Lektion und beim Antippen eines Items (dann als Vollbild-Fenster).
//
// Die Pedale steuert der Aufrufer: seite.weiter() / seite.zurueck() wechseln
// den Reiter und geben false zurück, wenn es keinen weiteren gibt.

import { escapeHtml as e, ladeHtml, fehlerText } from './html.js';
import { SPRACHEN, anzeigeHtml, typName } from './sprachen.js';
import { STUFEN } from './srs.js';
import { audioText } from './info.js';
import { lesungen } from './pruefen.js';
import { spiele, vorladen } from './audio.js';
import { fortschritt } from './statistik.js';
import * as daten from './daten.js';
import { quellenHtml, japanischHtml } from './quellen.js';
import { beispielListe, kurzeListe, satzHtml, deutschSchalter } from './saetze.js';
import { fragenBlock, verdrahteFragen, kartenText } from './fragen.js';

const zeile = (titel, wert) => (wert ? `<dt>${e(titel)}</dt><dd>${wert}</dd>` : '');
const cjk = t => `<span class="cjk">${e(t)}</span>`;
const datum = t => new Date(t).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const prozent = x => (x == null ? '–' : `${Math.round(100 * x)} %`);

// Eine anklickbare Item-Zeile (Kachel + Text), öffnet das Item.
function verweis(i, text = '') {
  return `<button class="is-verweis typ-${i.typ}" data-key="${e(i.key)}"><span class="mini typ-${i.typ}">${anzeigeHtml(i)}</span><span>${text}</span></button>`;
}
const satzKopf = titel => `<div class="satz-kopf"><h3 class="is-zwischen">${e(titel)}</h3>${deutschSchalter()}</div>`;
const bedeutungVon = i => i.d.de || i.d.name || i.d.meaning || '';

// Welche Reiter ein Item hat.
function reiterFuer(item) {
  switch (item.typ) {
    case 'component': return [['name', 'Name'], ['steckt', 'Steckt in'], ['fortschritt', 'Fortschritt']];
    case 'character': return [['bausteine', 'Bausteine'], ['bedeutung', 'Bedeutung'], ['lesung', 'Lesung'], ['woerter', 'In Wörtern'], ['kontext', 'Kontext'], ['fortschritt', 'Fortschritt']];
    case 'word':      return [['zeichen', 'Zeichen'], ['bedeutung', 'Bedeutung'], ['lesung', 'Lesung'], ['kontext', 'Kontext'], ['fortschritt', 'Fortschritt']];
    case 'muster':
    case 'gwort':     return [['bedeutung', 'Bedeutung'], ['lesung', 'Lesung'], ['fortschritt', 'Fortschritt']];
    default:          return [['bedeutung', 'Bedeutung'], ['fortschritt', 'Fortschritt']];
  }
}

// ctx: { lang, items, stand, level, notizen, fragen }
// opt: { kopfLinks, untertitel, hinweis, fuss, reiter (Index oder 'letzter'), oeffne(key) }
export function itemSeite(ziel, item, ctx, opt = {}) {
  const reiter = reiterFuer(item);
  let aktiv = opt.reiter === 'letzter' ? reiter.length - 1 : Math.min(opt.reiter || 0, reiter.length - 1);
  const ton = audioText(item, ctx.lang);
  const sprich = () => ton && spiele(ton, SPRACHEN[ctx.lang].audio);
  // Ton des Items und seiner Beispielsätze schon im Hintergrund laden
  vorladen([ton, ...beispielListe(item, ctx.items).map(s => s.zh)], SPRACHEN[ctx.lang].audio);
  const st = ctx.stand.get(item.key);
  const gelernt = !!st?.started_at;
  const d = item.d;

  ziel.innerHTML = `
    <div class="itemseite">
      <div class="is-kopf typ-${e(item.typ)}">
        <div class="is-oben">
          <span>${opt.kopfLinks || ''}</span>
          <span class="is-untertitel">${e(opt.untertitel || typName(ctx.lang, item.typ))}</span>
          <span>${gelernt ? `<span class="plakette is-stufe">${e(STUFEN[st.srs].name)}</span>` : ''}</span>
        </div>
        <div class="is-zeichen${ton ? ' hoerbar' : ''}" ${ton ? 'data-a="hoeren" title="Anhören"' : ''}>${anzeigeHtml(item)}</div>
        <div class="is-bedeutung">${e(bedeutungVon(item))}</div>
        ${ton ? '<button class="klein is-ton" data-a="hoeren" aria-label="Anhören">🔊</button>' : ''}
      </div>
      ${opt.hinweis ? `<div class="is-hinweis">${opt.hinweis}</div>` : ''}
      <nav class="is-reiter">${reiter.map(([k, t], n) => `<button data-reiter="${n}" class="${n === aktiv ? 'aktiv' : ''}">${e(t)}</button>`).join('')}</nav>
      <div class="is-feld">
        <button class="is-pfeil links" data-a="zurueck" aria-label="Zurück">‹</button>
        <div class="is-inhalt" id="isInhalt"></div>
        <button class="is-pfeil rechts" data-a="weiter" aria-label="Weiter">›</button>
      </div>
      ${fragenBlock(ctx, item.key)}
      ${opt.fuss || ''}
    </div>`;

  const inhalt = ziel.querySelector('#isInhalt');
  verdrahteFragen(ziel.querySelector('.itemseite'), ctx, () => kartenText(item));

  const zeige = () => {
    ziel.querySelectorAll('[data-reiter]').forEach(b => b.classList.toggle('aktiv', Number(b.dataset.reiter) === aktiv));
    inhalt.innerHTML = `<h2>${e(reiter[aktiv][1])}</h2>` + reiterHtml(reiter[aktiv][0]);
    verdrahteNotizen();
    if (reiter[aktiv][0] === 'fortschritt') ladeFortschritt();
  };

  // ── Inhalt der Reiter ──────────────────────────────────────────────────────
  function reiterHtml(art) {
    const alle = ctx.items;
    switch (art) {
      case 'name':
        return `<dl>${zeile('Name', e(d.name))}${zeile('Quelle', quellenHtml(d.quelle, d))}
          ${d.bild ? zeile('Form', '<span class="leise">Taiwan-Norm (CNS11643 全字庫), kein eigenes Unicode-Zeichen</span>') : ''}</dl>${notizHtml('bedeutung', 'Eigene Eselsbrücke')}`;
      case 'steckt': {
        const z = alle.filter(i => i.typ === 'character' && i.voraus.includes(item.key));
        return z.length ? `<p class="leise">Dieser Baustein steckt in ${z.length} Zeichen:</p><div class="is-liste">${z.map(i => verweis(i, e(bedeutungVon(i)))).join('')}</div>`
          : '<p class="leise">Noch in keinem Zeichen der bisherigen Level.</p>';
      }
      case 'bausteine': {
        const teile = (d.zerlegung || []).map(t => {
          const i = alle.find(x => x.key === t.key);
          return i ? verweis(i, e(t.name || bedeutungVon(i))) : `<span>${t.z ? cjk(t.z) : ''} ${e(t.name || '')}</span>`;
        });
        return teile.length ? `<p class="leise">Das Zeichen besteht aus diesen Bausteinen (Schreibreihenfolge):</p><div class="is-liste">${teile.join('<span class="plus">+</span>')}</div><p class="klein-text">${quellenHtml('Quelle: CNS11643 全字庫, Zeichennorm von Taiwan')}</p>`
          : '<p class="leise">Keine Zerlegung hinterlegt.</p>';
      }
      case 'zeichen': {
        const z = [...(d.zeichen || '')].map(c => alle.find(i => i.typ === 'character' && i.d.zeichen === c));
        return `<p class="leise">Das Wort besteht aus diesen Zeichen:</p><div class="is-liste">${z.map((i, n) => i ? verweis(i, e(bedeutungVon(i))) : cjk([...d.zeichen][n])).join('<span class="plus">+</span>')}</div>`;
      }
      case 'bedeutung': {
        const weitere = (d.defs_de || []).filter(x => x && x !== d.de);
        const englisch = [d.meaning, ...(d.defs || []).slice(1)].filter(x => x && !/^CL:/.test(x)).map(x => x.replace(/\[[^\]]*\]/g, '').trim());
        return `<dl>
          ${zeile('Bedeutung', `<b>${e(d.de || d.name || '')}</b>`)}
          ${zeile('auch', e(weitere.join(' · ')))}
          ${zeile('Englisch', englisch.length ? `${e([...new Set(englisch)].join(' · '))}<br>${quellenHtml('CC-CEDICT', d)}` : '')}
          ${zeile('Japanisch', d.ja ? `${japanischHtml(d.ja)}<br>${quellenHtml('JMdict · Auswahl: KI', d)}` : '')}
          ${zeile(item.typ === 'character' ? 'Zeichen aus' : 'Wort aus', quellenHtml(d.herkunft, d))}
          ${zeile('Deutsch', quellenHtml(d.herkunft_de, d))}
          ${zeile('Antwort', d.antwort ? cjk(d.antwort) : '')}
          ${zeile('Gespräch', item.typ === 'muster' || item.typ === 'gwort' ? e(d.titel || '') : '')}
        </dl>${d.beispiele?.length && item.typ === 'muster' ? `${satzKopf('Beispiele')}${d.beispiele.map(b => satzHtml({ zh: b.zh, zy: b.zhuyin, de: b.de, q: 'ki', gespraech: d.titel })).join('')}` : ''}
        ${(item.typ === 'word' || item.typ === 'character') && beispielListe(item, alle).length
          ? `${satzKopf('Beispiele')}${kurzeListe(beispielListe(item, alle)).map(s => satzHtml(s)).join('')}` : ''}
        ${notizHtml('bedeutung', 'Eigene Eselsbrücke zur Bedeutung')}`;
      }
      case 'lesung':
        return `<div class="is-lesung">${cjk(lesungen(d).join(', '))}${ton ? ' <button class="klein" data-a="hoeren">🔊 Anhören</button>' : ''}</div>
          <dl>${zeile('seltene Lesungen', (d.weitere_lesungen || []).map(w => cjk(w.zhuyin)).join(', '))}</dl>
          ${notizHtml('lesung', 'Eigene Eselsbrücke zur Lesung')}`;
      case 'woerter': {
        const w = alle.filter(i => i.typ === 'word' && i.d.zeichen.includes(d.zeichen));
        return w.length ? `<div class="is-liste spalte">${w.map(i => verweis(i, `${cjk(i.d.zhuyin || '')} ${e(i.d.de || '')}`)).join('')}</div>`
          : '<p class="leise">Noch in keinem Wort der bisherigen Level.</p>';
      }
      case 'kontext': {
        // Taiwanische Sätze: aus Gesprächen, amtlichen Listen (unverändert) und von der
        // KI. Quelle und Übersetzung stehen an jedem.
        const liste = beispielListe(item, alle);
        return liste.length ? `${satzKopf(`${liste.length} Beispielsätze`)}${liste.map(s => satzHtml(s)).join('')}` : '<p class="leise">Noch kein Beispielsatz.</p>';
      }
      case 'fortschritt': {
        const s = ctx.stand.get(item.key);
        return `<dl>
          ${zeile('Stufe', s?.started_at ? `<span class="plakette" style="background:var(--${STUFEN[s.srs].gruppe})">${e(STUFEN[s.srs].name)}</span>` : 'noch nicht gelernt')}
          ${zeile('gelernt am', s?.started_at ? e(datum(s.started_at)) : '')}
          ${zeile('Guru erreicht', s?.passed_at ? e(datum(s.passed_at)) : '')}
          ${zeile('gebrannt', s?.burned_at ? e(datum(s.burned_at)) : '')}
          ${zeile('nächste Wiederholung', s?.burned_at ? '' : s?.available_at ? (s.available_at <= Date.now() ? 'jetzt fällig' : e(datum(s.available_at))) : '')}
        </dl><div id="isQuote">${ladeHtml('Antworten werden geladen …', true)}</div>`;
      }
    }
    return '';
  }

  // ── Notizen ────────────────────────────────────────────────────────────────
  function notizHtml(feld, titel) {
    const n = ctx.notizen?.get(item.key)?.[feld] || '';
    return `<label class="is-notiz">${e(titel)}<textarea data-notiz="${feld}" rows="2" placeholder="Notiz …">${e(n)}</textarea></label>`;
  }
  function verdrahteNotizen() {
    inhalt.querySelectorAll('[data-notiz]').forEach(t => {
      let timer = null;
      const speichern = () => {
        clearTimeout(timer);
        const alt = ctx.notizen.get(item.key) || { bedeutung: '', lesung: '' };
        if ((alt[t.dataset.notiz] || '') === t.value) return;
        daten.speichereNotiz(ctx.lang, ctx.notizen, item.key, { ...alt, [t.dataset.notiz]: t.value });
      };
      t.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(speichern, 800); });
      t.addEventListener('blur', speichern);
      t.addEventListener('keydown', ev => { if (ev.key === 'Escape') t.blur(); });
    });
  }

  // ── Fortschritt aus dem Antwort-Protokoll ──────────────────────────────────
  async function ladeFortschritt() {
    const box = inhalt.querySelector('#isQuote');
    try {
      const f = fortschritt(await daten.ladeAntwortenItem(ctx.lang, item.key));
      if (!box.isConnected) return;
      if (!f.gesamt.alle) { box.textContent = 'Noch keine Antworten in Wiederholungen.'; return; }
      const block = (titel, s) => s.alle ? `<div class="is-quote"><b>${prozent(s.anteil)}</b><span>${e(titel)}</span>
        <small>${s.richtig} von ${s.alle} richtig${titel !== 'gesamt' ? ` · Serie ${s.serie} · längste ${s.laengste}` : ''}</small></div>` : '';
      box.className = 'is-quoten';
      box.innerHTML = block('gesamt', f.gesamt) + block('Bedeutung', f.bedeutung) + block('Lesung', f.lesung);
    } catch (err) { if (box.isConnected) box.innerHTML = `<p class="fehler-klein">⚠ ${e(fehlerText(err))}</p>`; }
  }

  // ── Klicks ─────────────────────────────────────────────────────────────────
  const seite = {
    get reiterIndex() { return aktiv; },
    weiter() { if (aktiv >= reiter.length - 1) return false; aktiv++; zeige(); return true; },
    zurueck() { if (aktiv <= 0) return false; aktiv--; zeige(); return true; },
    hoeren: sprich,
    onWeiterAmEnde: null, onZurueckAmAnfang: null,
  };
  ziel.querySelector('.itemseite').addEventListener('click', ev => {
    const r = ev.target.closest('[data-reiter]');
    if (r) { aktiv = Number(r.dataset.reiter); zeige(); return; }
    if (ev.target.closest('[data-a=hoeren]')) return sprich();
    const sp = ev.target.closest('[data-spiel]');
    if (sp) return spiele(sp.dataset.spiel, SPRACHEN[ctx.lang].audio);
    if (ev.target.closest('[data-a=weiter]')) { if (!seite.weiter()) seite.onWeiterAmEnde?.(); return; }
    if (ev.target.closest('[data-a=zurueck]')) { if (!seite.zurueck()) seite.onZurueckAmAnfang?.(); return; }
    const k = ev.target.closest('[data-key]');
    if (k && opt.oeffne) opt.oeffne(k.dataset.key);
  });
  zeige();
  return seite;
}

// Pedale nur, wenn nicht gerade in ein Feld getippt wird.
export const tipptGerade = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
