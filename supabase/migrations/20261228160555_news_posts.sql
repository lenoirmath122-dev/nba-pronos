-- ============================================================================
-- NBA PRONOS — INFOS DE L'ACTUALITÉ (rédigées dans /admin/actualites)
-- ============================================================================
-- Fichier : supabase/migrations/20261228160555_news_posts.sql
--
-- Ajout seulement. Aucune policy : lecture et écriture passent par service_role,
-- derrière la garde de session (joueur) ou admin (même modèle que admin_popups).
-- pinned_at non null = épinglée ; removed_at non null = retirée (jamais effacée).
--
-- RETOUR ARRIÈRE : bloc commenté en fin de fichier.
-- ============================================================================

create table public.news_posts (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  title text not null,
  body text not null,
  url text,
  pinned_at timestamptz,
  removed_at timestamptz
);

create index idx_news_posts_visible on public.news_posts (created_at desc) where removed_at is null;

alter table public.news_posts enable row level security;

-- ============================================================================
-- RETOUR ARRIÈRE (à exécuter à la main)
-- ============================================================================
-- drop table if exists public.news_posts;
