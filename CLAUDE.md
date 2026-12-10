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
- Level-Aufstieg bei ⌈90 %⌉ der Zeichen des Levels auf Guru (Kurdisch: Wörter).
- Lektionen in Paketen (Standard 5) mit Quiz; Quiz-Fehler zählen nicht.
- Sitzung: aktiver Pool von 10 Items, „Abschluss“ nimmt keine neuen mehr.
- Tippfehler-Toleranz bei Bedeutungen ist eine EIGENE Regel (WaniKani hat seine
  nicht veröffentlicht): unter 4 Buchstaben exakt, bis 6 → 1, bis 10 → 2.

## Eingabe

Ein Knopf auf jeder Karte wechselt **Tippen ↔ Pedal**.
- Tippen: Eingabe wird geprüft (`js/pruefen.js`). Lesung als Pinyin mit
  Tonzahl (`ni3`), Tonzeichen (`nǐ`) oder Zhuyin. Beinahe-Treffer (Ton fehlt,
  andere Lesung, Bedeutung statt Lesung) wackeln und zählen nicht als Fehler.
- Pedal: aufdecken und selbst bewerten, drei frei belegbare Tasten
  (richtig, anhören/doch richtig, falsch). Pedale gibt es NUR auf den Karten
  und in der Lektion; alles andere ist Touch.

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
| `js/info.js` | Item-Details |
| `js/audio.js` | Aufnahmen aus Bucket `audio` (Pfad wie `scripts/audio_zh.js`) |
| `sw.js` | Offline-Shell; jede Datei aus `js/` muss in `SHELL` stehen |
| `supabase/migrations/` | Schema; neu: `20261210120000_lernstand.sql` |
| `scripts/seed_*.js` | Inhalte nach Supabase (`vocab_items`), brauchen `.env` |

## Datenbank

- `vocab_items` — Inhalte (nur eingeloggt lesbar). Item-Schlüssel ist stabil
  und unabhängig von der ID: `character:好`, `word:我們`, `component:亻`,
  `zhuyin:ㄅ`, `alfabe:c`, `kuwort:<id>` (kurdische Wörter über `id`, weil
  ew/jin/mêr/roj doppelt vorkommen).
- `lernstand` — eine Zeile je Nutzer, Sprache, Item (srs, started_at,
  passed_at, burned_at, available_at). `lernlevel` — Level je Sprache.
- `settings.data.app2` — Einstellungen. `profiles` — Anzeigename.
- `rangliste()` — Bestenliste, security definer, nur Summen.
- `ping()` — schreibt einen Zeitstempel; hält das Projekt wach
  (`.github/workflows/supabase-keep-alive.yml`).
- `srs_cards`/`srs_decks` — alte App, nicht mehr benutzt, bleiben als Rückweg.

## Prüfen

```bash
npm test          # node --test tests/*.test.mjs — Lernlogik + sw.js-Liste
```

## Sicherheit

- `.env` ist gitignored — **Werte niemals lesen oder ausgeben**.
- Publishable Key in `js/config.js` ist öffentlich OK; **RLS auf jeder Tabelle**.
- Alles, was ein Mensch eingetippt hat (Anzeigename!), geht durch `escapeHtml`.
- `content-private/` (WaniKani-Listen) nie ins Repo.
