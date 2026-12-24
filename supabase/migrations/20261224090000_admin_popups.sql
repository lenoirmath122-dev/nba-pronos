-- ============================================================================
-- NBA PRONOS — ANNONCE LIBRE EN POPUP (rédigée dans /admin/notifications)
-- ============================================================================
-- Fichier : supabase/migrations/20261224090000_admin_popups.sql
-- Chantier : Cadrage/Suivi/chantiers/CHANTIER_POPUP_ANNONCE_ADMIN.md
--
-- Ajout seulement. Aucune policy : lecture et écriture passent par service_role,
-- derrière la garde de session (joueur) ou admin des actions serveur.
-- Seule la DERNIÈRE ligne créée compte (une popup à la fois).
--
-- RETOUR ARRIÈRE : bloc commenté en fin de fichier.
-- ============================================================================

create table public.admin_popups (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  title text not null,
  body text not null,
  url text,
  ends_at timestamptz not null,
  retracted_at timestamptz
);

create index idx_admin_popups_created on public.admin_popups (created_at desc);

alter table public.admin_popups enable row level security;

-- ============================================================================
-- RETOUR ARRIÈRE (à exécuter à la main)
-- ============================================================================
-- drop table if exists public.admin_popups;
