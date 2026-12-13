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
// - „Zurück“: Die letzte Antwort (richtig oder falsch) lässt sich zurücknehmen,
//   solange die nächste Karte noch nicht beantwortet ist; dann kommt dieselbe
//   Frage noch einmal. War das Item damit fertig, ist es wieder offen — der
//   Aufrufer muss das Gespeicherte zurückdrehen (`zuruecknehmen` sagt es ihm).

export const POOL = 10;

export function neueSitzung(items, { zufall = Math.random, poolGroesse = POOL } = {}) {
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
    aktuell = kandidaten[Math.floor(zufall() * kandidaten.length)];
    letzteFrage = aktuell;
    return { item: aktuell.eintrag.item, frage: aktuell.frage };
  }

  // richtig: true/false. Gibt { fertig: { item, fehler } } zurück, wenn das
  // Item damit abgeschlossen ist, sonst {}.
  let letzte = null;           // { eintrag, frage, richtig, fertig } — für „Zurück“

  function antwort(richtig) {
    if (!aktuell) throw new Error('Keine Frage offen');
    const { eintrag, frage } = aktuell;
    aktuell = null;
    letzte = { eintrag, frage, richtig, fertig: false };
    if (!richtig) { eintrag.fehler++; return {}; }
    eintrag.offen = eintrag.offen.filter(f => f !== frage);
    if (eintrag.offen.length) return {};
    pool.splice(pool.indexOf(eintrag), 1);
    letzte.fertig = true;
    return { fertig: { item: eintrag.item, fehler: eintrag.fehler } };
  }

  // Letzte Antwort zurücknehmen (Fehlgriff, Tippfehler): Dieselbe Frage ist
  // wieder offen und kommt als nächste. Gibt { item, frage, richtig, fertig }
  // zurück (fertig: das Item war damit abgeschlossen und ist es nicht mehr)
  // oder null, wenn es nichts zurückzunehmen gibt. Nur einen Schritt.
  function zuruecknehmen() {
    if (!letzte) return null;
    const { eintrag, frage, richtig, fertig } = letzte;
    letzte = null;
    if (!richtig) eintrag.fehler--;
    else {
      eintrag.offen.push(frage);
      if (fertig) pool.unshift(eintrag);
    }
    aktuell = { eintrag, frage };
    letzteFrage = aktuell;
    return { item: eintrag.item, frage, richtig, fertig };
  }

  return {
    naechste,
    antwort,
    zuruecknehmen,
    get kannZurueck() { return letzte != null; },
    abschliessen() { abschluss = true; },
    get imAbschluss() { return abschluss; },
    // Noch offene Wiederholungen = Items (Bedeutung und Lesung zusammen eine).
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
