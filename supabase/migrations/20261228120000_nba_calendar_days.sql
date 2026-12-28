-- =============================================================================
-- Panier Ballon — Calendrier NBA déjà lu
-- Fichier : 20261228120000_nba_calendar_days.sql
-- =============================================================================
-- Additive. Une ligne par jour NBA (heure de New York) avec tous les matchs reçus
-- de Highlightly : un jour connu n'est plus redemandé à l'API (100 lectures par
-- jour). Un jour sans match a aussi sa ligne (liste vide).
-- Lue et écrite par le serveur seul (clé de service).
--
-- Retour arrière : drop table public.nba_calendar_days;

create table if not exists public.nba_calendar_days (
  day        date primary key,
  matches    jsonb not null check (jsonb_typeof(matches) = 'array'),
  fetched_at timestamptz not null default now()
);

revoke all on public.nba_calendar_days from public, anon, authenticated;
grant all on public.nba_calendar_days to service_role;
alter table public.nba_calendar_days enable row level security;
