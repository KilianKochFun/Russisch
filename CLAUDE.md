# Sprachen lernen — Mandarin (Taiwan) und Kurdisch nach WaniKani

Statische Web-App (Vanilla JS, ES-Module, kein Build), läuft von GitHub Pages.
Login und Daten über Supabase. Neubau vom Dezember 2026; die alte App
(Russisch, Französisch, Japanisch, Bücherregal, Merksätze) steht in der
Git-History auf `main` vor dem Neubau.

## Lernsystem — so wie WaniKani, bitte nicht „vereinfachen“

Quelle: knowledge.wanikani.com (SRS Stages, Level Up, Unlocking) und die
API-Referenz docs.api.wanikani.com.

- **Ein Item hat EINEN SRS-Stand.** Bedeutung und Lesung werden getrennt und
  gemischt abgefragt, ausgewertet wird das Item erst, wenn beide einmal richtig
  waren. (Die alte App hatte getrennte Stände je Frage — das war der Fehler.)
- Stufen 1–4 Apprentice, 5–6 Guru, 7 Master, 8 Enlightened, 9 Burned.
  Wartezeit nach Erreichen der Stufe: 4/8/23/47/167/335/719/2879 h,
  Level 1–2: 2/4/8/23 h; Termin auf volle Stunde abgerundet (`js/srs.js`).
- Fehler: neue Stufe = Stufe − ⌈Fehler/2⌉ × (2 ab Guru, sonst 1), mindestens 1.
  Fehler = alle falschen Antworten des Durchgangs, Bedeutung + Lesung zusammen.
- Freischalten: Level ≤ eigenes Level und alle Voraussetzungen haben EINMAL
  Guru erreicht (`passed_at`). Bausteine → Zeichen → Wörter (`js/sprachen.js`).
- Level-Aufstieg bei ⌈90 %⌉ der Zeichen des Levels, die EINMAL Guru waren
  (`passed_at`, Kurdisch: Wörter). Fällt eins später zurück, zählt es
  trotzdem; das Level sinkt nie. Die Kachel ist dann fertig: kein
  Fortschrittsbalken mehr (Kilian, 13.12.2026).
- Lektionen in Paketen (Standard 5) mit Quiz; Quiz-Fehler zählen nicht.
- **Wiederholungen werden pro ITEM gezählt** — Bedeutung und Lesung zusammen
  sind eine (Kilian, 13.12.2026; so zählt auch WaniKani): Sprachwahl,
  Überblick, „übrig“ in der Sitzung, Vorschau, „Erledigt“, Heatmap. Nur
  Trefferquote und Fehlerzahlen zählen einzelne Antworten.
- Sitzung: aktiver Pool von 10 Items, „Abschluss“ nimmt keine neuen mehr.
- Tippfehler-Toleranz bei Bedeutungen ist eine EIGENE Regel (WaniKani hat seine
  nicht veröffentlicht): unter 4 Buchstaben exakt, bis 6 → 1, bis 10 → 2.

## Eingabe

Ein Knopf auf jeder Karte wechselt **Tippen ↔ Pedal**.
- Tippen: Eingabe wird geprüft (`js/pruefen.js`). Lesung als Zhuyin oder
  Pinyin mit Tonzahl (`ni3`). **Pinyin wird nur angenommen, nie angezeigt**:
  im Feld wird jede Silbe zu Zhuyin, sobald ihre Tonzahl kommt
  (`tippeZhuyin` in `js/zhuyin.js`); Lösung, Info und Dialoge zeigen nur Zhuyin.
  Beinahe-Treffer (Ton fehlt, andere Lesung, Bedeutung statt Lesung) wackeln
  und zählen nicht als Fehler.
- Zhuyin selbst ist KEIN Lernstoff (Kilian kann es lesen); die
  `zhuyin`-Zeilen in `vocab_items` werden ignoriert.
- Pedal: aufdecken und selbst bewerten, drei frei belegbare Tasten A, B, C
  (in den Einstellungen „richtig“, „anhören“, „falsch“). **Weiter liegt immer
  auf B** (Kilian, 13.12.2026): B deckt auf, dann A Richtig · B 🔊 · C Falsch.
  Bewerten geht **sofort zur nächsten Karte**, es gibt keinen Weiter-Knopf.
- Solange die neue Karte noch zu ist, steht oben rechts **„↩ Zurück“** (Pedal
  C, im Tipp-Modus nur antippen): holt die letzte Karte zurück — im Pedalmodus
  gleich aufgedeckt — und sie wird neu bewertet. Nach dem Aufdecken bzw.
  Abschicken ist es weg. Ein Schritt; auch ein dadurch schon gespeichertes
  Item wird wieder zurückgedreht (Stand, Protokollzeile, Zähler).
  „Doch richtig“ gibt es nicht mehr.
