-- =============================================================================
-- Panier Ballon — Annonces d'une compétition et garde de publication (lot C)
-- Fichier : 20261226090000_competition_announcements.sql
-- =============================================================================
-- Additive. 1. Un joueur ne peut plus écrire de prono sur un match du « Match
-- du jour » pas encore publié. 2. Annonces d'une compétition (popup, message de
-- lancement, présentation), visibles des seuls admins : le serveur les lit avec
-- la clé de service. 3. Journal d'envoi du message de lancement. 4. Les annonces
-- d'un brouillon sont recopiées au lancement, dans la même transaction.
--
-- Les compétitions déjà en base n'ont AUCUNE ligne d'annonces : rien n'est
-- envoyé et les popups existantes gardent leur comportement.
--
-- Retour arrière :
--   drop trigger trg_copy_draft_announcements on public.competition_drafts;
--   drop trigger trg_published_prediction on public.match_predictions;
--   drop trigger trg_published_bet on public.bets;
--   drop table public.competition_launch_log, public.competition_announcements;
--   drop function public.copy_draft_announcements(), public.lock_sent_launch(),
--     public.announcements_valid(jsonb), public.enforce_match_published(),
--     public.match_is_published(uuid);

-- ── 1. Garde de publication ──────────────────────────────────────────────────
-- Même règle que lib/dates/paris.ts::dailyPublishDay, avec les mêmes valeurs de
-- repli que lib/competitions/settings.ts (2026-12-14, 12 jours).
create or replace function public.match_is_published(p_match_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case
      when s.round::text <> 'DAILY' then true
      else ((case when d.ny <= d.first_day then d.ny
                  else greatest(d.ny - (d.window_days - 1), d.first_day) end)::timestamp
            + interval '10 hours') at time zone 'Europe/Paris' <= now()
    end
    from public.matches m
    join public.series s on s.id = m.series_id
    join public.competitions c on c.id = s.competition_id
    cross join lateral (
      select case when s.round::text = 'DAILY' then to_date(s.slot_index::text, 'YYYYMMDD') end as ny,
             coalesce(c.publish_from, date '2026-12-14') as first_day,
             coalesce(c.publish_window_days, 12) as window_days
    ) d
    where m.id = p_match_id
  ), true);
$$;
revoke all on function public.match_is_published(uuid) from public, anon, authenticated;

-- Le service (auth.uid() vide) et les admins ne sont pas concernés.
create or replace function public.enforce_match_published() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.match_id is not null and auth.uid() is not null and not public.is_admin()
     and not public.match_is_published(new.match_id) then
    raise exception 'Ce match n''est pas encore ouvert aux pronos.';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_match_published() from public, anon, authenticated;

drop trigger if exists trg_published_prediction on public.match_predictions;
create trigger trg_published_prediction
  before insert or update on public.match_predictions
  for each row execute function public.enforce_match_published();

drop trigger if exists trg_published_bet on public.bets;
create trigger trg_published_bet
  before insert or update of match_id, description, status on public.bets
  for each row execute function public.enforce_match_published();

-- ── 2. Annonces ──────────────────────────────────────────────────────────────
-- Forme contrôlée en base : un texte trop long, un lien externe ou une date
-- illisible ne peuvent pas être enregistrés, quelle que soit la voie.
create or replace function public.announcements_valid(p jsonb) returns boolean
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_popup jsonb := p -> 'popup';
  v_launch jsonb := p -> 'launch';
  v_day constant text := '^\d{4}-\d{2}-\d{2}$';
  k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' or pg_column_size(p) > 20000 then
    return false;
  end if;
  if coalesce(jsonb_typeof(p -> 'presentation'), 'null') not in ('string', 'null')
     or char_length(coalesce(p ->> 'presentation', '')) > 2000 then
    return false;
  end if;

  if coalesce(jsonb_typeof(v_popup), 'null') <> 'null' then
    if jsonb_typeof(v_popup) <> 'object' or jsonb_typeof(v_popup -> 'enabled') is distinct from 'boolean' then
      return false;
    end if;
    foreach k in array array['title', 'body', 'button', 'href'] loop
      if jsonb_typeof(v_popup -> k) is distinct from 'string' then return false; end if;
    end loop;
    if char_length(v_popup ->> 'title') > 80 or char_length(v_popup ->> 'body') > 600
       or char_length(v_popup ->> 'button') > 30
       or v_popup ->> 'href' not in ('/play', '/bracket', '/play/bracket', '/regles', '/leaderboard') then
      return false;
    end if;
    foreach k in array array['startsOn', 'endsOn'] loop
      if coalesce(v_popup ->> k, '') <> '' and v_popup ->> k !~ v_day then return false; end if;
    end loop;
    if (v_popup ->> 'enabled')::boolean and (btrim(v_popup ->> 'title') = ''
       or btrim(v_popup ->> 'body') = '' or btrim(v_popup ->> 'button') = '') then
      return false;
    end if;
  end if;

  if coalesce(jsonb_typeof(v_launch), 'null') <> 'null' then
    if jsonb_typeof(v_launch) <> 'object' or jsonb_typeof(v_launch -> 'enabled') is distinct from 'boolean' then
      return false;
    end if;
    foreach k in array array['title', 'body'] loop
      if jsonb_typeof(v_launch -> k) is distinct from 'string' then return false; end if;
    end loop;
    if char_length(v_launch ->> 'title') > 80 or v_launch ->> 'title' ~ '[\r\n]'
       or char_length(v_launch ->> 'body') > 600
       or (coalesce(v_launch ->> 'date', '') <> '' and v_launch ->> 'date' !~ v_day) then
      return false;
    end if;
    if (v_launch ->> 'enabled')::boolean and (coalesce(v_launch ->> 'date', '') = ''
       or btrim(v_launch ->> 'title') = '' or btrim(v_launch ->> 'body') = '') then
      return false;
    end if;
  end if;
  return true;
