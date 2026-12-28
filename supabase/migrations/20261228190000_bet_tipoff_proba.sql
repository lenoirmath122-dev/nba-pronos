-- ============================================================================
-- Proba d'un pari perso : provisoire à la soumission, définitive au coup d'envoi.
--
-- `calculated_proba` / `suggested_difficulty` / `validated_difficulty` restent les
-- valeurs EN VIGUEUR (rien ne change pour le code existant). S'y ajoutent :
--   initial_* : ce qui a été calculé à la soumission, et quand ;
--   final_*   : ce qui a été recalculé au coup d'envoi, et quand ;
--   difficulty_fixed_by_admin : un admin a changé la difficulté d'un pari
--     auto-validé (jusqu'ici aucune trace sur la ligne) -> jamais recalculé.
--
-- Ces colonnes ne s'écrivent que par le trigger ci-dessous : une valeur envoyée
-- par une requête ordinaire est remplacée. Seule finalize_bet_proba (rôle de
-- service) pose le résultat du recalcul.
--
-- Migration additive, compatible avec le code déjà en ligne.
-- Retour arrière :
--   drop function public.finalize_bet_proba(uuid, timestamptz, numeric, smallint);
--   drop trigger trg_bet_proba_tracking on public.bets;
--   drop function public.track_bet_proba();
--   (les colonnes peuvent rester)
-- ============================================================================

alter table public.bets
  add column if not exists initial_proba numeric,
  add column if not exists initial_proba_at timestamptz,
  add column if not exists initial_difficulty smallint,
  add column if not exists final_proba numeric,
  add column if not exists final_proba_at timestamptz,
  add column if not exists difficulty_fixed_by_admin boolean not null default false;

-- Paris existants : la proba en vigueur EST la proba de soumission.
update public.bets set
  initial_proba = calculated_proba,
  initial_proba_at = coalesce(case when validated_by_admin_id is null then validated_at end, submitted_at),
  initial_difficulty = suggested_difficulty,
  difficulty_fixed_by_admin = (
    is_calculable is true and validated_by_admin_id is null
    and validated_difficulty is distinct from suggested_difficulty
  )
where calculated_proba is not null and initial_proba is null;

create or replace function public.track_bet_proba()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  v_fixed boolean := coalesce(new.difficulty_fixed_by_admin, false);
begin
  if tg_op = 'INSERT' then
    new.initial_proba := new.calculated_proba;
    new.initial_proba_at := case when new.calculated_proba is null then null else now() end;
    new.initial_difficulty := new.suggested_difficulty;
    new.final_proba := null;
    new.final_proba_at := null;
    new.difficulty_fixed_by_admin := false;
    return new;
  end if;

  -- Recalcul du coup d'envoi : finalize_bet_proba a posé ce drapeau pour sa
  -- seule écriture. La proba initiale ne bouge jamais ici.
  if current_setting('app.bet_finalize', true) = 'on' then
    new.initial_proba := old.initial_proba;
    new.initial_proba_at := old.initial_proba_at;
    new.initial_difficulty := old.initial_difficulty;
    new.difficulty_fixed_by_admin := old.difficulty_fixed_by_admin;
    return new;
  end if;

  new.initial_proba := old.initial_proba;
  new.initial_proba_at := old.initial_proba_at;
  new.initial_difficulty := old.initial_difficulty;
  new.final_proba := old.final_proba;
  new.final_proba_at := old.final_proba_at;
  new.difficulty_fixed_by_admin := old.difficulty_fixed_by_admin;

  if new.calculated_proba is distinct from old.calculated_proba
     or (old.status = 'SUBMITTED' and new.status = 'VALIDATED' and new.is_calculable is true
         and new.validated_by_admin_id is null)
     or (new.status in ('DRAFT', 'SUBMITTED') and new.status <> old.status) then
    -- Nouvelle analyse, ou pari repris par le joueur : on repart de zéro.
    new.initial_proba := new.calculated_proba;
    new.initial_proba_at := case when new.calculated_proba is null then null else now() end;
    new.initial_difficulty := new.suggested_difficulty;
    new.final_proba := null;
    new.final_proba_at := null;
    new.difficulty_fixed_by_admin := false;
  elsif old.status not in ('DRAFT', 'SUBMITTED')
        and (v_fixed or new.validated_difficulty is distinct from old.validated_difficulty) then
    -- v_fixed : l'admin confirme la valeur déjà en place (seuls les admins et le
    -- serveur écrivent directement dans bets).
    new.difficulty_fixed_by_admin := true;
  end if;
  return new;
end;
$$;
revoke all on function public.track_bet_proba() from public, anon, authenticated;

drop trigger if exists trg_bet_proba_tracking on public.bets;
create trigger trg_bet_proba_tracking
  before insert or update on public.bets
  for each row execute function public.track_bet_proba();

-- Pose la proba définitive. Renvoie 'DONE', ou la raison pour laquelle rien n'a
-- été écrit. p_proba null = rien à recalculer pour ce pari, la proba en vigueur
-- devient définitive. Rejouable : un second appel renvoie 'ALREADY'.
create or replace function public.finalize_bet_proba(
  p_bet_id uuid,
  p_validated_at timestamptz,  -- version du pari qui a servi au calcul
  p_proba numeric,
  p_difficulty smallint
) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_bet bets%rowtype;
  v_tipoff timestamptz;
  v_started boolean;
begin
  if p_proba is not null and (p_proba < 0 or p_proba > 1 or p_difficulty is null) then
    raise exception 'Proba ou difficulte invalide';
  end if;

  select * into v_bet from bets where id = p_bet_id for update;
  if v_bet.id is null then return 'NOT_FOUND'; end if;
  if v_bet.status <> 'VALIDATED' or v_bet.is_calculable is not true then return 'NOT_ELIGIBLE'; end if;
  if v_bet.validated_by_admin_id is not null or v_bet.is_admin_corrected or v_bet.difficulty_fixed_by_admin then
    return 'FIXED_BY_ADMIN';
  end if;
  if v_bet.validated_at is distinct from p_validated_at then return 'CHANGED'; end if;

  -- Pari série : c'est le premier match qui compte.
  select m.scheduled_at, m.status in ('IN_PROGRESS', 'FINISHED') into v_tipoff, v_started
  from matches m
  where case when v_bet.scope = 'MATCH' then m.id = v_bet.match_id else m.series_id = v_bet.series_id end
    and m.scheduled_at is not null
  order by m.scheduled_at, m.id
  limit 1;
  if v_tipoff is null or not v_started or v_tipoff > now() then return 'NOT_STARTED'; end if;
  -- Un match reporté après un premier coup d'envoi a droit à un nouveau calcul.
  if v_bet.final_proba_at >= v_tipoff then return 'ALREADY'; end if;

  perform set_config('app.bet_finalize', 'on', true);
  update bets set
    calculated_proba = coalesce(p_proba, calculated_proba),
    suggested_difficulty = case when p_proba is null then suggested_difficulty else p_difficulty end,
    validated_difficulty = case when p_proba is null then validated_difficulty else p_difficulty end,
    final_proba = coalesce(p_proba, calculated_proba),
    final_proba_at = now()
  where id = p_bet_id;
  perform set_config('app.bet_finalize', 'off', true);
  return 'DONE';
end;
$$;
revoke all on function public.finalize_bet_proba(uuid, timestamptz, numeric, smallint) from public, anon, authenticated;
grant execute on function public.finalize_bet_proba(uuid, timestamptz, numeric, smallint) to service_role;