- Tippen: nach dem Prüfen bleibt das Ergebnis stehen, Weiter auf B (Mitte,
  auch Enter), A 🔊, C Info.
- Knöpfe der Karte stehen immer als Reihe direkt unter der Frage bzw. dem
  Eingabefeld (links → rechts = A, B, C), Lösung und Info darunter — beim
  Antippen bleibt alles an seinem Platz.
- Pedale gelten im ganzen Lernbereich:
  Lektion und Item-Fenster (A nächster Reiter/Item, C zurück, B anhören),
  Karten (auch im Tipp-Modus nach der Antwort), Zusammenfassung (A nächste
  Runde, C Überblick). Überblick und Einstellungen sind Touch. Ein Tastendruck
  löst nur eine Aktion aus (`defaultPrevented`); beim Tippen in Notizen nie.

## Überblick (Widgets)

Nach dem WaniKani-Dashboard. Anpassen direkt im Überblick („⚙ Überblick
anpassen“): Karten am Griff ⠿ ziehen (Maus und Finger, Pointer Events),
ausblenden, unter „Ausgeblendet“ wieder einblenden, „Standard“ setzt zurück.
Gespeichert als `widgets: [{ id, an }]` in `settings.data.app2`, auf allen
Geräten gleich; „Lernen“ steht immer oben. `js/widgets.js` zeichnet,
`js/statistik.js` rechnet (rein, getestet).
- Raster mit 6 Teilspalten, 1–3 Karten je Reihe nach Breite (`spannen`,
  `ordneRaster`): Reihen sind immer voll und gleich hoch, Reste teilen sich
  die Reihe. Die Heatmap zeigt so viele Wochen, wie in die Breite passen.
- Typnamen stehen mit dem Wort der Sprache da (`typName`: 字 Zeichen,
  peyv Wörter).
- Ohne Protokoll: Level-Fortschritt je Typ mit Levelwahl, nächste 24 h,
  Wochenvorschau, Verteilung je Typ, kürzlich gelernt/gebrannt.
- Aus dem Antwort-Protokoll (`antworten`): Trefferquote 7 Tage, erledigt
  (7 Tage/Monat/gesamt = fertige Wiederholungen, also Items), Lerntage-Heatmap,
  kürzliche Fehler (24 h) und Wackelkandidaten (< 75 %, ≥ 4 Antworten) — beide
  mit „Nachüben“ ohne Einfluss aufs SRS.
- Tageslimit für neue Lektionen (`tageslimit`, 0 = aus); gilt nicht für Sätze.
- Item-Details als Fenster; gesperrte Items nennen, was fehlt.
- Der Überblick zeichnet sich neu, sobald etwas fällig wird, und holt beim
  Zurückkehren in die App den Stand neu (nie mitten in einer Runde).

## Mandarin-Inhalte (Bausteine, Zeichen, Wörter)

Gebaut von `scripts/seed_mandarin.mjs` (`--dry-run` nur rechnen, `--level N`
bis Level N; lädt mit `.env` hoch und sichert vorher die alten Zeilen nach
`content-private/sicherung-vocab-chinese-tw-<Datum>.json`). **Nur belegte
Quellen, nichts aus dem Gedächtnis** (Kilians ausdrücklicher Wunsch):
- Bausteine: Taiwan-Norm aus CNS11643 全字庫 (data.gov.tw/dataset/5961,
  Open Government Data License v1, Quellenangabe Pflicht →
  `bilder/bausteine/LIESMICH.md`). Varianten derselben Form = ein Baustein;
  wo ein Normteil nirgends einen Namen hat, das nächstgrößere benannte Stück.
  Jeder Baustein hat eine eigene Karte.
- Namen (englisch wie bei WaniKani): WaniKani-Radical/-Kanji (privat in
  `content-private/`, © Tofugu) → Unicode-Radikal → HanDeDict → CC-CEDICT;
  Varianten per Abstimmung CNS ↔ makemeahanzi oder Bildvergleich (`BILD`),
  Rest Merknamen (`MERK`) — beides mit Kilian abgestimmt.
- Reihenfolge nach Nutzen: Zahlen auf Level 1–3, dann im Wechsel Gesprächs-
  zeichen (mit TOCFL-Wort) und TOCFL Band 1, dann Band 2; Wortpartner
  (什麼, 意思) im selben Level; ≤ 20 Zeichen und ≤ 25 neue Bausteine je Level.
- Wörter: TOCFL-Wortliste, sobald alle Zeichen gelernt sind.
- **Nur sicher Taiwan:** Beispielsätze ausschließlich aus 教育部《國語辭典簡編本》
  (content-private/moe/, CC BY-ND 3.0 TW: unverändert, Quellenangabe mit
  Version, Nutzungsbedingungen liegen in `quellen/`), nur ganze Sätze aus dem
  Eintrag mit unserer Lesung; dazu die eigenen Gesprächssätze. Keine
  HanDeDict-/Tatoeba-Sätze (Festland). Übersetzungen fehlen dort — später
  ggf. von Hand mit Kilian.
