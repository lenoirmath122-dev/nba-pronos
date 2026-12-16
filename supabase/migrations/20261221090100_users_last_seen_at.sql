-- ============================================================================
-- REFONTE ADMIN — lot 4 : dernière ouverture de l'appli
-- ============================================================================
-- users.last_seen_at : mis à jour au plus une fois par jour (heure de Paris)
-- quand un joueur connecté ouvre l'appli (lib/admin/lastSeen.ts, écriture
-- service_role). NULL = pas vu depuis la création de la colonne.
-- Sert à l'admin : « activé », « jamais ouvert », « inactif depuis 7 jours ».
--
-- RLS : aucune policy ajoutée. anon n'a que des colonnes accordées une à une
-- (20261118090000), donc pas celle-ci ; un joueur connecté peut la lire comme
-- les autres colonnes de `users`.
-- ============================================================================

alter table public.users
  add column last_seen_at timestamptz null default null;

-- Rollback :
-- alter table public.users drop column last_seen_at;