end;
$$;
revoke all on function public.announcements_valid(jsonb) from public, anon;
grant execute on function public.announcements_valid(jsonb) to authenticated, service_role;

create table if not exists public.competition_announcements (
  competition_id uuid primary key references public.competitions(id) on delete cascade,
  content jsonb not null default '{}'::jsonb check (public.announcements_valid(content)),
  updated_at timestamptz not null default now()
);
revoke all on public.competition_announcements from public, anon, authenticated;
grant select, insert, update on public.competition_announcements to authenticated;
grant all on public.competition_announcements to service_role;
alter table public.competition_announcements enable row level security;
drop policy if exists competition_announcements_admin on public.competition_announcements;
create policy competition_announcements_admin on public.competition_announcements
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ── 3. Journal d'envoi du message de lancement ───────────────────────────────
-- La ligne est réservée AVANT l'envoi : la clé primaire garantit un seul envoi
-- par joueur et par compétition. Service uniquement.
create table if not exists public.competition_launch_log (
  competition_id uuid not null references public.competitions(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  channel text not null check (channel in ('PUSH', 'EMAIL')),
  created_at timestamptz not null default now(),
  primary key (competition_id, user_id)
);
revoke all on public.competition_launch_log from public, anon, authenticated;
grant all on public.competition_launch_log to service_role;
alter table public.competition_launch_log enable row level security;

-- Un message déjà envoyé (au moins à une personne) ne se modifie plus.
create or replace function public.lock_sent_launch() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.competition_id <> old.competition_id then
    raise exception 'La compétition d''une annonce ne change pas.';
  end if;
  if (new.content -> 'launch') is distinct from (old.content -> 'launch')
     and exists (select 1 from public.competition_launch_log l where l.competition_id = old.competition_id) then
    raise exception 'Le message de lancement est déjà parti : il ne se modifie plus.';
  end if;
  return new;
end;
$$;
revoke all on function public.lock_sent_launch() from public, anon, authenticated;
drop trigger if exists trg_lock_sent_launch on public.competition_announcements;
create trigger trg_lock_sent_launch
  before update on public.competition_announcements
  for each row execute function public.lock_sent_launch();

-- ── 4. Recopie au lancement ──────────────────────────────────────────────────
-- Déclenché par la dernière écriture de launch_competition : même transaction,
-- un contenu invalide annule tout le lancement. Une ligne est créée même sans
-- annonce, pour que les anciennes popups ne s'affichent pas sur la nouvelle
-- compétition.
create or replace function public.copy_draft_announcements() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.competition_announcements (competition_id, content)
  values (
    new.launched_competition_id,
    case when jsonb_typeof(new.payload -> 'announcements') = 'object'
         then new.payload -> 'announcements' else '{}'::jsonb end
  )
  on conflict (competition_id) do nothing;
  return new;
end;
$$;
revoke all on function public.copy_draft_announcements() from public, anon, authenticated;
drop trigger if exists trg_copy_draft_announcements on public.competition_drafts;
create trigger trg_copy_draft_announcements
  after update of launched_competition_id on public.competition_drafts
  for each row
  when (old.launched_competition_id is null and new.launched_competition_id is not null)
  execute function public.copy_draft_announcements();