- Ton: alles Google zh-TW (`scripts/audio_zh.js`, Bucket `audio`). Einzelzeichen
  und Ein-Zeichen-Wörter über ihr **Bopomofo** (Google spricht damit genau die
  gelernte Lesung, auch bei Mehrdeutigen wie 麼 ㄇㄚˊ — per Tonhöhenmessung
  geprüft), mehrsilbige Wörter und Sätze als Zeichen. `audioText()` in
  js/info.js und `texte()` in audio_zh.js müssen dazu passen. Fehlt eine
  Aufnahme: Gerätestimme, sonst Hinweis. (CNS-Silbenaufnahmen wurden verworfen:
  zu gedehnt, Kilian 10.12.2026.)
- Stand 10.12.2026: Level 1–5 hochgeladen. Ab Level 6 fehlen noch Namen für
  16 Bausteine (das Skript bricht ab und listet sie).

## Gespräche nach Bereichen

Kilians Plan: bis April/Mai 2027 in Taiwan ganz einfach reden können,
erst hören, stressarm (≤ 30 min/Tag), Sätze nach Situationen statt Einzelwörter.
- Inhalt: `data/mandarin/gespraeche.json` (Bereiche mit Dialogzeilen, Pinyin
  mit Tonzahlen; bei 不/一 der gesprochene Ton). Einspielen mit
  `node scripts/seed_gespraeche.mjs` (prüft Zeichen = Silben, keine Dubletten;
  `--dry-run` nur prüfen). Item-Typ `satz`, Schlüssel `satz:<Satz>` — einen
  Satz umzuformulieren heißt, sein Lernstand beginnt neu.
- `js/gespraeche.js`: Bereiche, Dialog (Lesung/Deutsch zuschaltbar, alles
  abspielen), „Sätze lernen“. Sätze stehen NICHT in den normalen Lektionen,
  laufen aber in den Wiederholungen mit. Nur Frage „Bedeutung“, immer selbst
  bewertet; der Satz wird beim Aufdecken der Karte gleich vorgespielt.
- **Gesprächs-Chat** (Kilian, 13.12.2026) für Bereiche mit Szenen in
  `data/mandarin/dialoge.json` (bisher nur Convenience Store; die anderen
  Bereiche haben noch die alte Dialogansicht). Ein Bereich = Szenen mit
  Varianten; „Gespräch starten“ nimmt einen zufälligen Weg durch den
  `ablauf` (feste Reihenfolge, zufällige Varianten, optionale Szenen,
  Rückfragen gemischt, `setzt`/`braucht` halten es stimmig, `merke`/`ref`
  setzen z. B. den passenden Preis ein). Jede Szene auch einzeln übbar.
  Logik rein und getestet in `js/dialoge.js`; `npm test` prüft die Daten
  (Silben = Zeichen, Pinyin, Verweise).
- Ansicht: Kontext (Info-Zeile, nur Deutsch) → links die andere Person:
  „Ton zuerst“ (erst nur hören, B Mandarin, B Deutsch) oder „Text zuerst“
  (Mandarin mit Ton, B Deutsch), umschaltbar, Zhuyin ein/aus →
  rechts du: **oben auf Deutsch, was du sagen willst**, überlegen, B, dann
  erscheint darunter das Mandarin mit Ton. Pedale: A alles zeigen, B weiter,
  C nochmal hören (am Ende: B neues Gespräch, C zurück). Noch kein SRS für
  den Chat — erst das Dialogsystem, dann entscheiden.
- **Muster & Kontext** (Schema-Blatt, `schema` eines Bereichs in dialoge.json):
  Satzmuster mit Lücke (有＿嗎？, 我要＿, 要＿嗎？ …) mit Beispielen aus den
  Szenen (müssen dort vorkommen, `npm test` prüft das), die Ja/Nein-Regel
  (Verb wiederholen, 不用 statt 不要), Wörter und Kontext (E-Rechnung-Lotterie,
  載具, 統編 …). Die Muster sind zusätzlich **Karten**: `satz`-Items mit
  `muster: true`, eingespielt von `scripts/seed_gespraeche.mjs` (Position < 0,
  also vor den Sätzen des Bereichs); auf der Karte vorn Deutsch, gefragt ist
  das Mandarin, Ton = erstes Beispiel (`js/karte.js`, `js/info.js`).
- Aufnahmen: `scripts/audio_zh.js` nimmt die Sätze mit (auch die aus dialoge.json
  samt Wörtern des Schema-Blatts). Das Skript holt die
  MP3s über eine inoffizielle Google-Schnittstelle mit Browser-Kennung. Kilian
  erlaubt ausdrücklich (10.12.2026), dass die KI es nach neuen Inhalten selbst
  startet (`node scripts/audio_zh.js`, nur Fehlende, 1 Anfrage/s).

