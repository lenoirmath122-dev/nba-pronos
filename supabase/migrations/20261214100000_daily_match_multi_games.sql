-- ============================================================================
-- NBA PRONOS — CHRISTMAS CUP — PLUSIEURS MATCHS DANS UNE SÉRIE DAILY
-- ============================================================================
-- Fichier   : supabase/migrations/20261214100000_daily_match_multi_games.sql
-- Contexte  : le 25/12 compte 5 matchs. Une série DAILY (slot_index =
--             YYYYMMDD, clé de jour partout) peut désormais porter
--             game_number 1..N (N <= 20, large pour un jour NBA), au lieu de
--             game_number = 1 imposé par 20261007100000_daily_match_guards.sql.
-- Effet     : - la garde du trigger devient : DAILY -> 1..20 ; hors DAILY ->
--               1..7 (l'ancien CHECK de la table, déplacé dans le trigger).
--             - le CHECK de colonne (1..7) est remplacé par 1..20.
--             Unicité (series_id, game_number) inchangée. Aucune donnée touchée.
-- Rollback  : recréer le CHECK 1..7 et l'ancienne fonction (aucun match DAILY
--             avec game_number > 1 ne doit exister).
-- ============================================================================

-- 1. CHECK de colonne : 1..7 -> 1..20 (nom généré par Postgres, retrouvé par sa définition).
do $$
declare v_name text;
begin
  select c.conname into v_name
  from pg_constraint c
  where c.conrelid = 'public.matches'::regclass
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%game_number%';
  if v_name is not null then
    execute format('alter table public.matches drop constraint %I', v_name);
  end if;
end $$;

alter table public.matches
  add constraint matches_game_number_check check (game_number between 1 and 20);

-- 2. Garde du trigger : best-of-7 hors DAILY, jusqu'à 20 matchs par jour DAILY.
create or replace function public.enforce_daily_match_single_game() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select 1 from series s where s.id = new.series_id and s.round = 'DAILY') then
    if new.game_number < 1 or new.game_number > 20 then
      raise exception 'Match du jour : game_number doit être compris entre 1 et 20';
    end if;
  elsif new.game_number > 7 then
    raise exception 'Une serie ne peut pas depasser 7 matchs';
  end if;
  return new;
end;
$$;

-- ============================================================================
-- FIN.
-- ============================================================================
