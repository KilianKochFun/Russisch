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
import { fragenBlock, verdrahteFragen, kartenText } from './fragen.js';

const zeile = (titel, wert) => (wert ? `<dt>${e(titel)}</dt><dd>${wert}</dd>` : '');
const cjk = t => `<span class="cjk">${e(t)}</span>`;
const datum = t => new Date(t).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const prozent = x => (x == null ? '–' : `${Math.round(100 * x)} %`);
// Quellenangabe, wie die Lizenz (CC BY-ND 3.0 TW) sie verlangt, mit den Nutzungsbedingungen.
const MOE_LINK = '中華民國教育部《國語辭典簡編本》（版本編號：2014_20260929） <a href="https://dict.concised.moe.edu.tw/" target="_blank" rel="noopener">dict.concised.moe.edu.tw</a> · <a href="quellen/conciseddict_10312.pdf" target="_blank" rel="noopener">Nutzungsbedingungen</a>';

// Eine anklickbare Item-Zeile (Kachel + Text), öffnet das Item.
function verweis(i, text = '') {
  return `<button class="is-verweis typ-${i.typ}" data-key="${e(i.key)}"><span class="mini typ-${i.typ}">${anzeigeHtml(i)}</span><span>${text}</span></button>`;
}
const bedeutungVon = i => i.d.de || i.d.name || i.d.meaning || '';

// Alle Beispielsätze eines Items: Gespräche und eigene (mit Deutsch) zuerst,
// dann das Wörterbuch des Bildungsministeriums (ohne Übersetzung).
export function beispielListe(item, alle) {
  const d = item.d, text = d.zeichen;
  if (!text) return [];
  const ges = alle.filter(i => i.typ === 'muster').flatMap(i => (i.d.beispiele || []).map(b => ({ ...b, titel: i.d.titel })))
    .filter((s, n, l) => s.zh.includes(text) && l.findIndex(x => x.zh === s.zh) === n).slice(0, 6)
    .map(s => ({ zh: s.zh, zhuyin: s.zhuyin, de: s.de, quelle: `aus deinem Gespräch „${e(s.titel || '')}“`, art: 'gespraech' }));
  const eig = (d.eigene_beispiele || []).map(s => ({ ...s, quelle: 'selbst geschrieben, nicht aus dem Wörterbuch', art: 'eigen' }));
  const moe = (d.beispiele || []).map(s => ({ zh: s, quelle: `aus ${MOE_LINK}`, art: 'moe' }));
  return [...ges, ...eig, ...moe];
}
const satzHtml = s => `<div class="is-satz${s.art === 'eigen' ? ' eigen' : ''}"><div>${cjk(s.zh)} <button class="klein" data-spiel="${e(s.zh)}" aria-label="Anhören">🔊</button></div>
  ${s.zhuyin ? `<div class="cjk leise">${e(s.zhuyin)}</div>` : ''}${s.de ? `<div class="leise">${e(s.de)}</div>` : ''}<div class="leise klein-text">${s.quelle}</div></div>`;

// Welche Reiter ein Item hat.
function reiterFuer(item) {
  switch (item.typ) {
    case 'component': return [['name', 'Name'], ['steckt', 'Steckt in'], ['fortschritt', 'Fortschritt']];
    case 'character': return [['bausteine', 'Bausteine'], ['bedeutung', 'Bedeutung'], ['lesung', 'Lesung'], ['woerter', 'In Wörtern'], ['kontext', 'Kontext'], ['fortschritt', 'Fortschritt']];
    case 'word':      return [['zeichen', 'Zeichen'], ['bedeutung', 'Bedeutung'], ['lesung', 'Lesung'], ['kontext', 'Kontext'], ['fortschritt', 'Fortschritt']];
    case 'muster':
    case 'gwort':     return [['bedeutung', 'Bedeutung'], ['lesung', 'Lesung'], ['fortschritt', 'Fortschritt']];
    case 'alfabe':    return [['aussprache', 'Aussprache'], ['fortschritt', 'Fortschritt']];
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
        return `<dl>${zeile('Name', e(d.name))}${zeile('Quelle', `<span class="leise">${e(d.quelle || '')}</span>`)}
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
        return teile.length ? `<p class="leise">Das Zeichen besteht aus diesen Bausteinen (Schreibreihenfolge):</p><div class="is-liste">${teile.join('<span class="plus">+</span>')}</div>`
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
          ${zeile('Englisch', e([...new Set(englisch)].join(' · ')))}
          ${zeile('Englisch', item.typ === 'kuwort' ? e(d.gloss || '') : '')}
          ${zeile('Aussprache', item.typ === 'kuwort' ? e(d.aussprache || '') : '')}
          ${zeile('TOCFL', d.tocfl ? `Band ${e(d.tocfl)}` : '')}
          ${zeile('Antwort', d.antwort ? cjk(d.antwort) : '')}
          ${zeile('Gespräch', item.typ === 'muster' || item.typ === 'gwort' ? e(d.titel || '') : '')}
        </dl>${d.beispiele?.length && item.typ === 'muster' ? `<h3 class="is-zwischen">Beispiele</h3>${d.beispiele.map(b => satzHtml({ ...b, quelle: `aus deinem Gespräch „${e(d.titel || '')}“` })).join('')}` : ''}
        ${(item.typ === 'word' || item.typ === 'character') && beispielListe(item, alle).length
          ? `<h3 class="is-zwischen">Beispiel</h3>${beispielListe(item, alle).slice(0, 2).map(satzHtml).join('')}` : ''}
        ${notizHtml('bedeutung', 'Eigene Eselsbrücke zur Bedeutung')}`;
      }
      case 'lesung':
        return `<div class="is-lesung">${cjk(lesungen(d).join(' · '))}${ton ? ' <button class="klein" data-a="hoeren">🔊 Anhören</button>' : ''}</div>
          <dl>${zeile('seltene Lesungen', (d.weitere_lesungen || []).map(w => cjk(w.zhuyin)).join(' · '))}</dl>
          ${notizHtml('lesung', 'Eigene Eselsbrücke zur Lesung')}`;
      case 'woerter': {
        const w = alle.filter(i => i.typ === 'word' && i.d.zeichen.includes(d.zeichen));
        return w.length ? `<div class="is-liste spalte">${w.map(i => verweis(i, `${cjk(i.d.zhuyin || '')} ${e(i.d.de || '')}`)).join('')}</div>`
          : '<p class="leise">Noch in keinem Wort der bisherigen Level.</p>';
      }
      case 'kontext': {
        // Nur sicher taiwanische Sätze: Gespräche, eigene (markiert) und das Wörterbuch
        // des Bildungsministeriums (unverändert, ohne Übersetzung).
        const liste = beispielListe(item, alle);
        return liste.length ? liste.map(satzHtml).join('') : '<p class="leise">Noch kein Beispielsatz.</p>';
      }
      case 'aussprache':
        return `<dl>${zeile('klingt wie', e(d.de))}${zeile('Merke', e(d.merk || ''))}${zeile('Beispiel', (d.bsp || []).map(b => `${e(b[0])} [${e(b[1])}] ${e(b[2] || '')}`).join(' · '))}</dl>${notizHtml('bedeutung', 'Eigene Eselsbrücke')}`;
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
