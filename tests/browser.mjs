// Rundgang durch die echte App im Browser — mit eigenem Testnutzer, nie mit
// echtem Lernstand. Läuft NICHT bei `npm test` mit (braucht Netz und Browser).
//
//   set -a && . ./.env && set +a && node tests/browser.mjs [--sichtbar]
//
// Einmalig vorher: npx playwright-core install chromium-headless-shell
//
// Der Testnutzer (test-harness@example.invalid) bekommt pro Lauf ein frisches
// Zufallspasswort über die Admin-Schnittstelle; es steht nirgends in einer
// Datei. Seine Zeilen werden vor und nach dem Lauf gelöscht, und die
// Bestenliste blendet ihn ohnehin aus.

import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SUPA = 'https://qqvmovinqupunbsexiev.supabase.co';
const KEY = process.env.SUPABASE_SECRET_KEY;
const MAIL = 'test-harness@example.invalid';
const WURZEL = path.resolve(new URL('..', import.meta.url).pathname);
const BILDER = process.env.TEST_BILDER || path.join(WURZEL, 'tests', 'bilder');
const sichtbar = process.argv.includes('--sichtbar');
if (!KEY) { console.error('SUPABASE_SECRET_KEY fehlt (vorher .env laden)'); process.exit(1); }

const admin = (p, body, method = 'POST') => fetch(SUPA + p, {
  method, headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
  body: body ? JSON.stringify(body) : undefined,
}).then(async r => ({ status: r.status, daten: await r.json().catch(() => null) }));

async function testNutzer() {
  const { daten } = await admin('/auth/v1/admin/users?per_page=200', null, 'GET');
  let u = (daten?.users || []).find(x => x.email === MAIL);
  const passwort = 'T-' + crypto.randomBytes(18).toString('base64url');
  if (!u) {
    const a = await admin('/auth/v1/admin/users', { email: MAIL, password: passwort, email_confirm: true });
    if (a.status !== 200) throw new Error('Testnutzer: ' + JSON.stringify(a.daten));
    u = a.daten;
  } else {
    const a = await admin(`/auth/v1/admin/users/${u.id}`, { password: passwort, email_confirm: true }, 'PUT');
    if (a.status !== 200) throw new Error('Passwort: ' + JSON.stringify(a.daten));
  }
  return { id: u.id, passwort };
}

const rest = (p, opt = {}) => fetch(`${SUPA}/rest/v1/${p}`, {
  ...opt, headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', ...(opt.headers || {}) },
});
async function raeumeAuf(uid) {
  for (const t of ['lernstand', 'lernlevel', 'antworten', 'notizen', 'meldungen', 'settings', 'profiles']) await rest(`${t}?user_id=eq.${uid}`, { method: 'DELETE' });
}

function server() {
  const typen = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
  return new Promise(res => {
    const s = http.createServer((req, rep) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const datei = path.join(WURZEL, p);
      if (!datei.startsWith(WURZEL) || !fs.existsSync(datei) || path.basename(datei).startsWith('.env')) { rep.writeHead(404); return rep.end(); }
      rep.writeHead(200, { 'Content-Type': typen[path.extname(datei)] || 'application/octet-stream' });
      fs.createReadStream(datei).pipe(rep);
    });
    s.listen(0, '127.0.0.1', () => res(s));
  });
}

const fehler = [];
const pruefe = (bed, text) => { if (!bed) { fehler.push(text); console.log('  ✗ ' + text); } else console.log('  ✓ ' + text); };

const nutzer = await testNutzer();
await raeumeAuf(nutzer.id);
const srv = await server();
const browser = await chromium.launch({ headless: !sichtbar });
const seite = await browser.newPage({ viewport: { width: Number(process.env.TEST_BREITE) || 900, height: 1100 } });   // TEST_BREITE=412 für Handy
const konsole = [];
seite.on('console', m => { if (m.type() === 'error') konsole.push(m.text()); });
seite.on('pageerror', e => konsole.push('pageerror: ' + e.message));
seite.on('requestfailed', r => konsole.push('request failed: ' + r.url() + ' ' + r.failure()?.errorText));
seite.on('response', r => { if (r.status() >= 400) konsole.push(`HTTP ${r.status()} ${new URL(r.url()).pathname}`); });
fs.mkdirSync(BILDER, { recursive: true });
const bild = name => seite.screenshot({ path: path.join(BILDER, name + '.png'), fullPage: true });
// Pedal: B deckt auf, A bewertet richtig — bis die Zusammenfassung kommt.
async function pedalBis(titel, max = 40) {
  for (let i = 0; i < max; i++) {
    if (await seite.isVisible(`h1:has-text("${titel}")`)) return;
    if (await seite.isVisible('[data-a=auf]')) await seite.keyboard.press('b');
    else await seite.keyboard.press('a');
    await seite.waitForTimeout(120);
  }
}

