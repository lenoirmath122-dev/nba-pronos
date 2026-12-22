-- ============================================================================
-- NBA PRONOS — CHAT : LE JOUEUR PEUT ÉCRIRE LE PREMIER À L'ÉQUIPE
-- ============================================================================
-- Fichier : supabase/migrations/20261224090000_chat_direct_player_opens.sql
-- Motif   : « Écrire à l'équipe » (tests utilisateurs : 2 sur 8 ont su la
--           joindre). Décision utilisateur du 22/12/2026, qui remplace celle du
--           06/12 (« seul un admin ouvre un fil »).
-- Chantier: Cadrage/Suivi/chantiers/CHANTIER_MAJ_APRES_CHRISTMAS_CUP.md, lot 4
--
-- Seul changement : dans chat_messages_insert, un joueur ACTIVE écrit dans SON
-- fil (peer_id = auth.uid()) sans la condition dm_thread_open. Les admins
-- gardent exactement les mêmes droits qu'avant. Lecture, chat_read_status et
-- suppression inchangés. L'ancien code de l'application fonctionne avec cette
-- policy (il ne propose simplement pas d'ouvrir un fil).
--
-- RETOUR ARRIÈRE : recréer la policy de 20261207090000_chat_direct_messages.sql
-- (les fils déjà ouverts par des joueurs restent lisibles).
-- ============================================================================

drop policy chat_messages_insert on public.chat_messages;
create policy chat_messages_insert on public.chat_messages for insert with check (
  user_id = auth.uid()
  and public.is_active()
  and (
    scope_type = 'GLOBAL'
    or (scope_type = 'LEAGUE' and league_id in (select public.my_league_ids()))
    or (
      scope_type = 'DIRECT'
      and (
        (public.is_admin() and peer_id <> auth.uid())
        or (peer_id = auth.uid() and (not public.is_admin() or public.dm_thread_open(peer_id)))
      )
    )
  )
);

-- ============================================================================
-- Vérif post-push (base de test) : joueur sans fil -> insert DIRECT sur son
-- peer_id (OK) ; même joueur -> insert avec le peer_id d'un autre (rejeté) ;
-- autre joueur -> lecture du fil (0 ligne) ; compte non ACTIVE (rejeté) ;
-- admin -> voit le fil et répond.
-- ============================================================================
