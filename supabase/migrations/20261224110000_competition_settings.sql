-- =============================================================================
-- Panier Ballon — Réglages d'une compétition (création dans l'admin, lot A)
-- Fichier : 20261224110000_competition_settings.sql
-- =============================================================================
-- Additive. Toutes les colonnes sont nullables et VIDE = comportement actuel
-- (valeurs de repli dans lib/competitions/settings.ts) : aucune compétition
-- existante n'est modifiée. Le code tolère leur absence, l'ordre migration /
-- déploiement est donc libre.
--
-- Droits : inchangés. `competitions` reste lisible par tous et écrite par les
-- seuls admins (politiques competitions_insert / competitions_update), ces
-- colonnes comprises : rien de secret à y mettre.
--
-- Retour arrière :
--   alter table competitions drop column tagline, drop column starts_on,
--     drop column ends_on, drop column off_days, drop column publish_from,
--     drop column publish_window_days, drop column round_windows,
--     drop column draw_mode;
-- =============================================================================

alter table competitions
  add column if not exists tagline text,
  add column if not exists starts_on date,
  add column if not exists ends_on date,
  add column if not exists off_days date[],
  add column if not exists publish_from date,
  add column if not exists publish_window_days integer,
  add column if not exists round_windows jsonb,
  add column if not exists draw_mode text;

alter table competitions
  drop constraint if exists competitions_tagline_check,
  drop constraint if exists competitions_dates_check,
  drop constraint if exists competitions_off_days_check,
  drop constraint if exists competitions_publish_window_days_check,
  drop constraint if exists competitions_round_windows_check,
  drop constraint if exists competitions_draw_mode_check;

alter table competitions
  add constraint competitions_tagline_check
    check (char_length(tagline) between 1 and 140),
  -- Début et fin vont ensemble : un seul des deux se mêlerait au repli de l'autre.
  add constraint competitions_dates_check
    check ((starts_on is null) = (ends_on is null) and ends_on >= starts_on),
  add constraint competitions_off_days_check
    check (cardinality(off_days) <= 366 and array_position(off_days, null) is null),
  add constraint competitions_publish_window_days_check
    check (publish_window_days between 1 and 366),
  add constraint competitions_round_windows_check
    check (jsonb_typeof(round_windows) = 'object'),
  add constraint competitions_draw_mode_check
    check (draw_mode in ('MANUAL', 'RANDOM'));
