-- ============================================================================
-- NBA PRONOS — CHAT : MESSAGES PRIVÉS ADMIN ↔ JOUEUR
-- ============================================================================
-- Fichier   : supabase/migrations/20261207090000_chat_direct_messages.sql
-- Motif     : demande de l'utilisateur (06/12/2026) : pouvoir écrire en privé
--             aux nouveaux inscrits pour les accueillir.
--
-- Décisions actées AVEC l'utilisateur (06/12/2026, AskUserQuestion) :
--   - Seul un ADMIN ouvre une conversation privée ; le joueur peut répondre
--     dans ce fil, jamais en ouvrir un lui-même.
--   - Accueil écrit à la main (pas de message automatique à l'inscription).
--   - Alerte du destinataire : pastille de non-lus + notification push.
--
-- Modèle : un fil privé par joueur, identifié par `peer_id` (le joueur non
-- admin). Tous les admins partagent ce fil (boîte « équipe »). Nouveau
-- scope_type 'DIRECT' dans chat_messages : temps réel, réactions, pastilles,
-- suppression admin et signalement sont réutilisés tels quels.
-- Clé de canal (chat_read_status, `?canal=`) : 'dm-' || peer_id.
-- ============================================================================

-- ── 1. Colonne + contraintes ────────────────────────────────────────────────

alter table chat_messages
  add column peer_id uuid references users(id) on delete cascade;

alter table chat_messages drop constraint chat_messages_scope_type_check;
alter table chat_messages
  add constraint chat_messages_scope_type_check check (scope_type in ('GLOBAL', 'LEAGUE', 'DIRECT'));

alter table chat_messages drop constraint chat_messages_scope_consistency;
alter table chat_messages add constraint chat_messages_scope_consistency check (
  (scope_type = 'GLOBAL' and league_id is null and peer_id is null)
  or (scope_type = 'LEAGUE' and league_id is not null and peer_id is null)
  or (scope_type = 'DIRECT' and league_id is null and peer_id is not null)
);

create index idx_chat_messages_direct
  on chat_messages (peer_id, created_at desc) where scope_type = 'DIRECT';

-- ── 2. Fil ouvert par un admin ? ────────────────────────────────────────────
-- SECURITY DEFINER : lit le rôle des auteurs sans dépendre des policies de
-- chat_messages (même raison que my_league_ids()).

create function public.dm_thread_open(p_peer uuid) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from chat_messages m
    join users u on u.id = m.user_id
    where m.scope_type = 'DIRECT'
      and m.peer_id = p_peer
      and u.role = 'ADMIN'
  );
$$;

revoke all on function public.dm_thread_open(uuid) from public;
grant execute on function public.dm_thread_open(uuid) to authenticated;

-- ── 3. RLS ───────────────────────────────────────────────────────────────────

-- Lecture : inchangée pour Général/ligues ; un fil privé n'est visible que
-- de son joueur (peer_id) et des admins (déjà couverts par is_admin()).
drop policy chat_messages_select on chat_messages;
create policy chat_messages_select on chat_messages for select using (
  scope_type = 'GLOBAL'
  or public.is_admin()
  or league_id in (select public.my_league_ids())
  or (scope_type = 'DIRECT' and peer_id = auth.uid())
);

-- Écriture : un admin écrit à n'importe quel joueur (sauf à lui-même) ; un
-- joueur n'écrit que dans SON fil, et seulement si un admin l'a ouvert.
drop policy chat_messages_insert on chat_messages;
create policy chat_messages_insert on chat_messages for insert with check (
  user_id = auth.uid()
  and public.is_active()
  and (
    scope_type = 'GLOBAL'
    or (scope_type = 'LEAGUE' and league_id in (select public.my_league_ids()))
    or (
      scope_type = 'DIRECT'
      and (
        (public.is_admin() and peer_id <> auth.uid())
        or (peer_id = auth.uid() and public.dm_thread_open(peer_id))
      )
    )
  )
);

-- chat_read_status : autorise le repère « lu » de son propre fil privé, et
-- de tous les fils privés pour un admin.
drop policy chat_read_status_all on chat_read_status;
create policy chat_read_status_all on chat_read_status for all
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (
      channel = 'general'
      or channel in (select l::text from public.my_league_ids() as l)
      or channel = 'dm-' || auth.uid()::text
      or (public.is_admin() and channel like 'dm-%')
    )
  );

-- Realtime : chat_messages est déjà dans supabase_realtime ; les événements
-- respectent chat_messages_select, donc un fil privé ne fuit pas vers les
-- autres joueurs.

-- ============================================================================
-- FIN.
-- Vérif post-push : admin -> insert DIRECT vers un joueur (OK) ; joueur sans
-- fil -> insert DIRECT (rejeté) ; joueur avec fil -> réponse (OK) ; autre
-- joueur -> lecture du fil (0 ligne) ; joueur -> insert DIRECT avec le
-- peer_id d'un autre (rejeté).
-- ============================================================================
