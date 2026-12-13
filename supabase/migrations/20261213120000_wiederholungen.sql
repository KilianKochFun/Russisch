-- antwort_tage() liefert zusätzlich `wiederholungen`: fertige Wiederholungen
-- je Tag, gezählt pro ITEM — Bedeutung und Lesung zusammen sind eine
-- Wiederholung (Kilian, 13.12.2026; so zählt auch WaniKani).
--
-- In einer Wiederholung wird jede Frage eines Items genau einmal richtig
-- beantwortet (falsch beantwortete kommen wieder, bis sie richtig sind). Also
-- zählt je Item die richtige Bedeutungs-Antwort; Items ohne Bedeutungsfrage
-- (kurdische Buchstaben, alfabe:) zählen über die Lesung.
--
-- Einspielen: node scripts/migrate.mjs supabase/migrations/20261213120000_wiederholungen.sql
-- Ein zweiter Lauf macht nichts kaputt. Alte App-Versionen lesen die neue
-- Spalte einfach nicht.

drop function if exists public.antwort_tage(text, text);

create function public.antwort_tage(p_lang text, p_tz text)
returns table (tag date, antworten bigint, richtig bigint, wiederholungen bigint)
language sql
security invoker
stable
set search_path = public
as $$
  select (a.zeit at time zone p_tz)::date,
         count(*),
         count(*) filter (where a.richtig),
         count(*) filter (where a.richtig and (a.frage = 'bedeutung' or a.item_key like 'alfabe:%'))
    from public.antworten a
   where a.user_id = auth.uid() and a.lang = p_lang
   group by 1
   order by 1
$$;

revoke all on function public.antwort_tage(text, text) from public, anon;
grant execute on function public.antwort_tage(text, text) to authenticated;
