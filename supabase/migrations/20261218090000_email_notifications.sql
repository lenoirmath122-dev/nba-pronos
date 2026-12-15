-- ============================================================================
-- NBA PRONOS — NOTIFICATIONS PAR E-MAIL ACTIVÉES D'OFFICE (lot 1)
-- ============================================================================
-- Fichier : supabase/migrations/20261218090000_email_notifications.sql
-- Chantier : Cadrage/Suivi/chantiers/CHANTIER_NOTIFS_EMAIL.md
-- Motif   : le push ne touche que les joueurs qui ont installé la PWA. Les
--           e-mails de jeu sont donc activés par défaut et remplacés par le
--           push dès qu'il est actif (règle dans lib/email/channel.ts).
--
-- AVANT `npx supabase db push` : sauvegarder (fichier HORS dépôt)
--   select id, email_results_enabled, email_reminders_enabled, notification_preference
--   from public.users;
--
-- RETOUR ARRIÈRE : bloc commenté en fin de fichier.
-- ============================================================================

-- 1. Préférences ------------------------------------------------------------
alter table public.users
  add column if not exists email_chat_enabled boolean not null default true,
  add column if not exists email_news_enabled boolean not null default false,
  add column if not exists email_news_opt_in_at timestamptz,
  add column if not exists email_news_opt_in_source text;

-- `email_results_enabled = false` = refus explicite (case décochée, ou
-- recap_enabled = false hérité) : on le respecte pour TOUTES les catégories.
-- Les autres comptes passent à true (le défaut des rappels était false).
-- Aucun opt-in « news » n'est créé : email_news_enabled reste false pour tous.
-- Exception : `email_reminders_enabled = true` était un choix volontaire (le
-- défaut était false) ; on le garde même si les résultats sont refusés.
update public.users
set email_reminders_enabled = email_reminders_enabled or email_results_enabled,
    email_chat_enabled = email_results_enabled;

alter table public.users alter column email_reminders_enabled set default true;

-- La valeur EMAIL de notification_preference n'a jamais été utilisée : on la
-- migre en NONE (la valeur reste dans l'enum, on ne la supprime pas).
update public.users set notification_preference = 'NONE' where notification_preference = 'EMAIL';

-- 2. Journal e-mail : une ligne par (joueur, type, clé) -----------------------
-- ref_key : RESULT = date de la nuit ; REMINDER = date Paris du soir ;
-- CHAT_DIGEST = heure Paris « YYYY-MM-DDTHH » ; RELANCE = '' (une seule vie).
alter table public.email_log
  add column if not exists ref_key text not null default '',
  add column if not exists status text not null default 'SENT';

alter table public.email_log drop constraint if exists email_log_kind_check;
alter table public.email_log
  add constraint email_log_kind_check
  check (kind in ('RESULT', 'RELANCE', 'REMINDER', 'CHAT_DIGEST', 'MATCH_AVAILABLE', 'BRACKET'));
alter table public.email_log
  add constraint email_log_status_check
  check (status in ('RESERVED', 'SENT', 'DRY_RUN', 'FAILED'));

-- Les lignes existantes reçoivent leur date comme clé (aucune en prod au
-- 15/12/2026 : la clé Resend est refusée depuis le 26/10).
update public.email_log set ref_key = send_date::text where ref_key = '';

alter table public.email_log drop constraint if exists email_log_user_id_send_date_key;
alter table public.email_log
  add constraint email_log_user_kind_ref_key unique (user_id, kind, ref_key);
-- L'index « une seule relance dans la vie du compte » (email_log_one_relance) est conservé.

-- ============================================================================
-- RETOUR ARRIÈRE (à exécuter à la main, dans l'ordre)
-- ============================================================================
-- alter table public.email_log drop constraint if exists email_log_user_kind_ref_key;
-- delete from public.email_log where kind in ('CHAT_DIGEST', 'MATCH_AVAILABLE', 'BRACKET');
-- -- Si plusieurs lignes d'un même (user_id, send_date) existent (RESULT + REMINDER
-- -- le même jour), en supprimer avant de remettre l'unicité d'origine :
-- delete from public.email_log a using public.email_log b
--   where a.user_id = b.user_id and a.send_date = b.send_date and a.id > b.id;
-- alter table public.email_log add constraint email_log_user_id_send_date_key unique (user_id, send_date);
-- alter table public.email_log drop constraint if exists email_log_status_check;
-- alter table public.email_log drop constraint if exists email_log_kind_check;
-- alter table public.email_log add constraint email_log_kind_check check (kind in ('RESULT', 'RELANCE', 'REMINDER'));
-- alter table public.email_log drop column if exists status, drop column if exists ref_key;
-- alter table public.users alter column email_reminders_enabled set default false;
-- alter table public.users
--   drop column if exists email_news_opt_in_source,
--   drop column if exists email_news_opt_in_at,
--   drop column if exists email_news_enabled,
--   drop column if exists email_chat_enabled;
-- -- Restaurer email_results_enabled / email_reminders_enabled depuis la sauvegarde
-- -- prise avant le déploiement (les valeurs d'origine ne sont pas reconstructibles).
