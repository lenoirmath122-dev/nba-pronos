-- ============================================================================
-- NBA PRONOS — CHRISTMAS CUP — LOT 2 : COMBO DE NOËL
-- ============================================================================
-- Fichier   : supabase/migrations/20261215100000_christmas_combo.sql
-- Contexte  : bonus de compétition (premier du genre) : le « Combo de Noël »
--             multiplie les points des pronos du 25/12 selon le nombre de
--             bons vainqueurs (3 -> x1,25 ; 4 -> x1,5 ; 5 -> x2). Le bonus
--             est stocké en points entiers dans competition_bonuses, écrit
--             par le serveur (service_role) après le dernier match du 25.
-- Effet     : 1. table competition_bonuses (+ RLS : lecture par le joueur
--                et les admins, aucune écriture client) ;
--             2. user_scores : colonne bonus_points (ajoutée en fin de vue,
--                incluse dans total_points) -> classement, snapshots, profil,
--                récap lisent tous total_points : rien d'autre à changer ;
--             3. delete_account_data purge aussi competition_bonuses.
-- Rollback  : recréer user_scores sans bonus_points (définition de
--             20261019090300), supprimer la table, restaurer
--             delete_account_data de 20261013090000.
-- ============================================================================

-- 1. Table ---------------------------------------------------------------
create table if not exists public.competition_bonuses (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  user_id uuid not null references public.users(id),
  kind text not null check (kind in ('XMAS_COMBO')),
  points int not null check (points >= 0),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (competition_id, user_id, kind)
);

create index if not exists idx_competition_bonuses_user on public.competition_bonuses (user_id);

alter table public.competition_bonuses enable row level security;

-- Lecture : le joueur voit son bonus, les admins tous. Les autres joueurs
-- n'en ont pas besoin : le classement public lit user_scores (vue hors RLS).
-- Aucune policy d'écriture : seul service_role (qui contourne la RLS) écrit.
drop policy if exists competition_bonuses_select on public.competition_bonuses;
create policy competition_bonuses_select on public.competition_bonuses for select
  using (user_id = auth.uid() or public.is_admin());

-- 2. user_scores : + bonus_points (en dernière colonne : requis par CREATE OR REPLACE VIEW)
create or replace view user_scores
with (security_invoker = false) as
with participants as (
  select competition_id, user_id from match_predictions
  union
  select competition_id, user_id from bets
  union
  select bp.competition_id, br.user_id
    from bracket_picks bp join brackets br on br.id = bp.bracket_id
)
select
  s.competition_id,
  s.user_id,
  coalesce(m.matches_points, 0)        as matches_points,
  coalesce(m.margin_bonus_points, 0)   as margin_bonus_points,
  coalesce(b.bracket_points, 0)        as bracket_points,
  coalesce(p.bets_points, 0)           as bets_points,
  coalesce(m.matches_points, 0) + coalesce(b.bracket_points, 0) + coalesce(p.bets_points, 0)
    + coalesce(k.bonus_points, 0)      as total_points,
  coalesce(m.correct_match_winners, 0) as correct_match_winners,
  coalesce(m.exact_margins, 0)         as exact_margins,
  coalesce(c.admin_corrections_count, 0) as admin_corrections_count,
  coalesce(k.bonus_points, 0)          as bonus_points
from participants s
join users u on u.id = s.user_id and u.status <> 'PENDING'
left join (
  select competition_id, user_id,
    sum(points_awarded)      as matches_points,
    sum(margin_bonus_points) as margin_bonus_points,
    count(*) filter (where is_winner_correct) as correct_match_winners,
    count(*) filter (where margin_diff = 0)   as exact_margins
  from match_predictions
  group by competition_id, user_id
) m on m.competition_id = s.competition_id and m.user_id = s.user_id
left join (
  select bp.competition_id, br.user_id, sum(bp.points_awarded) as bracket_points
  from brackets br join bracket_picks bp on bp.bracket_id = br.id
  group by bp.competition_id, br.user_id
) b on b.competition_id = s.competition_id and b.user_id = s.user_id
left join (
  select competition_id, user_id, sum(points_awarded) as bets_points
  from bets
  group by competition_id, user_id
) p on p.competition_id = s.competition_id and p.user_id = s.user_id
left join (
  select competition_id, user_id, count(*) as admin_corrections_count
  from (
    select competition_id, user_id from match_predictions where is_admin_corrected
    union all
    select competition_id, user_id from bets where is_admin_corrected
  ) corrections
  group by competition_id, user_id
) c on c.competition_id = s.competition_id and c.user_id = s.user_id
left join (
  select competition_id, user_id, sum(points) as bonus_points
  from competition_bonuses
  group by competition_id, user_id
) k on k.competition_id = s.competition_id and k.user_id = s.user_id;

