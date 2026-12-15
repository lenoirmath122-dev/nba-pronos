-- ============================================================================
-- NBA PRONOS — JOURNAL DES E-MAILS « ACTIVE TES NOTIFS »
-- ============================================================================
-- Fichier : supabase/migrations/20261216110000_notif_help_email_log.sql
-- Motif   : deux envois automatiques pour les joueurs sans push :
--           WELCOME = mail d'aide le lendemain de l'inscription (une seule fois
--           par compte, index unique partiel) ; CHAT = « X t'a écrit en privé »
--           (au plus un par 24 h, contrôlé par l'appelant).
--           Journal à part : `email_log` impose un e-mail par jour et
--           bloquerait ces envois.
-- ============================================================================

create table public.notif_help_email_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null check (kind in ('WELCOME', 'CHAT')),
  provider_id text,        -- identifiant du message chez Resend
  sent_at timestamptz not null default now()
);

create unique index notif_help_email_log_one_welcome
  on public.notif_help_email_log (user_id) where kind = 'WELCOME';

create index notif_help_email_log_user_kind_sent
  on public.notif_help_email_log (user_id, kind, sent_at desc);

alter table public.notif_help_email_log enable row level security;
-- Aucune policy volontairement : seul le service_role lit et écrit.