try {
  await seite.goto(`http://127.0.0.1:${srv.address().port}/`);
  console.log('Anmelden');
  await seite.fill('input[type=email]', MAIL);
  await seite.fill('input[type=password]', nutzer.passwort);
  await seite.click('form button');
  await seite.waitForSelector('#bereiche', { timeout: 30000 });

  console.log('Startseite');
  const startZeilen = await seite.locator('[data-bereich=vokabeln] [data-z] > span').allTextContents();
  pruefe(startZeilen.length === 3 && startZeilen[0] === 'Level 1' && startZeilen[1] === '0 Wiederholungen' && /^\d+ Lektionen$/.test(startZeilen[2]),
    `Startseite zeigt Level, Wiederholungen, Lektionen je in einer Zeile (${startZeilen.join(' | ')})`);
  pruefe(await seite.locator('#bereiche [data-bereich]').count() === 2 && !(await seite.isEnabled('[data-a=alle]')), 'Vokabeln und Gespräche zur Wahl, „Alle Wiederholungen“ leer');
  pruefe(!/kurd/i.test(await seite.textContent('body')) && await seite.title() === 'Mandarin (Taiwan)', 'nur Mandarin');
  await bild('1-start');
  // von der Startseite in einen Bereich
  const zuBereich = async id => {
    await seite.waitForSelector('#bereiche', { timeout: 30000 });
    await seite.click(`#bereiche [data-bereich=${id}]`);
    await seite.waitForSelector('.widgets');
  };

  console.log('Überblick Vokabeln');
  await seite.click('#bereiche [data-bereich=vokabeln]');
  await seite.waitForSelector('h1:has-text("Vokabeln · Level 1")');
  pruefe(await seite.locator('.widgets .typ-muster, .widgets .typ-gwort, .widgets .typ-bg-muster').count() === 0, 'Überblick Vokabeln ohne Gesprächskarten');
  const nLekt = Number(await seite.textContent('[data-a=lekt] b'));
  pruefe(nLekt > 0, `Lektionen offen: ${nLekt}`);
  await bild('2-ueberblick');

  console.log('Item-Fenster: Reiter mit Pedal, Notiz, Escape');
  await seite.click('.widgets [data-key^="component:"] >> nth=0');
  await seite.waitForSelector('.overlay .itemseite');
  const reiterZahl = await seite.locator('.overlay [data-reiter]').count();
  await seite.keyboard.press('c');
  pruefe(reiterZahl >= 3 && await seite.getAttribute('.overlay [data-reiter="1"]', 'class') === 'aktiv', `Fenster hat ${reiterZahl} Reiter, C (rechts) wechselt zum nächsten`);
  await seite.keyboard.press('a');
  pruefe(await seite.getAttribute('.overlay [data-reiter="0"]', 'class') === 'aktiv', 'A (links) geht einen Reiter zurück');
  await seite.fill('.overlay textarea[data-notiz]', 'Test-Notiz');
  await seite.click('.overlay .is-bedeutung');           // Feld verlassen → speichern
  await bild('2b-item-fenster');
  await seite.waitForTimeout(2500);
  const notiz = await (await rest(`notizen?user_id=eq.${nutzer.id}&select=bedeutung`)).json();
  pruefe(notiz.length === 1 && notiz[0].bedeutung === 'Test-Notiz', 'Notiz wird gespeichert');
  // Frage stellen: Entwurf übersteht das Schließen, Senden speichert
  await seite.click('.overlay .fragen summary');
  await seite.fill('.overlay .fragen textarea', 'Stimmt der Name?');
  await seite.click('.overlay .is-bedeutung');
  await seite.keyboard.press('Escape');
  pruefe(!(await seite.isVisible('.overlay')), 'Escape schließt das Fenster');
  await seite.click('.widgets [data-key^="component:"] >> nth=0');
  await seite.waitForSelector('.overlay .fragen');
  pruefe(await seite.inputValue('.overlay .fragen textarea') === 'Stimmt der Name?', 'angefangene Frage ist nach dem Schließen noch da');
  await seite.click('.overlay [data-fr-senden]');
  pruefe((await seite.textContent('.overlay .fr-eintrag')).includes('offen'), 'gesendete Frage steht als offen unter der Karte');
  await bild('2c-frage');
  await seite.waitForTimeout(2500);
  const frage = await (await rest(`meldungen?user_id=eq.${nutzer.id}&select=id,card_key,text,status`)).json();
  pruefe(frage.length === 1 && frage[0].text === 'Stimmt der Name?' && frage[0].status === 'offen' && frage[0].card_key.startsWith('component:'), 'Frage ist gespeichert');
  await seite.keyboard.press('Escape');
  await seite.click('.widgets [data-key^="character:"] >> nth=0');
  await seite.click('.overlay [data-reiter]:has-text("Bedeutung")');
  const herkunft = await seite.textContent('.overlay .itemseite');
  pruefe(/Zeichen aus/.test(herkunft) && /TOCFL|Bildungsakademie/.test(herkunft) && /HanDeDict|KI|festgelegt/.test(herkunft) && !/Claude/.test(herkunft), 'Karte nennt, woher Zeichen und Bedeutung kommen');
  const listenLink = await seite.locator('.overlay .itemseite dd a[href*="tocfl.html#L"], .overlay .itemseite dd a[href*="tbcl"]').first().getAttribute('href');
  pruefe(/202[24]/.test(herkunft) && !!listenLink, 'Quelle nennt das Jahr und verlinkt den Eintrag in der Liste');
  const ja = await seite.$$eval('.overlay a.ja', l => l.map(a => ({ text: a.textContent, ziel: a.href, sprache: a.lang })));
  pruefe(ja.length >= 1 && ja.every(x => x.ziel.startsWith('https://jisho.org/search/') && x.sprache === 'ja') && await seite.locator('.overlay a[href^="https://ja.wiktionary.org/wiki/"]').count() === 1, `Japanisch mit Lesung, Link und Quelle: ${ja.map(x => x.text).join(' · ')}`);
  await bild('2c-herkunft');

  console.log('Beispielsätze: Quelle an jedem Satz, Deutsch ausblenden und wieder einblenden');
  await seite.click('.overlay [data-reiter]:has-text("Kontext")');
  const saetze = seite.locator('.overlay .is-satz');
  const satzZahl = await saetze.count();
  const angaben = await seite.locator('.overlay .is-satz .satz-quelle').allTextContents();
  pruefe(satzZahl >= 2 && angaben.length === satzZahl && angaben.every(a => /^Quelle: (KI|中華民國教育部|國家教育研究院)/.test(a)), `Kontext: ${satzZahl} Sätze, jeder mit Quelle`);
  const links = await seite.locator('.overlay .is-satz').evaluateAll(l => l.every(s => /Quelle: KI/.test(s.textContent) || s.querySelector('.satz-quelle a[href^="https://"]')));
  pruefe(links && angaben.every(a => a.startsWith('Quelle: KI') || a.endsWith('Übersetzung: KI')), 'amtliche Sätze: Link zur Quelle, Übersetzung als KI markiert');
  const sichtbarDe = () => seite.locator('.overlay .de-text:visible').count();
  pruefe(await sichtbarDe() === satzZahl, 'Deutsch steht unter jedem Satz');
  await bild('2d-saetze');
  await seite.locator('.overlay [data-deutsch]').first().click();
  pruefe(await sichtbarDe() === satzZahl - 1 && await seite.isVisible('.overlay .de-zu:visible'), 'Antippen blendet ein Deutsch aus');
  await seite.locator('.overlay [data-deutsch]').first().click();
  pruefe(await sichtbarDe() === satzZahl, 'nochmal antippen blendet es ein');
  await seite.click('.overlay [data-deutsch-alle]');
  pruefe(await sichtbarDe() === 0 && (await seite.textContent('.overlay [data-deutsch-alle]')) === 'Deutsch einblenden', 'Schalter blendet alle aus');
  await bild('2e-saetze-zu');
  await seite.keyboard.press('Escape');
  await seite.waitForTimeout(1500);
  await seite.reload();
  await seite.waitForSelector('#bereiche', { timeout: 30000 });
  await seite.click('[data-bereich=vokabeln]');
  await seite.waitForSelector('.widgets');
  await seite.click('.widgets [data-key^="character:"] >> nth=1');
  await seite.click('.overlay [data-reiter]:has-text("Kontext")');
  pruefe(await seite.locator('.overlay .is-satz').count() >= 2 && await sichtbarDe() === 0, 'ausgeblendet bleibt nach dem Neuladen');
  await seite.click('.overlay [data-deutsch-alle]');
  pruefe(await sichtbarDe() > 0, 'Schalter blendet alle wieder ein');
  await seite.keyboard.press('Escape');

  console.log('Lektion (mit Pedal C, auch im Tipp-Modus)');
  await seite.click('[data-a=lekt]');
  await seite.waitForSelector('.itemseite');
  await bild('3-lektion');
  for (let i = 0; i < 40 && !(await seite.isVisible('.karte .frage')); i++) {
    await seite.keyboard.press('c');                     // Reiter für Reiter, Item für Item, dann Quiz
    await seite.waitForTimeout(60);
  }
  pruefe(await seite.isVisible('.karte .frage'), 'Lektion lässt sich mit C bis ins Quiz durchblättern');

  console.log('Quiz: erste Karte falsch tippen, auf der nächsten „Zurück“, nochmal falsch, dann Pedal');
  await seite.waitForSelector('#eingabe');
  pruefe(!(await seite.isVisible('[data-a=zurueck]')), 'erste Karte hat kein „Zurück“');
  const ersteKarte = await seite.textContent('.karte .zeichen');
  await seite.fill('#eingabe', 'qqq');
  await seite.keyboard.press('Enter');
  await seite.waitForSelector('.antwort.falsch');
  pruefe(await seite.isVisible('.loesung'), 'falsche Antwort zeigt die Lösung');
  await bild('4-falsch');
  await seite.keyboard.press('Enter');                   // Weiter
  await seite.waitForSelector('#eingabe:not([readonly])');
  pruefe(await seite.isVisible('[data-a=zurueck]'), 'nächste Karte hat oben „Zurück“');
  await seite.click('[data-a=zurueck]');
  pruefe(await seite.textContent('.karte .zeichen') === ersteKarte && await seite.isEditable('#eingabe') && !(await seite.isVisible('[data-a=zurueck]')),
    '„Zurück“ holt die letzte Karte wieder, ohne weiteres Zurück');
  await seite.fill('#eingabe', 'qqq');
  await seite.keyboard.press('Enter');
  await seite.waitForSelector('.antwort.falsch');
  await seite.keyboard.press('Enter');
  await seite.click('[data-a=modus]');
  await seite.waitForSelector('[data-a=auf]');
  pruefe(true, 'Umschalten auf Pedal');
  await pedalBis('neue Items gelernt');
  pruefe(await seite.isVisible('h1:has-text("neue Items gelernt")'), 'Quiz endet mit Zusammenfassung');
  await bild('5-quiz-ende');
  await seite.waitForTimeout(2500);   // Warteschlange abschicken lassen

  let zeilen = await (await rest(`lernstand?user_id=eq.${nutzer.id}&select=item_key,srs,available_at`)).json();
  pruefe(zeilen.length === 5 && zeilen.every(z => z.srs === 1 && z.available_at), `5 Items gespeichert auf Stufe 1 (${zeilen.length})`);

  console.log('Wiederholung');
  await rest(`lernstand?user_id=eq.${nutzer.id}`, { method: 'PATCH', body: JSON.stringify({ available_at: new Date(Date.now() - 3600e3).toISOString() }) });
  await seite.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('stand:')).forEach(k => localStorage.removeItem(k)));
  await seite.reload();
  await seite.waitForSelector('#bereiche', { timeout: 30000 });
  pruefe(await seite.textContent('[data-a=alle] b') === '5' && (await seite.textContent('[data-bereich=gespraeche] [data-z]')).includes('0 Wiederholungen'), 'Bereichswahl: 5 insgesamt, Gespräche 0');
  await seite.click('[data-bereich=vokabeln]');
  await seite.waitForSelector('[data-a=wdh] b');
  pruefe(await seite.textContent('[data-a=wdh] b') === '5', '5 Wiederholungen fällig');
  await seite.click('[data-a=wdh]');
  await seite.waitForSelector('[data-a=auf]');
  pruefe((await seite.textContent('.sitzung-kopf .leise')).startsWith('5 übrig'), 'Kopf zählt Items („5 übrig“)');
  // erste Frage falsch, Rest richtig — Pedal B deckt auf, C falsch geht sofort weiter
  await seite.keyboard.press('a'); await seite.waitForTimeout(100);
  pruefe(!(await seite.isVisible('[data-a=ja]')), 'Pedal A deckt nicht auf');
  await seite.keyboard.press('b'); await seite.waitForTimeout(100);
  const falschesItem = await seite.textContent('.karte .zeichen');
  await seite.keyboard.press('c'); await seite.waitForTimeout(150);
  pruefe(await seite.isVisible('[data-a=auf]') && await seite.isVisible('[data-a=zurueck]'), 'Falsch geht sofort zur nächsten Karte, dort „Zurück“');
  await bild('6-wdh-falsch');
  // Pedal C auf der neuen Karte = letzte Karte zurück, gleich aufgedeckt; dann wirklich falsch
  await seite.keyboard.press('c'); await seite.waitForTimeout(150);
  pruefe(await seite.textContent('.karte .zeichen') === falschesItem && await seite.isVisible('[data-a=ja]') && !(await seite.isVisible('[data-a=zurueck]')),
    'Pedal C holt die letzte Karte zum neu Bewerten');
  await seite.keyboard.press('c'); await seite.waitForTimeout(150);
  // nächste Karte richtig (Item damit fertig und gespeichert), dann zurück und nochmal richtig
  await seite.keyboard.press('b'); await seite.waitForTimeout(100);
  const richtigesItem = await seite.textContent('.karte .zeichen');
  await seite.keyboard.press('a'); await seite.waitForTimeout(150);
  pruefe(richtigesItem !== falschesItem && await seite.isVisible('[data-a=zurueck]'), 'richtig geht sofort weiter, dort „Zurück“');
  await seite.keyboard.press('c'); await seite.waitForTimeout(150);   // fertiges Item zurückholen
  pruefe(await seite.textContent('.karte .zeichen') === richtigesItem && await seite.isVisible('[data-a=ja]'), 'auch ein schon gespeichertes Item lässt sich zurückholen');
  await seite.keyboard.press('a'); await seite.waitForTimeout(150);   // nochmal richtig
  await seite.keyboard.press('b'); await seite.waitForTimeout(100);
  pruefe(!(await seite.isVisible('[data-a=zurueck]')), 'nach dem Aufdecken ist „Zurück“ weg');
  await seite.keyboard.press('a'); await seite.waitForTimeout(150);
  await pedalBis('wiederholt');
  pruefe(await seite.isVisible('h1:has-text("5 Items wiederholt")'), 'Wiederholung endet mit Zusammenfassung');
  await bild('7-wdh-ende');
  await seite.waitForTimeout(2500);
  zeilen = await (await rest(`lernstand?user_id=eq.${nutzer.id}&select=item_key,srs`)).json();
  const stufen = zeilen.map(z => z.srs).sort().join(',');
  pruefe(stufen === '1,2,2,2,2', `Stufen nach Wiederholung 1× Fehler → 1, 4× richtig → 2 (${stufen}; falsch war ${falschesItem.trim()})`);
  const prot = await (await rest(`antworten?user_id=eq.${nutzer.id}&select=richtig`)).json();
  pruefe(prot.length === 6 && prot.filter(z => !z.richtig).length === 1, `Antwort-Protokoll: 6 Antworten, 1 falsch — „Zurück“ legt keine zweite Zeile an (${prot.length})`);

  console.log('Bereich Gespräche');
  await seite.keyboard.press('a');                       // Zusammenfassung → Überblick (Pedal A, links)
  await seite.waitForSelector('.widgets');
  await seite.click('.kopf [data-a=zurueck]');           // → Start
  await seite.click('[data-bereich=gespraeche]');
  await seite.waitForSelector('h1:has-text("Gespräche · Level 1")');
  await seite.waitForFunction(() => !document.querySelector('.widgets .laden'), null, { timeout: 15000 });
  const level = '.widget[data-w=level]';
  pruefe(await seite.locator(`${level} .kasten`).count() === 4 && await seite.locator(`${level} .mini.typ-muster.frei`).count() === 8 && await seite.locator(`${level} .mini.typ-gwort.frei`).count() === 16,
    'Level-Widget: 4 Kästen, 8 Muster und 16 Wörter gleichzeitig frei');
  pruefe(await seite.textContent('[data-a=lekt] b') === '24' && !(await seite.isEnabled('[data-a=wdh]')) && !(await seite.isEnabled('[data-a=hoeren]')) && !(await seite.isEnabled('[data-a=chat]')) && !(await seite.isVisible('[data-w-a=chat]')) && !(await seite.isVisible('[data-w-a=hoeren]')) && !(await seite.isVisible('[data-szene]')),
    'Level 1: 24 Lektionen, Hören und Sprechen noch zu');
  pruefe((await seite.textContent('[data-a=hoeren]')).includes('noch 22 Karten bis Guru') && await seite.isVisible('[data-w-a=lesen]'), 'Kachel nennt den Grund, Durchlesen geht');
  pruefe((await seite.textContent(level)).includes('Noch 22 Karten auf Guru, dann gehen Hören und Sprechen auf (22 von 24 Karten).'), 'Level-Widget sagt, was bis zu den Dialogen fehlt');
  pruefe((await seite.textContent('.widget[data-w=erledigt] .dreier')).replace(/\s+/g, ' ').trim().startsWith('0'), 'Statistik der Gespräche ist leer, obwohl Vokabeln wiederholt wurden');
  await bild('11-gespraeche');

  // Gesperrtes Level: alles ansehen, nichts üben
  await seite.click('[data-w-a="level+"]');
  pruefe((await seite.textContent(level)).includes('Level 2 🔒') && await seite.locator(`${level} .mini.gesperrt`).count() === 22, 'Level 2 lässt sich ansehen, alle 22 Karten gesperrt');
  pruefe(!(await seite.isVisible('[data-w-a=chat]')) && !(await seite.isVisible('[data-w-a=hoeren]')), 'Level 2: kein Hören, kein Sprechen');
  await seite.click(`${level} .mini.typ-muster >> nth=0`);
  await seite.waitForSelector('.overlay .itemseite');
  pruefe((await seite.textContent('.overlay .is-hinweis')).includes('kommt mit Level 2 (Convenience Store)'), 'gesperrtes Muster öffnet sich und nennt den Grund');
  await seite.keyboard.press('Escape');
  await bild('11b-gesperrt');
  for (const [nr, szenen] of [[2, 13], [3, 10], [4, 7]]) {
    if (nr > 2) await seite.click('[data-w-a="level+"]');
    await seite.click('[data-w-a=lesen]');
    await seite.waitForSelector('.lesen');
    pruefe(await seite.locator('.lesen > section').count() === szenen && await seite.locator('.lesen .blase .zh').count() > 40 && !(await seite.isVisible('[data-a=chat]')), `Level ${nr} durchlesen: ${szenen} Szenen, kein Üben`);
    if (nr === 2) {
      await bild('12-lesen');
      await seite.click('.kopf [data-deutsch-alle]');
      pruefe(await seite.locator('.lesen .de-text:visible').count() === 0 && await seite.locator('.lesen .blase .zh:visible').count() > 40, 'Durchlesen: Deutsch lässt sich ausblenden');
      await seite.click('.kopf [data-deutsch-alle]');
      await seite.click('[data-lese-szene=suchen] .fragen summary');
      await seite.fill('[data-lese-szene=suchen] .fragen textarea', 'Sagt man das so?');
      await seite.click('[data-lese-szene=suchen] [data-fr-senden]');
      pruefe(await seite.isVisible('[data-lese-szene=suchen] .fr-eintrag'), 'Frage an einer Dialog-Szene');
    }
    await seite.click('.kopf [data-a=zurueck]');
    await seite.waitForSelector('.widgets');
  }
  for (let n = 0; n < 3; n++) await seite.click('[data-w-a="level-"]');

  // Schema-Blatt
  await seite.click('[data-w-a=schema]');
  await seite.waitForSelector('.schema-muster');
  pruefe(!(await seite.isVisible('[data-a=chat]')), 'Muster & Kontext bietet das Gespräch noch nicht an');
  pruefe(await seite.locator('.schema-muster > .kachel').count() === 8 && await seite.locator('.schema-wort').count() > 10 && await seite.locator('.schema-kontext').count() >= 4,
    'Schema-Blatt Level 1: 8 Muster, Wörter, Kontext');
  pruefe(await seite.locator('.schema-kontext .satz-quelle').count() === await seite.locator('.schema-kontext').count() && await seite.locator('.schema-bsp .de-text:visible').count() > 5, 'jeder Hintergrund-Text nennt seine Quelle, Beispiele mit Deutsch');
  await bild('14-schema');
  await seite.click('[data-a=zurueck]');

  // Muster lernen: Karten vorn Mandarin mit Ton, gefragt Deutsch
  await seite.click('[data-a=lekt]');
  await seite.waitForSelector('[data-a=quiz]');
  await seite.click('[data-a=quiz]');
  await seite.waitForSelector('[data-a=auf]');
  pruefe((await seite.textContent('.karte .frage')).includes('Bedeutung') && /\p{Script=Han}/u.test(await seite.textContent('.karte .vorn .zeichen')) && await seite.isVisible('.karte [data-a=hoeren]'), 'Gesprächskarte: vorn Mandarin mit Ton, gefragt ist das Deutsche');
  await seite.keyboard.press('a'); await seite.waitForTimeout(100);
  pruefe(await seite.isVisible('[data-a=auf]') && !(await seite.isVisible('.karte .loesung')), 'A spielt vor dem Aufdecken nur den Ton');
  await bild('15a-muster-vorn');
  pruefe(await seite.isVisible('.modus-label') && !(await seite.isVisible('[data-a=modus]')), 'Gesprächskarten werden immer selbst bewertet');
  await seite.keyboard.press('b'); await seite.waitForTimeout(100);
  await bild('15-muster-karte');
  await pedalBis('neue Items gelernt');
  await seite.waitForTimeout(2500);
  const muster = await (await rest(`lernstand?user_id=eq.${nutzer.id}&or=(item_key.like.muster:*,item_key.like.gwort:*)&select=item_key,srs`)).json();
  pruefe(muster.length === 5 && muster.every(z => z.srs === 1) && muster.filter(z => z.item_key.startsWith('muster:')).length === 1, `5 Karten gelernt, Muster und Wörter gemischt (${muster.map(z => z.item_key).join(' ')})`);

  // Neu laden und zur Level-Seite (nach Änderungen am Lernstand von außen)
  const zumLevel = async () => {
    await seite.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('stand:')).forEach(k => localStorage.removeItem(k)));
    await seite.reload();
    await zuBereich('gespraeche');
  };
  // Wiederholungen der Level-Karten: oben wie auf der Startseite
  await rest(`lernstand?user_id=eq.${nutzer.id}&or=(item_key.like.muster:*,item_key.like.gwort:*)`, { method: 'PATCH', body: JSON.stringify({ available_at: new Date(Date.now() - 3600e3).toISOString() }) });
  await zumLevel();
  pruefe(await seite.textContent('[data-a=wdh] b') === '5' && await seite.textContent('[data-a=lekt] b') === '19', 'Gespräche: 5 Wiederholungen, noch 19 Lektionen');
  await seite.click('[data-a=wdh]');
  await seite.waitForSelector('.karte .frage');
  await pedalBis('Items wiederholt');
  pruefe(await seite.isVisible('h1:has-text("5 Items wiederholt")'), 'Wiederholung nur mit Gesprächskarten');
  await seite.keyboard.press('a');                       // Zusammenfassung → zurück (Pedal A, links)
  await seite.waitForSelector('h1:has-text("Gespräche · Level 1")');
  pruefe(true, 'Zusammenfassung führt zurück zum Überblick der Gespräche');
  await seite.waitForTimeout(2500);                      // Warteschlange abschicken lassen, sonst überschreibt sie gleich das Guru

  // Guru simulieren
  const daten = (await (await rest('vocab_items?language=eq.chinese-tw&item_type=eq.dialog&level=eq.1&select=data')).json())[0].data;
  const guru = async keys => {
    const jetzt = new Date().toISOString(), spaeter = new Date(Date.now() + 99 * 3600e3).toISOString();
    await rest('lernstand?on_conflict=user_id,lang,item_key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify(keys.map(k => ({ user_id: nutzer.id, lang: 'chinese-tw', item_key: k, srs: 5, started_at: jetzt, passed_at: jetzt, available_at: spaeter }))) });
    await zumLevel();
  };
  const karten1 = [...daten.schema.muster.map(m => 'muster:' + m.zh), ...daten.schema.woerter.map(w => 'gwort:' + w.zh)];
  // 21 von 24 sitzen, die 22. ist fällig: ihre Wiederholung öffnet Hören und Sprechen
  await rest(`lernstand?user_id=eq.${nutzer.id}&or=(item_key.like.muster:*,item_key.like.gwort:*)`, { method: 'DELETE' });
  await rest('lernstand', { method: 'POST', body: JSON.stringify([{ user_id: nutzer.id, lang: 'chinese-tw', item_key: karten1[21], srs: 4, started_at: new Date().toISOString(), available_at: new Date(Date.now() - 3600e3).toISOString() }]) });
  await guru(karten1.slice(0, 21));
  pruefe(!(await seite.isEnabled('[data-a=hoeren]')) && !(await seite.isEnabled('[data-a=chat]')) && (await seite.textContent('[data-a=chat]')).includes('noch 1 Karte bis Guru'), '21 von 24 Karten: Hören und Sprechen noch zu');
  await bild('11d-fast-offen');
  await seite.click('[data-a=wdh]');
  await seite.waitForSelector('[data-a=auf]');
  await seite.keyboard.press('b'); await seite.waitForTimeout(100);
  await seite.keyboard.press('a');
  await seite.waitForSelector('.toast:has-text("Hören und Sprechen von Level 1 sind frei")', { timeout: 5000 });
  await seite.waitForSelector('h1:has-text("wiederholt")');
  await seite.keyboard.press('a');
  await seite.waitForSelector('.widgets');
  pruefe(await seite.isEnabled('[data-a=hoeren]') && await seite.isEnabled('[data-a=chat]') && await seite.isVisible('[data-w-a=hoeren]') && await seite.isVisible('[data-szene=danke]'), 'die 22. Karte öffnet beide, mit Meldung');
  pruefe((await seite.textContent(level)).includes('Bis Level 2 fehlen noch: 17 Hörgespräche verstehen · 5 Gespräche mit mindestens 80 % sprechen.'), 'danach steht da, was bis Level 2 fehlt');
  await seite.waitForTimeout(2500);
  await guru(karten1);
  pruefe(await seite.textContent('[data-a=lekt] b') === '0' && await seite.locator(`${level} .mini.bestanden`).count() === 24 && (await seite.textContent('h1')).includes('Level 1'),
    'alle Karten auf Guru → Kacheln fertig, aber ohne Dialoge kein Level 2');

  console.log('Gesprächs-Chat');
  await seite.click('[data-a=chat]');
  await seite.waitForSelector('.chat .chat-info.ort');
  await bild('13-chat-0');
  // bis zur ersten eigenen Zeile: B deckt auf, dann A gewusst; bei der anderen Person B weiter
  for (let n = 0; n < 6 && !(await seite.isVisible('.chat .blase.du.offen')); n++) { await seite.keyboard.press('b'); await seite.waitForTimeout(60); }
  pruefe(await seite.isVisible('.chat .blase.du.offen .zh') && !(await seite.isVisible('.chat .blase.du.offen .de')), 'deine Zeile: erst Mandarin');
  await bild('13a-chat-du');
  await seite.keyboard.press('a'); await seite.waitForTimeout(60);
  pruefe(await seite.isVisible('.chat .blase.du.offen'), 'A deckt deine Zeile nicht auf (nur B)');
  await seite.keyboard.press('b'); await seite.waitForTimeout(60);
  pruefe(await seite.isVisible('[data-a=ja]') && await seite.isVisible('[data-a=nein]'), 'nach dem Aufdecken: Gewusst / Nicht gewusst');
  await bild('13b-chat-bewerten');
  await seite.keyboard.press('a'); await seite.waitForTimeout(60);
  pruefe(await seite.isVisible('.chat .urteil.ja'), 'A: gewusst');
  for (let n = 0; n < 80 && !(await seite.isVisible('.chat .chat-info.ende')); n++) {
    await seite.keyboard.press(await seite.isVisible('[data-a=ja]') ? 'a' : 'b'); await seite.waitForTimeout(40);
  }
  const endText = await seite.textContent('.chat .chat-info.ende');
  pruefe(endText.includes('100 %') && endText.includes('1 / 5'), `ganzes Gespräch mit 100 % zählt fürs Level (${endText.trim()})`);
  await bild('13c-chat-ende');
  await seite.waitForTimeout(1500);
  const einst = await (await rest(`settings?user_id=eq.${nutzer.id}&select=data`)).json();
  pruefe(einst[0]?.data?.app2?.gespraechErfolge?.['1'] === 1, 'Erfolg ist gespeichert');
  await seite.click('[data-a=zurueck]');
  await seite.waitForSelector('.widgets');
  pruefe((await seite.textContent('.dialog-punkte')).includes('1 / 5 Gespräche') && await seite.locator('.dialog-punkte i.voll').count() === 1, 'Überblick zeigt 1 / 5 (ein voller Punkt)');
  await bild('11c-level-dialog');
  await seite.click('[data-szene="danke"]');
  await seite.waitForSelector('.chat .chat-info.trenner');
  pruefe(true, 'Szene einzeln üben');
  await seite.click('[data-a=zurueck]');
  await seite.waitForSelector('.widgets');
  await seite.click('.kopf [data-a=zurueck]');           // → Start
  await seite.waitForSelector('#bereiche');

  console.log('Fragen: Antwort von außen, Liste, erledigt');
  await rest(`meldungen?id=eq.${frage[0].id}`, { method: 'PATCH', body: JSON.stringify({ status: 'bleibt', antwort: 'Ja, der Name stimmt.' }) });
  await seite.reload();
  await seite.waitForSelector('#bereiche', { timeout: 30000 });
  pruefe((await seite.textContent('[data-a=fragen]')).includes('1 Antwort · 1 offen'), 'Knopf zählt 1 Antwort, 1 offen');
  await seite.click('[data-a=fragen]');
  await seite.waitForSelector('.fr-liste');
  pruefe((await seite.textContent('.fr-eintrag.da .fr-antwort')) === 'Ja, der Name stimmt.', 'Antwort steht unter der Frage');
  await bild('16-fragen');
  await seite.click('.fr-szene');
  await seite.waitForSelector('.lesen');
  await seite.click('.kopf [data-a=zurueck]');
  await seite.waitForSelector('.fr-liste');
  await seite.click('.fr-eintrag.da [data-fr-zu]');
  pruefe(!(await seite.isVisible('.fr-eintrag.da')) || !(await seite.locator('.fr-eintrag.da').first().isVisible()), '„Erledigt“ räumt die Frage weg');
  await seite.waitForTimeout(2500);
  const nachher = await (await rest(`meldungen?user_id=eq.${nutzer.id}&select=id,status,antwort&order=id`)).json();
  pruefe(nachher.length === 2 && nachher[0].status === 'erledigt' && nachher[0].antwort === 'Ja, der Name stimmt.' && nachher[1].status === 'offen', 'Status gespeichert, Antwort bleibt erhalten');
  await seite.click('.kopf [data-a=zurueck]');
  await seite.click('[data-bereich=vokabeln]');
  await seite.waitForSelector('[data-a=lekt] b');
  const lektNachher = Number(await seite.textContent('[data-a=lekt] b'));
  pruefe(lektNachher === nLekt - 5, `Gesprächskarten zählen nicht zu den normalen Lektionen (${lektNachher} = ${nLekt} − 5)`);

  console.log('Hören');
  await seite.click('[data-a=zurueck]');                 // → Start
  await seite.waitForSelector('#bereiche');
  pruefe(await seite.locator('#bereiche > button').count() === 2 && (await seite.textContent('[data-bereich=gespraeche]')).includes('Hören: heute 0 von 10'), 'Startseite: Hören steht bei den Gesprächen, heute 0 von 10');
  await zuBereich('gespraeche');
  pruefe(/0 \/ 18.*Hören.*heute 0 von 10/.test(await seite.textContent('[data-a=hoeren]')), 'Überblick: 0 / 18 verstanden');
  await bild('17-gespraeche');
  await seite.click('[data-a=hoeren]');
  await seite.waitForSelector('.hoer-personen');
  const hoerStuecke = (await (await rest('vocab_items?language=eq.chinese-tw&item_type=eq.hoeren&select=data')).json()).map(z => z.data);
  const cjk = /[\u4e00-\u9fff]/;
  let hoerOk = true, hoerLayout = true;
  for (let n = 0; n < 10; n++) {
    if (cjk.test(await seite.textContent('#hoer'))) hoerOk = false;                  // vor der Antwort kein Mandarin
    if (n === 0) await bild('17a-hoeren-zuhoeren');
    await seite.keyboard.press('b');
    await seite.waitForSelector('.hoer-antwort');
    if (n === 0) await bild('17b-hoeren-frage');
    if (cjk.test(await seite.textContent('#hoer'))) hoerOk = false;
    const frage = await seite.textContent('.hoer-frage');
    const texte = await seite.locator('.hoer-antwort > span:last-child').allTextContents();
    const passt = hoerStuecke.filter(s => s.frage === frage && [...s.antworten].sort().join() === [...texte].sort().join());
    if (!passt.length) hoerOk = false;
    // die ersten zwei absichtlich falsch, sonst richtig (gleiche Frage mit denselben Antworten: über die Auflösung geprüft)
    const richtig = texte.indexOf(passt[0].antworten[0]);
    await seite.keyboard.press('abc'[n < 2 ? (richtig + 1) % 3 : richtig]);
    await seite.waitForSelector('.hoer-text .zh');
    if (await seite.locator('.hoer-antwort.ok').count() !== 1) hoerOk = false;
    if (n === 0) await bild('17c-hoeren-antwort');
    if (await seite.evaluate(() => document.documentElement.scrollWidth > innerWidth)) hoerLayout = false;
    await seite.keyboard.press('b');
  }
  await seite.waitForSelector('#hoer h1');
  pruefe(hoerOk, 'vor der Antwort kein Mandarin zu sehen, danach Text und genau eine richtige Antwort');
  pruefe(hoerLayout, 'nichts breiter als der Bildschirm');
  const hoerEnde = await seite.textContent('#hoer h1');
  pruefe(/^[678] von 10 verstanden$/.test(hoerEnde) && await seite.locator('.hoer-falsch').count() === 10 - parseInt(hoerEnde), `Ergebnis mit den falschen Gesprächen (${hoerEnde})`);
  await bild('17d-hoeren-ende');
  await seite.waitForTimeout(2500);
  const hoerStand = (await (await rest(`settings?user_id=eq.${nutzer.id}&select=data`)).json())[0].data.app2.hoeren;
  pruefe(hoerStand.heute === 10 && Object.keys(hoerStand.stuecke).length === 10, 'Stand gespeichert: 10 heute');
  await seite.keyboard.press('a');
  await seite.waitForSelector('.widgets');
  pruefe(new RegExp(`${parseInt(hoerEnde)} / 18.*heute 10 gehört`).test(await seite.textContent('[data-a=hoeren]')), 'Überblick: verstandene Gespräche und heute 10 gehört');

  console.log('Level-Aufstieg');
  // Karten sind schon Guru; 5 Gespräche und 16 von 18 Hörgesprächen dazu, das 17. im Browser
  const s0 = (await (await rest(`settings?user_id=eq.${nutzer.id}&select=data`)).json())[0].data;
  s0.app2.gespraechErfolge = { 1: 5 };
  for (const s of hoerStuecke.filter(x => x.bereich === 1).slice(0, 16)) s0.app2.hoeren.stuecke[s.id] = { t: '2026-01-01', r: 1, e: 1, n: 9 };
  await rest(`settings?user_id=eq.${nutzer.id}`, { method: 'PATCH', body: JSON.stringify({ data: s0 }) });
  await zumLevel();
  pruefe((await seite.textContent(level)).includes('Bis Level 2 fehlen noch: 1 Hörgespräch verstehen.') && (await seite.textContent('h1')).includes('Level 1'), 'es fehlt nur noch ein Hörgespräch');
  await seite.click('[data-a=hoeren]');
  let aufstieg = false;
  for (let n = 0; n < 10 && !aufstieg; n++) {
    await seite.waitForSelector('.hoer-personen');
    await seite.keyboard.press('b');
    await seite.waitForSelector('.hoer-antwort');
    const frage = await seite.textContent('.hoer-frage'), texte = await seite.locator('.hoer-antwort > span:last-child').allTextContents();
    const s = hoerStuecke.find(x => x.frage === frage && [...x.antworten].sort().join() === [...texte].sort().join());
    await seite.keyboard.press('abc'[texte.indexOf(s.antworten[0])]);
    await seite.waitForSelector('.hoer-text .zh');
    aufstieg = await seite.locator('.toast:has-text("Level 2 (Convenience Store) ist frei")').count() > 0;
    if (!aufstieg) await seite.keyboard.press('b');
  }
  pruefe(aufstieg, 'das 17. Hörgespräch macht Level 2 frei');
  await seite.click('.kopf [data-a=zurueck]');
  await seite.waitForSelector('h1:has-text("Gespräche · Level 2")');
  pruefe(await seite.textContent('[data-a=lekt] b') === '22' && /0 \/ 32/.test(await seite.textContent('[data-a=hoeren]')), 'Level 2: 22 neue Karten, 32 neue Hörgespräche');
  pruefe((await seite.textContent(level)).includes('Convenience Store') && !(await seite.isVisible('[data-w-a=chat]')) && !(await seite.isEnabled('[data-a=hoeren]')), 'Level-Widget springt zu Level 2, dort sind Hören und Sprechen wieder zu');
  await seite.click('[data-w-a="level-"]');
  pruefe(await seite.isVisible('[data-w-a=chat]') && await seite.isVisible('[data-w-a=hoeren]'), 'Level 1 bleibt zum Üben offen');
  await seite.click('[data-w-a="level+"]');
  await bild('18-level2');
  await seite.waitForTimeout(1500);
  pruefe((await (await rest(`settings?user_id=eq.${nutzer.id}&select=data`)).json())[0].data.app2.gespraechLevel === 2, 'Level 2 gespeichert');

  console.log('Einstellungen, Bestenliste');
  await seite.click('[data-a=zurueck]');                 // → Start
  await seite.click('text=Einstellungen');
  await seite.waitForSelector('h1:has-text("Einstellungen")');
  await bild('9-einstellungen');
  await seite.click('[data-a=zurueck]');
  await seite.click('text=Bestenliste');
  await seite.waitForSelector('h1:has-text("Bestenliste")');
  const liste = await seite.textContent('#app');
  pruefe(!liste.includes('test-harness'), 'Testnutzer steht nicht in der Bestenliste');
  await bild('10-bestenliste');

  console.log('Datenbank nicht erreichbar');
  const nKonsole = konsole.length;                       // die folgenden Netzfehler sind gewollt
  const zu = r => r.abort();
  await seite.context().route('**/rest/v1/**', zu);
  await seite.reload();
  await zuBereich('gespraeche');
  pruefe(await seite.isVisible('[data-a=hoeren]') && await seite.isVisible('[data-a=chat]'), 'Gespräche und Hören kommen aus der lokalen Kopie');
  // Lokale Kopie von vor dem Umzug in die Datenbank (30.12.2026): ohne Gespräche
  await seite.evaluate(() => {
    const k = 'items:chinese-tw';
    localStorage.setItem(k, JSON.stringify(JSON.parse(localStorage.getItem(k)).filter(z => z.item_type !== 'dialog' && z.item_type !== 'hoeren')));
  });
  await seite.reload();
  await seite.waitForSelector('#bereiche', { timeout: 30000 });
  await seite.click('#bereiche [data-bereich=gespraeche]');
  await seite.waitForSelector('text=Die Dialoge ließen sich nicht laden');
  await seite.context().unroute('**/rest/v1/**', zu);
  await seite.click('[data-a=nochmal]');
  await seite.waitForSelector('.widgets');
  pruefe(await seite.isVisible('[data-a=hoeren]'), 'alte lokale Kopie: Hinweis, „Nochmal versuchen“ holt die Gespräche');
  konsole.length = nKonsole;
} catch (e) {
  fehler.push('Abbruch: ' + e.message.split('\n')[0]);
  console.log('  ✗ Abbruch:', e.message.split('\n')[0]);
  await bild('fehler').catch(() => {});
} finally {
  await browser.close();
  srv.close();
  await raeumeAuf(nutzer.id);
}

const echteKonsole = konsole.filter(k => !k.includes('favicon'));
if (echteKonsole.length) { console.log('Konsole:'); echteKonsole.slice(0, 10).forEach(k => console.log('  ' + k)); }
console.log(fehler.length || echteKonsole.length ? `\n${fehler.length} Fehler, ${echteKonsole.length} Konsolenfehler` : '\nAlles grün.');
process.exit(fehler.length ? 1 : 0);
