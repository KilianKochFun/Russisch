-- Neubau (Dezember 2026): Lernstand nach WaniKani — EIN Stand pro Item.
--
-- Bisher (srs_cards) hatte jede Frage eine eigene Zeile: 'character:好#bedeutung'
-- und 'character:好#lesung' liefen mit getrennten Stufen. Bei WaniKani hat ein
-- Item genau eine Stufe; Bedeutung und Lesung werden nur getrennt ABGEFRAGT.
--
-- Diese Datei im Supabase-SQL-Editor einmal komplett ausführen. Sie ist so
-- geschrieben, dass ein zweiter Lauf nichts kaputt macht. srs_cards bleibt
-- unangetastet stehen (Rückweg), wird von der neuen App aber nicht mehr benutzt.

-- ── Lernstand je Item ──────────────────────────────────────────────────────
create table if not exists public.lernstand (
  user_id      uuid        not null references auth.users(id) on delete cascade,
  lang         text        not null,             -- 'chinese-tw', 'kurdish'
  item_key     text        not null,             -- 'character:好', 'kuwort:ez·1', …
  srs          int         not null default 0 check (srs between 0 and 9),
  started_at   timestamptz,                      -- Lektion abgeschlossen
  passed_at    timestamptz,                      -- ERSTES Erreichen von Guru (Stufe 5)
  burned_at    timestamptz,
  available_at timestamptz,                      -- nächste Wiederholung
  updated_at   timestamptz not null default now(),
  primary key (user_id, lang, item_key)
);

alter table public.lernstand enable row level security;
drop policy if exists "eigener lernstand" on public.lernstand;
create policy "eigener lernstand" on public.lernstand
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists lernstand_faellig on public.lernstand (user_id, lang, available_at);

-- ── Level je Sprache ───────────────────────────────────────────────────────
create table if not exists public.lernlevel (
  user_id    uuid        not null references auth.users(id) on delete cascade,
  lang       text        not null,
  level      int         not null default 1 check (level >= 1),
  updated_at timestamptz not null default now(),
  primary key (user_id, lang)
);

alter table public.lernlevel enable row level security;
drop policy if exists "eigenes level" on public.lernlevel;
create policy "eigenes level" on public.lernlevel
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ── Alten Lernstand übernehmen ──────────────────────────────────────────────
-- Pro Item die NIEDRIGERE Stufe von Bedeutung und Lesung: Was nur halb sitzt,
-- wird nicht geschönt. Nur Mandarin und Kurdisch; Französisch/Russisch bleiben
-- in srs_cards liegen.
-- Kurdische Wörter hatten den Schlüssel 'kuwort:<wort>', obwohl dasselbe Wort
-- mehrmals vorkommt; jetzt zählt die id ('kuwort:ez·1'). Ein alter Stand geht
-- an das erste Wort dieses Namens.
with alt as (
  select c.user_id, c.lang, c.srs, c.next_review, c.updated_at,
         split_part(c.card_key, '#', 1) as k
    from public.srs_cards c
   where c.lang in ('chinese-tw', 'kurdish')
),
abgebildet as (
  select a.*,
         coalesce(
           case when a.k like 'kuwort:%' then
             (select 'kuwort:' || (v.data->>'id')
                from public.vocab_items v
               where v.language = 'kurdish' and v.item_type = 'kuwort'
                 and v.data->>'wort' = substr(a.k, 8)
               order by v.level, v.position limit 1)
           end,
           a.k) as item_key
    from alt a
)
insert into public.lernstand (user_id, lang, item_key, srs, started_at, passed_at, burned_at, available_at, updated_at)
select
  user_id, lang, item_key,
  min(srs),
  case when min(srs) >= 1 then min(updated_at) end,
  case when min(srs) >= 5 then max(updated_at) end,
  case when min(srs) >= 9 then max(updated_at) end,
  case when min(srs) between 1 and 8 then coalesce(min(next_review), now()) end,
  now()
from abgebildet
group by user_id, lang, item_key
on conflict (user_id, lang, item_key) do nothing;

-- ── Bestenliste ─────────────────────────────────────────────────────────────
-- Wie bisher: security definer, aber nur Summen, nie einzelne Items.
create or replace function public.rangliste()
returns table (
  user_id  uuid,
  name     text,
  lang     text,
  level    int,
  gelernt  bigint,   -- ab Apprentice 1
  guru     bigint,   -- ab Guru 1
  gebrannt bigint
)
language sql
security definer
set search_path = public
stable
as $$
  select
    l.user_id,
    coalesce(p.name, 'ohne Namen'),
    l.lang,
    coalesce(max(v.level), 1),
    count(*) filter (where l.srs >= 1),
    count(*) filter (where l.srs >= 5),
    count(*) filter (where l.srs >= 9)
  from public.lernstand l
  left join public.profiles p on p.user_id = l.user_id
  left join public.lernlevel v on v.user_id = l.user_id and v.lang = l.lang
  where auth.uid() is not null
    and not exists (
      select 1 from auth.users u
      where u.id = l.user_id and u.email like 'test-harness%'
    )
  group by l.user_id, p.name, l.lang
  having count(*) filter (where l.srs >= 1) > 0;
$$;

revoke all on function public.rangliste() from public, anon;
grant execute on function public.rangliste() to authenticated;

-- ── Lebenszeichen gegen das Pausieren ───────────────────────────────────────
-- Supabase Free pausiert ein Projekt nach rund einer Woche ohne Aktivität.
-- Der alte Ping las anonym aus vocab_items und bekam wegen RLS null Zeilen —
-- das hat das Projekt nicht wach gehalten. Jetzt SCHREIBT der Ping: eine
-- Funktion setzt einen Zeitstempel in einer Ein-Zeilen-Tabelle. Mehr kann
-- man über sie nicht tun.
create table if not exists public.lebenszeichen (
  id   int         primary key default 1 check (id = 1),
  zeit timestamptz not null default now()
);
insert into public.lebenszeichen (id) values (1) on conflict do nothing;
alter table public.lebenszeichen enable row level security;   -- keine Policy: direkt liest/schreibt niemand

create or replace function public.ping()
returns timestamptz
language sql
security definer
set search_path = public
volatile
as $$
  update public.lebenszeichen set zeit = now() where id = 1 returning zeit;
$$;

revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