-- 3. delete_account_data : version de 20261013090000 + purge des bonus ------
create or replace function delete_account_data(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Références admin : nullifiées (lignes appartenant à D'AUTRES joueurs,
  -- où la cible a seulement agi en tant qu'admin) -- jamais supprimées.
  update bets set validated_by_admin_id = null where validated_by_admin_id = p_user_id;
  update bets set resolved_by_admin_id = null where resolved_by_admin_id = p_user_id;
  update bets set corrected_by_admin_id = null where corrected_by_admin_id = p_user_id;
  update match_predictions set corrected_by_admin_id = null where corrected_by_admin_id = p_user_id;
  update bug_reports set resolved_by_admin_id = null where resolved_by_admin_id = p_user_id;
  update correction_requests set handled_by_admin_id = null where handled_by_admin_id = p_user_id;
  update entity_mappings set confirmed_by_admin_id = null where confirmed_by_admin_id = p_user_id;
  update chat_message_reports set message_author_id = null where message_author_id = p_user_id;
  update chat_message_reports set resolved_by_admin_id = null where resolved_by_admin_id = p_user_id;

  -- Popups hebdo : la cible n'est plus nommée (jeton -> {{u:supprime}}), ses
  -- candidats (texte de ses paris) et sa sortie brute sont purgés. weekly_popup_views
  -- part en cascade avec le compte ; published_by passe à NULL (on delete set null).
  -- replace(NULL) donne NULL sans erreur ; un uuid n'a aucun caractère spécial.
  update weekly_popups set
    candidates = coalesce(
      (select jsonb_agg(c order by o)
         from jsonb_array_elements(candidates) with ordinality e(c, o)
        where c->>'user_id' is distinct from p_user_id::text),
      '[]'::jsonb
    ),
    featured_user_ids = array_remove(featured_user_ids, p_user_id),
    content = replace(content::text, '{{u:' || p_user_id::text || '}}', '{{u:supprime}}')::jsonb,
    generated_content = replace(generated_content::text, '{{u:' || p_user_id::text || '}}', '{{u:supprime}}')::jsonb,
    raw_output = null
  where candidates @> jsonb_build_array(jsonb_build_object('user_id', p_user_id::text))
     or p_user_id = any (featured_user_ids)
     or content::text like '%{{u:' || p_user_id::text || '}}%'
     or generated_content::text like '%{{u:' || p_user_id::text || '}}%';

  -- bracket_picks n'a pas de user_id direct -- purgé via les brackets de la cible.
  delete from bracket_picks where bracket_id in (select id from brackets where user_id = p_user_id);

  -- Casse la FK circulaire bets/match_predictions <-> correction_requests
  -- avant de purger cette dernière.
  update match_predictions set correction_request_id = null where user_id = p_user_id;
  update bets set correction_request_id = null where user_id = p_user_id;

  -- Tables possédées, feuilles vers racines.
  delete from correction_requests where requester_user_id = p_user_id;
  delete from bets where user_id = p_user_id;
  delete from match_predictions where user_id = p_user_id;
  delete from brackets where user_id = p_user_id;
  delete from chat_messages where user_id = p_user_id;
  delete from bug_reports where user_id = p_user_id;
  delete from chat_message_reports where reporter_user_id = p_user_id;
  delete from league_memberships where user_id = p_user_id;

  -- Ligues créées par la cible, purgées SEULEMENT si elle en était l'unique
  -- membre -- une ligue encore multi-membres reste intacte (comportement
  -- pré-existant).
  delete from leagues
    where created_by_user_id = p_user_id
      and not exists (
        select 1 from league_memberships
        where league_memberships.league_id = leagues.id
          and league_memberships.user_id <> p_user_id
      );

  -- Palmarès hebdo : weekly_champions.user_id n'a pas de ON DELETE, purge
  -- explicite (sinon la FK bloquerait auth.admin.deleteUser()). weekly_rankings
  -- (en-tête de semaine, sans user_id) reste.
  delete from weekly_champions where user_id = p_user_id;
  delete from leaderboard_snapshots where user_id = p_user_id;
  delete from competition_bonuses where user_id = p_user_id;
  delete from competition_superlatives where user_id = p_user_id;
  delete from competition_archives where user_id = p_user_id;
  delete from audit_logs where actor_user_id = p_user_id;
end;
$$;

-- CREATE OR REPLACE conserve les droits ; répétés par prudence (sans effet).
revoke all on function delete_account_data(uuid) from public;
revoke all on function delete_account_data(uuid) from anon;
revoke all on function delete_account_data(uuid) from authenticated;
