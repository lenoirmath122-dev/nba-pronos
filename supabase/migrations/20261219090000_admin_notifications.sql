-- ============================================================================
-- NBA PRONOS — NOTIFICATIONS ADMIN (push, e-mail de repli)
-- ============================================================================
-- Fichier : supabase/migrations/20261219090000_admin_notifications.sql
-- Chantier : Cadrage/Suivi/chantiers/CHANTIER_NOTIFS_ADMIN.md
--
-- Ajoutes seulement : aucune colonne ni ligne existante n'est modifiée, hormis
-- `last_seen_at` initialisé à `created_at`. Les tables admin_* n'ont aucune
-- policy : tout passe par service_role, derrière la garde admin des actions.
--
-- RETOUR ARRIÈRE : bloc commenté en fin de fichier.
-- ============================================================================

-- 1. Fraîcheur des abonnements push ------------------------------------------
alter table public.push_subscriptions
  add column if not exists last_seen_at timestamptz not null default now(),
  add column if not exists sw_version text;

-- On ne présume pas que les abonnements existants sont encore vivants.
update public.push_subscriptions set last_seen_at = created_at;

-- 2. Envois -------------------------------------------------------------------
create table public.admin_broadcasts (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('annonce', 'relance', 'important')),
  title text not null,
  body text not null,
  email_body text,
  url text not null,
  target jsonb not null,
  channels text not null check (channels in ('auto', 'both', 'email')),
  scheduled_at timestamptz,               -- null = envoi immédiat
  status text not null default 'draft'
    check (status in ('draft', 'scheduled', 'sending', 'sent', 'cancelled', 'failed')),
  started_at timestamptz,                 -- reprise d'un envoi interrompu
  sent_at timestamptz,
  counts jsonb not null default '{}'::jsonb,
  is_test boolean not null default false
);

create index idx_admin_broadcasts_status on public.admin_broadcasts (status, scheduled_at);
create index idx_admin_broadcasts_created on public.admin_broadcasts (created_at desc);

-- 3. Livraisons : une ligne par (envoi, joueur, canal) -> idempotence ----------
create table public.admin_broadcast_deliveries (
  id uuid primary key default gen_random_uuid(),
  broadcast_id uuid not null references public.admin_broadcasts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  channel text not null check (channel in ('push', 'email')),
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'acked', 'failed', 'skipped')),
  sent_at timestamptz not null default now(),
  acked_at timestamptz,
  fallback_done boolean not null default false,
  unique (broadcast_id, user_id, channel)
);

create index idx_admin_deliveries_fallback on public.admin_broadcast_deliveries (sent_at)
  where channel = 'push' and fallback_done = false;

-- 4. Modèles ------------------------------------------------------------------
create table public.admin_broadcast_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null check (kind in ('annonce', 'relance', 'important')),
  title text not null,
  body text not null,
  email_body text,
  url text not null,
  updated_at timestamptz not null default now()
);

alter table public.admin_broadcasts enable row level security;
alter table public.admin_broadcast_deliveries enable row level security;
alter table public.admin_broadcast_templates enable row level security;

-- ============================================================================
-- RETOUR ARRIÈRE (à exécuter à la main, dans l'ordre)
-- ============================================================================
-- drop table if exists public.admin_broadcast_templates;
-- drop table if exists public.admin_broadcast_deliveries;
-- drop table if exists public.admin_broadcasts;
-- alter table public.push_subscriptions
--   drop column if exists sw_version,
--   drop column if exists last_seen_at;
