-- EVA Terminal RTS Global Leaderboard Schema
-- Applied to Supabase project: Terminal Games (mjyjreyewicvzqwwzsns)

create table if not exists public.eva_leaderboard_scores (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  callsign text not null check (char_length(trim(callsign)) between 2 and 20),
  mode text not null check (mode in ('CAMPAIGN', 'SKIRMISH')),
  map_name text not null check (char_length(trim(map_name)) between 1 and 80),
  difficulty text not null check (difficulty in ('RECRUIT', 'COMMANDER', 'BRUTAL')),
  clear_time_seconds integer not null check (clear_time_seconds > 0),
  hostiles_destroyed integer not null default 0 check (hostiles_destroyed >= 0),
  created_at timestamptz not null default now()
);

create index if not exists eva_leaderboard_scores_mode_diff_time_idx
  on public.eva_leaderboard_scores (mode, difficulty, clear_time_seconds asc);

create index if not exists eva_leaderboard_scores_user_id_idx
  on public.eva_leaderboard_scores (user_id);

alter table public.eva_leaderboard_scores enable row level security;

grant select on table public.eva_leaderboard_scores to anon, authenticated;
grant insert on table public.eva_leaderboard_scores to authenticated;

drop policy if exists "eva_leaderboard_scores_public_select" on public.eva_leaderboard_scores;
create policy "eva_leaderboard_scores_public_select"
  on public.eva_leaderboard_scores
  for select
  to anon, authenticated
  using (true);

drop policy if exists "eva_leaderboard_scores_auth_insert" on public.eva_leaderboard_scores;
create policy "eva_leaderboard_scores_auth_insert"
  on public.eva_leaderboard_scores
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);
