-- Antwort-Protokoll für die Statistik-Widgets (Heatmap, erledigt, Trefferquote,
-- kürzliche Fehler, Wackelkandidaten).
--
-- Eine Zeile je beantworteter Frage in einer Wiederholung (nicht im
-- Lektions-Quiz, nicht beim Nachüben). Die id erzeugt die App, damit eine
-- Antwort aus der Offline-Warteschlange nie doppelt ankommt und „Doch richtig“
-- dieselbe Zeile auf richtig setzen kann.
--
-- Einspielen: node scripts/migrate.mjs supabase/migrations/20261210180000_antworten.sql
-- Ein zweiter Lauf macht nichts kaputt.

create table if not exists public.antworten (
  id       uuid        primary key,
  user_id  uuid        not null references auth.users(id) on delete cascade,
  lang     text        not null,
  item_key text        not null,
  frage    text        not null check (frage in ('bedeutung', 'lesung')),
  richtig  boolean     not null,
  zeit     timestamptz not null
);

alter table public.antworten enable row level security;
drop policy if exists "eigene antworten" on public.antworten;
create policy "eigene antworten" on public.antworten
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists antworten_zeit on public.antworten (user_id, lang, zeit);
create index if not exists antworten_item on public.antworten (user_id, lang, item_key);

-- Pro Tag (in der Zeitzone des Geräts): Antworten und davon richtige.
-- „Erledigt“ = richtige Antworten, denn jede Frage gilt erst als erledigt,
-- wenn sie richtig war.
create or replace function public.antwort_tage(p_lang text, p_tz text)
returns table (tag date, antworten bigint, richtig bigint)
language sql
security invoker
stable
set search_path = public
as $$
  select (a.zeit at time zone p_tz)::date, count(*), count(*) filter (where a.richtig)
    from public.antworten a
   where a.user_id = auth.uid() and a.lang = p_lang
   group by 1
   order by 1
$$;

-- Pro Item: richtige und falsche Antworten, letzte falsche.
create or replace function public.antwort_items(p_lang text)
returns table (item_key text, richtig bigint, falsch bigint, zuletzt_falsch timestamptz)
language sql
security invoker
stable
set search_path = public
as $$
  select a.item_key,
         count(*) filter (where a.richtig),
         count(*) filter (where not a.richtig),
         max(a.zeit) filter (where not a.richtig)
    from public.antworten a
   where a.user_id = auth.uid() and a.lang = p_lang
   group by 1
$$;

revoke all on function public.antwort_tage(text, text) from public, anon;
revoke all on function public.antwort_items(text) from public, anon;
grant execute on function public.antwort_tage(text, text) to authenticated;
grant execute on function public.antwort_items(text) to authenticated;
