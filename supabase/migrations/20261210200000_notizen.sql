-- Eigene Notizen je Item (wie „Add Note“ bei WaniKani): eine Eselsbrücke für
-- die Bedeutung und eine für die Lesung. Auf allen Geräten gleich.
--
-- Einspielen: node scripts/migrate.mjs supabase/migrations/20261210200000_notizen.sql
-- Ein zweiter Lauf macht nichts kaputt.

create table if not exists public.notizen (
  user_id    uuid        not null references auth.users(id) on delete cascade,
  lang       text        not null,
  item_key   text        not null,
  bedeutung  text        not null default '',
  lesung     text        not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, lang, item_key)
);

alter table public.notizen enable row level security;
drop policy if exists "eigene notizen" on public.notizen;
create policy "eigene notizen" on public.notizen
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