## Dateien

| Datei | Zweck |
|---|---|
| `js/srs.js` | Stufen, Abstände, Strafe — rein, getestet |
| `js/sprachen.js` | Sprachen, Item-Typen, Fragen, Voraussetzungen |
| `js/freischalten.js` | frei / fällig / Level / Verteilung / Vorschau — rein, getestet |
| `js/sitzung.js` | Ablauf einer Sitzung (Pool, Fehler, Abschluss) — rein, getestet |
| `js/pruefen.js`, `js/zhuyin.js` | Antworten prüfen, Pinyin ↔ Zhuyin — rein, getestet |
| `js/daten.js` | Supabase: Inhalte, Lernstand, Level, Einstellungen, Warteschlange (offline) |
| `js/karte.js` | eine Lernkarte (Tippen/Pedal) |
| `js/lernen.js` | Lektionen und Wiederholungen |
| `js/app.js` | Login, Sprachwahl, Überblick, Einstellungen, Bestenliste |
| `js/gespraeche.js` | Gespräche nach Bereichen, Gesprächs-Chat |
| `js/dialoge.js` | Gespräch aus Szenen bauen, Daten prüfen — rein, getestet |
| `js/widgets.js` | Widgets des Überblicks |
| `js/itemseite.js` | Item-Ansicht wie bei WaniKani (Kopf, Reiter je Typ, Notizen, Fortschritt) — in Lektionen und als Vollbild-Fenster beim Antippen |
| `js/statistik.js` | Vorschau, Verteilung, Quote, Heatmap, Wackelkandidaten — rein, getestet |
| `js/info.js` | Item-Details |
| `js/audio.js` | Aufnahmen aus Bucket `audio` (Pfad wie `scripts/audio_zh.js`) |
| `sw.js` | Offline-Shell; jede Datei aus `js/` muss in `SHELL` stehen |
| `supabase/migrations/` | Schema; neu: `20261210120000_lernstand.sql` |
| `scripts/seed_mandarin.mjs` | Mandarin-Inhalte neu (siehe oben); ersetzt seed_hanzi/seed_words/seed_zhuyin |
| `scripts/seed_*.js` | übrige Inhalte nach Supabase (`vocab_items`), brauchen `.env` |

## Datenbank

- `vocab_items` — Inhalte (nur eingeloggt lesbar). Item-Schlüssel ist stabil
  und unabhängig von der ID: `character:好`, `word:我們`, `component:亻`,
  `alfabe:c`, `kuwort:<id>` (kurdische Wörter über `id`, weil
  ew/jin/mêr/roj doppelt vorkommen).
- `lernstand` — eine Zeile je Nutzer, Sprache, Item (srs, started_at,
  passed_at, burned_at, available_at). `lernlevel` — Level je Sprache.
- `antworten` — eine Zeile je beantworteter Frage einer Wiederholung (id von
  der App, damit Offline-Wiederholungen nicht doppelt zählen; nach „Zurück“
  überschreibt die neue Antwort dieselbe Zeile). Auswertung über
  `antwort_tage(lang, tz)` (Antworten, richtige, `wiederholungen` = fertige
  Items) und `antwort_items(lang)` (security invoker, RLS). Migrationen
  `20261210180000_antworten.sql`, `20261213120000_wiederholungen.sql`.
- `notizen` — eigene Eselsbrücken je Item (Bedeutung, Lesung), RLS, Migration
  `20261210200000_notizen.sql`; laufen über dieselbe Warteschlange.
- `settings.data.app2` — Einstellungen. `profiles` — Anzeigename.
- `rangliste()` — Bestenliste, security definer, nur Summen.
- `ping()` — schreibt einen Zeitstempel; hält das Projekt wach
  (`.github/workflows/supabase-keep-alive.yml`).
- `srs_cards`/`srs_decks` — alte App, nicht mehr benutzt, bleiben als Rückweg.

## Prüfen

```bash
npm test          # node --test tests/*.test.mjs — Lernlogik + sw.js-Liste
set -a && . ./.env && set +a && node tests/browser.mjs   # Rundgang im Browser mit Testnutzer
node scripts/migrate.mjs <datei.sql>                       # Migration (über den Pooler, eine Transaktion)
```

## Sicherheit

- `.env` ist gitignored — **Werte niemals lesen oder ausgeben**.
- Publishable Key in `js/config.js` ist öffentlich OK; **RLS auf jeder Tabelle**.
- Alles, was ein Mensch eingetippt hat (Anzeigename!), geht durch `escapeHtml`.
- `content-private/` (WaniKani-Listen) nie ins Repo.
