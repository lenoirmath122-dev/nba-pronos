-- ============================================================================
-- REFONTE ADMIN — dernière ouverture de l'appli, lisible par l'admin seul
-- ============================================================================
-- users.last_seen_at (20261221090100) était lisible par tout joueur connecté,
-- comme les autres colonnes de `users`. On la déplace dans une table à part :
-- lecture réservée aux admins (RLS), écriture par le serveur seulement, via
-- touch_user_last_seen (service_role), au plus une fois par jour.
-- RETOUR ARRIÈRE : bloc commenté en fin de fichier.
-- ============================================================================

create table public.user_last_seen (
  user_id uuid primary key references public.users(id) on delete cascade,
  last_seen_at timestamptz not null
);

alter table public.user_last_seen enable row level security;

create policy user_last_seen_select_admin on public.user_last_seen
  for select using (public.is_admin());

insert into public.user_last_seen (user_id, last_seen_at)
select id, last_seen_at from public.users where last_seen_at is not null;

alter table public.users drop column last_seen_at;

-- Une écriture par joueur et par jour : n'écrase que si la date connue est
-- antérieure au début du jour (p_day_start, calculé à l'heure de Paris).
create or replace function public.touch_user_last_seen(p_user_id uuid, p_now timestamptz, p_day_start timestamptz)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.user_last_seen (user_id, last_seen_at)
  values (p_user_id, p_now)
  on conflict (user_id) do update set last_seen_at = excluded.last_seen_at
  where public.user_last_seen.last_seen_at < p_day_start;
$$;

revoke all on function public.touch_user_last_seen(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.touch_user_last_seen(uuid, timestamptz, timestamptz) to service_role;

-- ============================================================================
-- RETOUR ARRIÈRE (à exécuter à la main)
-- ============================================================================
-- alter table public.users add column last_seen_at timestamptz null default null;
-- update public.users u set last_seen_at = s.last_seen_at from public.user_last_seen s where s.user_id = u.id;
-- drop function if exists public.touch_user_last_seen(uuid, timestamptz, timestamptz);
-- drop table if exists public.user_last_seen;
