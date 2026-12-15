-- ============================================================================
-- NBA PRONOS — CHAT : ACCUSÉS DE LECTURE DES MESSAGES PRIVÉS
-- ============================================================================
-- Fichier   : supabase/migrations/20261217090000_chat_dm_read_receipts.sql
-- Motif     : coche grise (distribué) -> bleue (lu) sous les messages d'un fil
--             privé (chantier CHANTIER_ACCUSES_LECTURE_MP.md).
--
-- chat_read_status n'est lisible que par son propriétaire (RLS) : impossible
-- de savoir si l'autre côté a lu. Cette fonction SECURITY DEFINER renvoie
-- UNIQUEMENT la date de lecture de « l'autre côté » du fil, sans exposer de
-- ligne ni d'identifiant d'admin :
--   - appelant = le joueur (auth.uid() = p_peer) -> max des repères des admins
--     (boîte équipe : on ne dit jamais quel admin a lu) ;
--   - appelant = admin -> repère du joueur ;
--   - tout autre appelant -> null.
-- ============================================================================

create function public.dm_peer_read_at(p_peer uuid) returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is null then null
    when public.is_admin() then (
      select s.last_read_at
      from chat_read_status s
      where s.user_id = p_peer
        and s.channel = 'dm-' || p_peer::text
    )
    when auth.uid() = p_peer then (
      select max(s.last_read_at)
      from chat_read_status s
      join users u on u.id = s.user_id
      where u.role = 'ADMIN'
        and s.channel = 'dm-' || p_peer::text
    )
    else null
  end;
$$;

revoke all on function public.dm_peer_read_at(uuid) from public;
grant execute on function public.dm_peer_read_at(uuid) to authenticated;
