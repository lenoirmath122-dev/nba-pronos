-- ============================================================================
-- REFONTE ADMIN — lot 6 : fermeture d'une ligue vide ou de test
-- ============================================================================
-- leagues.closed_at : posé par l'admin (lib/actions/admin-leagues.ts, en
-- service_role après la garde admin). Une ligue fermée ne prend plus aucun
-- membre ; rien n'est supprimé. L'action n'est proposée que si la ligue est
-- vide ou ne contient que des comptes de test.
--
-- RLS inchangée (aucune policy update sur leagues). Le trigger couvre les deux
-- chemins d'inscription (création et code d'invitation).
-- ============================================================================

alter table public.leagues
  add column closed_at timestamptz null default null;

create or replace function public.enforce_league_open()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.leagues where id = new.league_id and closed_at is not null) then
    raise exception 'Cette ligue est fermée.';
  end if;
  return new;
end;
$$;

create trigger league_memberships_open_only
  before insert on public.league_memberships
  for each row execute function public.enforce_league_open();

-- Rollback :
-- drop trigger league_memberships_open_only on public.league_memberships;
-- drop function public.enforce_league_open();
-- alter table public.leagues drop column closed_at;
