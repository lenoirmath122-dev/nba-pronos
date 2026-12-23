-- NBA PRONOS — Habillage des semaines : une semaine = un nom, une question,
-- 1 à 3 équipes vedettes (Cadrage/Suivi/chantiers/CHANTIER_HABILLAGE_SEMAINES.md).
--
-- Fichier : 20261224100000_weekly_themes.sql
--
-- week_end_date : lundi (Paris) qui CLÔT la semaine — même repère que
-- weekly_rankings.week_end_date. La semaine court du lundi précédent 9h à ce
-- lundi 9h.
--
-- Lecture : publié seulement pour tout le monde (joueurs, invités, visiteurs),
-- brouillons réservés aux admins. Écriture : admins.

create table if not exists weekly_themes (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references competitions(id) on delete cascade,
  week_end_date date not null check (extract(isodow from week_end_date) = 1),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  question text not null check (char_length(btrim(question)) between 1 and 90),
  team_abbreviations text[] not null check (
    array_ndims(team_abbreviations) = 1
    and cardinality(team_abbreviations) between 1 and 3
    and array_position(team_abbreviations, null) is null
    and array_to_string(team_abbreviations, ',') ~ '^[A-Z]{3}(,[A-Z]{3}){0,2}$'
    and array_to_string(team_abbreviations, '') ~ '^([A-Z]{3}){1,3}$'
  ),
  status text not null default 'DRAFT' check (status in ('DRAFT', 'PUBLISHED')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (competition_id, week_end_date),
  check (status <> 'PUBLISHED' or published_at is not null)
);

create or replace function weekly_themes_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_weekly_themes_touch on weekly_themes;
create trigger trg_weekly_themes_touch
  before update on weekly_themes
  for each row execute function weekly_themes_touch_updated_at();

-- Droits de table explicites (les nouvelles tables ne sont pas forcément
-- exposées par défaut) ; la RLS ci-dessous filtre les lignes.
revoke all on weekly_themes from public, anon, authenticated;
grant select on weekly_themes to anon;
grant select, insert, update, delete on weekly_themes to authenticated;
grant all on weekly_themes to service_role;

alter table weekly_themes enable row level security;

drop policy if exists weekly_themes_select on weekly_themes;
create policy weekly_themes_select on weekly_themes
  for select using (status = 'PUBLISHED' or public.is_admin());

drop policy if exists weekly_themes_insert_admin on weekly_themes;
create policy weekly_themes_insert_admin on weekly_themes
  for insert with check (public.is_admin());

drop policy if exists weekly_themes_update_admin on weekly_themes;
create policy weekly_themes_update_admin on weekly_themes
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists weekly_themes_delete_admin on weekly_themes;
create policy weekly_themes_delete_admin on weekly_themes
  for delete using (public.is_admin());
