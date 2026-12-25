-- 1. antwort_tage_typ(): wie antwort_tage(), aber je Item-Typ (component,
--    character, word, muster, gwort …). Vokabeln und Gespräche sind seit dem
--    25.12.2026 getrennte Bereiche mit eigener Statistik; die App zählt die
--    Typen eines Bereichs zusammen. antwort_tage() bleibt für ältere,
--    noch zwischengespeicherte App-Versionen stehen.
-- 2. meldungen.uid: Schlüssel, den die App selbst erzeugt. Damit laufen Fragen
--    und Vorschläge über dieselbe Offline-Warteschlange wie der Lernstand und
--    kommen nie doppelt an.
--
-- Einspielen: node scripts/migrate.mjs supabase/migrations/20261225120000_bereiche_fragen.sql
-- Ein zweiter Lauf macht nichts kaputt.

create or replace function public.antwort_tage_typ(p_lang text, p_tz text)
returns table (tag date, typ text, antworten bigint, richtig bigint, wiederholungen bigint)
language sql
security invoker
stable
set search_path = public
as $$
  select (a.zeit at time zone p_tz)::date,
         split_part(a.item_key, ':', 1),
         count(*),
         count(*) filter (where a.richtig),
         count(*) filter (where a.richtig and (a.frage = 'bedeutung' or a.item_key like 'alfabe:%'))
    from public.antworten a
   where a.user_id = auth.uid() and a.lang = p_lang
   group by 1, 2
   order by 1, 2
$$;

revoke all on function public.antwort_tage_typ(text, text) from public, anon;
grant execute on function public.antwort_tage_typ(text, text) to authenticated;

alter table public.meldungen add column if not exists uid uuid not null default gen_random_uuid();
create unique index if not exists meldungen_uid on public.meldungen (uid);
