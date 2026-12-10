// Ablauf einer Wiederholungs-Sitzung (und des Lektions-Quiz) wie bei WaniKani.
//
// - Jedes Item hat eine oder zwei Fragen (Bedeutung, Lesung). Sie kommen
//   getrennt und gemischt dran.
// - Aus einem aktiven Pool von höchstens 10 Items wird zufällig eine offene
//   Frage gezogen. So liegen Bedeutung und Lesung desselben Items nah
//   beieinander, und eine abgebrochene Sitzung lässt wenig halb Fertiges liegen.
// - Falsch beantwortet: Der Fehler wird gezählt, die Frage bleibt offen und
//   kommt später noch einmal.
// - Erst wenn ALLE Fragen eines Items einmal richtig waren, ist das Item fertig.
//   Dann meldet die Sitzung { item, fehler } — und erst dann wird gespeichert.
// - Abschluss („wrap up“): Es kommen keine neuen Items mehr in den Pool, nur
//   die angefangenen werden zu Ende gebracht.

export const POOL = 10;

// nacheinander: Nach der ersten Frage eines Items kommt sofort seine zweite
// (Bedeutung und Lesung direkt hintereinander, Reihenfolge zufällig). Wie die
// „back to back“-Einstellung bei WaniKani; ausgewertet wird trotzdem erst,
// wenn beide einmal richtig waren.
export function neueSitzung(items, { zufall = Math.random, poolGroesse = POOL, nacheinander = false } = {}) {
  const vorrat = [...items];
  const pool = [];             // [{ item, offen: [fragen], fehler }]
  let abschluss = false;
  let aktuell = null;          // { eintrag, frage }
  let letzteFrage = null;

  function auffuellen() {
    while (!abschluss && pool.length < poolGroesse && vorrat.length) {
      const item = vorrat.shift();
      pool.push({ item, offen: [...item.fragen], fehler: 0 });
    }
  }

  function naechste() {
    auffuellen();
    if (!pool.length) { aktuell = null; return null; }
    // Alle offenen Fragen im Pool; die eben gestellte möglichst nicht gleich wieder.
    let kandidaten = pool.flatMap(e => e.offen.map(frage => ({ eintrag: e, frage })));
    if (kandidaten.length > 1 && letzteFrage) {
      const andere = kandidaten.filter(k => !(k.eintrag === letzteFrage.eintrag && k.frage === letzteFrage.frage));
      if (andere.length) kandidaten = andere;
    }
    zuletztFalsch = null;
    // Direkt hintereinander: Hat das zuletzt gefragte Item noch eine ANDERE
    // offene Frage, kommt die jetzt dran.
    // Nur einmal pro Paar — war die letzte schon die zweite, geht es zufällig
    // weiter (sonst käme eine falsch beantwortete erste Frage sofort ein drittes Mal).
    const partner = nacheinander && letzteFrage && !letzteFrage.partner && pool.includes(letzteFrage.eintrag)
      && kandidaten.find(k => k.eintrag === letzteFrage.eintrag && k.frage !== letzteFrage.frage);
    aktuell = partner ? { ...partner, partner: true } : kandidaten[Math.floor(zufall() * kandidaten.length)];
    letzteFrage = aktuell;
    return { item: aktuell.eintrag.item, frage: aktuell.frage };
  }

  // richtig: true/false. Gibt { fertig: { item, fehler } } zurück, wenn das
  // Item damit abgeschlossen ist, sonst {}.
  let zuletztFalsch = null;    // { eintrag, frage } — für „doch richtig“

  function richtigVerbuchen(eintrag, frage) {
    eintrag.offen = eintrag.offen.filter(f => f !== frage);
    if (eintrag.offen.length) return {};
    pool.splice(pool.indexOf(eintrag), 1);
    return { fertig: { item: eintrag.item, fehler: eintrag.fehler } };
  }

  function antwort(richtig) {
    if (!aktuell) throw new Error('Keine Frage offen');
    const { eintrag, frage } = aktuell;
    aktuell = null;
    if (!richtig) { eintrag.fehler++; zuletztFalsch = { eintrag, frage }; return {}; }
    zuletztFalsch = null;
    return richtigVerbuchen(eintrag, frage);
  }

  // Die letzte Antwort war doch richtig (Tippfehler, falsches Pedal): Fehler
  // zurücknehmen und als richtig verbuchen. Geht nur direkt danach.
  function dochRichtig() {
    if (!zuletztFalsch) return {};
    const { eintrag, frage } = zuletztFalsch;
    zuletztFalsch = null;
    eintrag.fehler--;
    return richtigVerbuchen(eintrag, frage);
  }

  return {
    naechste,
    antwort,
    dochRichtig,
    abschliessen() { abschluss = true; },
    get imAbschluss() { return abschluss; },
    get rest() { return vorrat.length + pool.length; },
    get angefangen() { return pool.length; },
  };
}

// Reihenfolge der Wiederholungen: gemischt (Standard) oder niedrige Level zuerst.
export function ordne(items, art, zufall = Math.random) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(zufall() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  if (art === 'niedrig-zuerst') a.sort((x, y) => x.level - y.level);
  return a;
}
