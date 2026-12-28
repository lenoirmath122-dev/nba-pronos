-- =============================================================================
-- Panier Ballon — Création d'une compétition dans l'admin (lot B)
-- Fichier : 20261225090000_competition_drafts.sql
-- =============================================================================
-- Additive. 1. Pronos perso activables (`competitions.personal_bets`, actif par
-- défaut : rien ne change pour l'existant). 2. Mode de choix « équipes de la
-- semaine ». 3. Table `competition_drafts`, visible des seuls admins.
-- 4. Trois fonctions transactionnelles : lancement d'un brouillon, ajout de
-- matchs à un soir, retrait d'un match.
--
-- Note : la politique `bets_insert` n'existe plus (20261119120000, aucune
-- écriture directe d'un joueur dans `bets`). La garde des pronos perso est donc
-- un trigger d'insertion, qui couvre save_bet et toute autre voie.
--
-- Retour arrière :
--   drop function public.launch_competition(uuid),
--     public.add_daily_matches(date, jsonb), public.remove_daily_match(uuid),
--     public.draft_check_match(jsonb, date);
--   drop table public.competition_drafts;
--   drop trigger trg_personal_bets on public.bets;
--   drop function public.enforce_personal_bets();
--   alter table public.competitions drop column personal_bets;
-- =============================================================================

-- ── 1. Pronos perso ──────────────────────────────────────────────────────────
alter table public.competitions
  add column if not exists personal_bets boolean not null default true;

create or replace function public.enforce_personal_bets() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not coalesce((select c.personal_bets from public.competitions c where c.id = new.competition_id), true) then
    raise exception 'Les pronos perso sont désactivés pour cette compétition.';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_personal_bets() from public, anon, authenticated;

drop trigger if exists trg_personal_bets on public.bets;
create trigger trg_personal_bets
  before insert on public.bets
  for each row execute function public.enforce_personal_bets();

-- ── 2. Mode de choix des matchs ──────────────────────────────────────────────
alter table public.competitions drop constraint if exists competitions_draw_mode_check;
alter table public.competitions
  add constraint competitions_draw_mode_check check (draw_mode in ('MANUAL', 'RANDOM', 'TEAMS'));

-- ── 3. Brouillons ────────────────────────────────────────────────────────────
create table if not exists public.competition_drafts (
  id uuid primary key default gen_random_uuid(),
  type public.competition_type not null,
  name text not null default '' check (char_length(name) <= 80),
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 1000000),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  launched_competition_id uuid references public.competitions(id) on delete set null,
  launched_at timestamptz
);

revoke all on public.competition_drafts from public, anon, authenticated;
grant select, insert, update, delete on public.competition_drafts to authenticated;
grant all on public.competition_drafts to service_role;

alter table public.competition_drafts enable row level security;

drop policy if exists competition_drafts_admin on public.competition_drafts;
create policy competition_drafts_admin on public.competition_drafts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ── 4. Fonctions ─────────────────────────────────────────────────────────────

-- Contrôle d'un match venu du calendrier ({ref, date, home, away}) : équipes
-- connues et distinctes, pas commencé, joué le jour NY attendu, pas déjà
-- rattaché à un autre match.
create or replace function public.draft_check_match(p_match jsonb, p_day date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ref text := p_match ->> 'ref';
  v_date timestamptz := (p_match ->> 'date')::timestamptz;
  v_home uuid := (p_match ->> 'home')::uuid;
  v_away uuid := (p_match ->> 'away')::uuid;
begin
  if v_ref is null or v_ref !~ '^[0-9]{1,18}$' then
    raise exception 'Match du % : identifiant de calendrier manquant.', p_day;
  end if;
  if v_home is null or v_away is null or v_home = v_away
     or (select count(*) from public.teams t where t.id in (v_home, v_away)) <> 2 then
    raise exception 'Match du % : équipes invalides.', p_day;
  end if;
  if v_date is null or v_date <= now() then
    raise exception 'Match du % : déjà commencé ou sans horaire.', p_day;
  end if;
  if (v_date at time zone 'America/New_York')::date <> p_day then
    raise exception 'Match du % : l''horaire ne tombe pas ce jour-là (heure de New York).', p_day;
  end if;
  if exists (select 1 from public.entity_mappings e
             where e.entity_type = 'MATCH' and e.source_type = 'HIGHLIGHTLY' and e.source_ref = v_ref) then
    raise exception 'Match du % : déjà utilisé par une compétition.', p_day;
  end if;
end;
$$;
revoke all on function public.draft_check_match(jsonb, date) from public, anon, authenticated;

create or replace function public.launch_competition(p_draft_id uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  d public.competition_drafts%rowtype;
  p jsonb;
  v_identity jsonb;
  v_calendar jsonb;
  v_name text;
  v_tagline text;
  v_theme text;
  v_starts date;
  v_ends date;
  v_off date[];
  v_publish_from date;
  v_window integer;
  v_windows jsonb := '{}'::jsonb;
  v_draw text;
  v_picks jsonb;
  v_ties jsonb;
  v_day date;
  v_comp uuid;
  v_series uuid;
  v_match uuid;
  v_final uuid;
  v_up uuid[];
  v_semis uuid[];
  v_teams uuid[] := '{}';
  v_refs text[] := '{}';
  v_item jsonb;
  v_tie jsonb;
  v_a uuid;
  v_b uuid;
  v_count integer;
  v_game integer;
  v_round text;
  v_previous_last date;
  i integer;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Réservé aux admins.';
  end if;

  -- Verrou sur le brouillon : un double clic attend ici, puis reçoit la même
  -- compétition.
  select * into d from public.competition_drafts where id = p_draft_id for update;
  if d.id is null then
    raise exception 'Brouillon introuvable.';
  end if;
  if d.launched_at is not null then
    return d.launched_competition_id;
  end if;

  -- Deux brouillons lancés en même temps : l'un après l'autre.
  perform pg_advisory_xact_lock(hashtext('launch_competition'));
  if exists (select 1 from public.competitions c where c.status = 'ACTIVE') then
    raise exception 'Une compétition est déjà active : clôture-la avant d''en lancer une autre.';
  end if;

  p := d.payload;
  v_identity := coalesce(p -> 'identity', '{}'::jsonb);
  v_calendar := coalesce(p -> 'calendar', '{}'::jsonb);

  v_name := btrim(d.name);
  if char_length(v_name) < 1 then
    raise exception 'Le nom est obligatoire.';
  end if;
  v_tagline := nullif(btrim(coalesce(v_identity ->> 'tagline', '')), '');
  if char_length(v_tagline) > 140 then
    raise exception 'Phrase : 140 caractères au plus.';
  end if;
  v_theme := coalesce(v_identity ->> 'themeKey', 'default');

  v_starts := (v_calendar ->> 'startsOn')::date;
  v_ends := (v_calendar ->> 'endsOn')::date;
  v_publish_from := (v_calendar ->> 'publishFrom')::date;
  v_window := (v_calendar ->> 'publishWindowDays')::integer;
  if v_starts is null or v_ends is null or v_ends < v_starts then
    raise exception 'Dates de début et de fin manquantes ou incohérentes.';
  end if;
  if v_publish_from is null or v_window is null or v_window < 1 or v_window > 366 then
    raise exception 'Réglage d''apparition des matchs manquant ou invalide.';
  end if;
  if jsonb_typeof(v_calendar -> 'offDays') is distinct from 'array' then
    raise exception 'Jours sans match : liste manquante.';
  end if;
  select coalesce(array_agg(x::date order by x), '{}') into v_off
  from jsonb_array_elements_text(v_calendar -> 'offDays') x;
  -- Soirs laissés vides dans une semaine « à la main » : jamais tirés au sort.
  if jsonb_typeof(p -> 'closedDays') = 'array' then
    select coalesce(array_agg(distinct u.day order by u.day), '{}') into v_off
    from (select unnest(v_off) as day
          union all
          select x::date from jsonb_array_elements_text(p -> 'closedDays') x) u;
  end if;

  v_draw := case when d.type = 'DAILY_MATCH' then coalesce(p ->> 'drawMode', 'MANUAL') else 'MANUAL' end;

  -- ── Contrôles propres au type, avant toute écriture ────────────────────────
  if d.type = 'DAILY_MATCH' then
    v_picks := p -> 'picks';
    if jsonb_typeof(v_picks) is distinct from 'array' or jsonb_array_length(v_picks) = 0 then
      raise exception 'Choisis au moins un match.';
    end if;
    if jsonb_array_length(v_picks) > 2000 then
      raise exception 'Trop de matchs.';
    end if;
    for v_item in select x from jsonb_array_elements(v_picks) x loop
      v_day := (v_item ->> 'day')::date;
      if v_day is null or v_day < v_starts or v_day > v_ends or v_day = any (v_off) then
        raise exception 'Un match est hors des dates ou un jour sans match (%).', v_day;
      end if;
      perform public.draft_check_match(v_item, v_day);
      if v_item ->> 'ref' = any (v_refs) then
        raise exception 'Le même match est choisi deux fois (%).', v_day;
      end if;
      v_refs := v_refs || (v_item ->> 'ref');
    end loop;
    if exists (
      select 1 from jsonb_array_elements(v_picks) x
      group by x ->> 'day' having count(*) > 20
    ) then
      raise exception '20 matchs par soir au plus.';
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_picks) x,
        lateral (values (x ->> 'home'), (x ->> 'away')) t(team)
      group by x ->> 'day', t.team having count(*) > 1
    ) then
      raise exception 'Une équipe joue deux fois le même soir.';
    end if;

  elsif d.type = 'NBA_CUP' then
    v_ties := p -> 'cup';
    if jsonb_typeof(v_ties) is distinct from 'array' or jsonb_array_length(v_ties) <> 4 then
      raise exception 'Les 4 affiches des quarts sont obligatoires.';
    end if;
    foreach v_round in array array['CUP_QUARTERS', 'CUP_SEMIS', 'CUP_FINAL'] loop
      if jsonb_typeof(v_calendar -> 'roundWindows' -> v_round) is distinct from 'array'
         or jsonb_array_length(v_calendar -> 'roundWindows' -> v_round) not between 1 and 7 then
        raise exception 'Jours de chaque tour obligatoires.';
      end if;
      select min(x::date) into v_day from jsonb_array_elements_text(v_calendar -> 'roundWindows' -> v_round) x;
      if v_previous_last is not null and v_day <= v_previous_last then
        raise exception 'Les tours doivent se suivre : quarts, demies, puis finale.';
      end if;
      if v_round = 'CUP_QUARTERS' and v_day < (now() at time zone 'America/New_York')::date
         and exists (select 1 from jsonb_array_elements(v_ties) t where t ->> 'ref' is null) then
        raise exception 'Les jours des quarts sont passés.';
      end if;
      select max(x::date) into v_previous_last from jsonb_array_elements_text(v_calendar -> 'roundWindows' -> v_round) x;
      v_windows := v_windows || jsonb_build_object(v_round, v_calendar -> 'roundWindows' -> v_round);
    end loop;
    for v_tie in select x from jsonb_array_elements(v_ties) x loop
      v_a := (v_tie ->> 'a')::uuid;
      v_b := (v_tie ->> 'b')::uuid;
      if v_a is null or v_b is null then
        raise exception 'Les 4 affiches des quarts sont obligatoires.';
      end if;
      v_teams := v_teams || v_a || v_b;
      if v_tie ->> 'ref' is not null then
        v_day := ((v_tie ->> 'date')::timestamptz at time zone 'America/New_York')::date;
        if not (v_windows -> 'CUP_QUARTERS') ? v_day::text then
          raise exception 'Un quart est hors des jours des quarts.';
        end if;
        -- Les équipes du match du calendrier doivent être celles de l'affiche.
        perform public.draft_check_match(
          jsonb_build_object('ref', v_tie ->> 'ref', 'date', v_tie ->> 'date', 'home', v_a, 'away', v_b), v_day);
        if v_tie ->> 'ref' = any (v_refs) then
          raise exception 'Le même match est rattaché à deux quarts.';
        end if;
        v_refs := v_refs || (v_tie ->> 'ref');
      end if;
    end loop;
    if (select count(distinct t.id) from public.teams t where t.id = any (v_teams)) <> 8 then
      raise exception 'Il faut 8 équipes différentes.';
    end if;

  elsif d.type = 'PLAYOFFS' then
    v_ties := p -> 'playoffs';
    if jsonb_typeof(v_ties) is distinct from 'array' or jsonb_array_length(v_ties) <> 8 then
      raise exception 'Les 8 affiches du 1er tour sont obligatoires.';
    end if;
    if v_starts < (now() at time zone 'America/New_York')::date then
      raise exception 'La date de début des Playoffs est passée.';
    end if;
    for i in 0..7 loop
      v_a := (v_ties -> i ->> 'a')::uuid;
      v_b := (v_ties -> i ->> 'b')::uuid;
      if v_a is null or v_b is null then
        raise exception 'Les 8 affiches du 1er tour sont obligatoires.';
      end if;
      if (select count(*) from public.teams t where t.id in (v_a, v_b)
          and t.conference::text = case when i < 4 then 'EAST' else 'WEST' end) <> 2 then
        raise exception 'Affiche % : les deux équipes doivent être de la conférence %.',
          i + 1, case when i < 4 then 'Est' else 'Ouest' end;
      end if;
      v_teams := v_teams || v_a || v_b;
    end loop;
    if (select count(distinct t.id) from public.teams t where t.id = any (v_teams)) <> 16 then
      raise exception 'Il faut 16 équipes différentes.';
    end if;
  else
    raise exception 'Type de compétition inconnu.';
  end if;

  -- ── Écritures ──────────────────────────────────────────────────────────────
  -- Toutes les dates et règles de publication sont écrites : les valeurs de
  -- repli du code (Christmas Cup) ne servent jamais à une nouvelle compétition.
  insert into public.competitions (
    name, type, status, bracket_deadline, tagline, theme_key, weekly_ranking, personal_bets,
    starts_on, ends_on, off_days, publish_from, publish_window_days, round_windows, draw_mode
  ) values (
    v_name, d.type, 'ACTIVE', null, v_tagline, v_theme,
    coalesce((v_identity ->> 'weeklyRanking')::boolean, false),
    coalesce((v_identity ->> 'personalBets')::boolean, true),
    v_starts, v_ends, v_off, v_publish_from, v_window, v_windows, v_draw
  ) returning id into v_comp;

  insert into public.competition_secrets (competition_id, join_code)
  values (v_comp, upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)));

  if d.type = 'DAILY_MATCH' then
    for v_day, v_count in
      select (x ->> 'day')::date, count(*) from jsonb_array_elements(v_picks) x group by 1 order by 1
    loop
      insert into public.series (competition_id, round, conference, slot_index, team1_id, team2_id)
      select v_comp, 'DAILY', null, to_char(v_day, 'YYYYMMDD')::integer,
             case when v_count = 1 then (x ->> 'home')::uuid end,
             case when v_count = 1 then (x ->> 'away')::uuid end
      from jsonb_array_elements(v_picks) x where (x ->> 'day')::date = v_day limit 1
      returning id into v_series;

      v_game := 0;
      for v_item in
        select x from jsonb_array_elements(v_picks) x where (x ->> 'day')::date = v_day
        order by (x ->> 'date')::timestamptz, x ->> 'ref'
      loop
        -- Premier numéro libre : un match retiré laisse un trou.
    select min(n) into v_game from generate_series(1, 20) n
    where not exists (select 1 from public.matches m where m.series_id = v_series and m.game_number = n);
    if v_game is null then
      raise exception '20 matchs par soir au plus.';
    end if;
        insert into public.matches (competition_id, series_id, game_number, scheduled_at, status, home_team_id, away_team_id)
        values (v_comp, v_series, v_game, (v_item ->> 'date')::timestamptz, 'SCHEDULED',
                (v_item ->> 'home')::uuid, (v_item ->> 'away')::uuid)
        returning id into v_match;
        insert into public.entity_mappings (entity_type, internal_id, source_type, source_ref, status, confirmed_by_admin_id, confirmed_at)
        values ('MATCH', v_match, 'HIGHLIGHTLY', v_item ->> 'ref', 'CONFIRMED', v_uid, now());
      end loop;
    end loop;

  elsif d.type = 'NBA_CUP' then
    insert into public.series (competition_id, round, conference, slot_index)
    values (v_comp, 'CUP_FINAL', null, 0) returning id into v_final;
    for i in 0..1 loop
      insert into public.series (competition_id, round, conference, slot_index, next_series_id, next_series_slot)
      values (v_comp, 'CUP_SEMIS', null, i, v_final, i + 1) returning id into v_series;
      v_semis[i] := v_series;
    end loop;
    for i in 0..3 loop
      v_tie := v_ties -> i;
      insert into public.series (competition_id, round, conference, slot_index, team1_id, team2_id, next_series_id, next_series_slot)
      values (v_comp, 'CUP_QUARTERS', null, i, (v_tie ->> 'a')::uuid, (v_tie ->> 'b')::uuid, v_semis[i / 2], (i % 2) + 1)
      returning id into v_series;
      if v_tie ->> 'ref' is not null then
        insert into public.matches (competition_id, series_id, game_number, scheduled_at, status, home_team_id, away_team_id)
        values (v_comp, v_series, 1, (v_tie ->> 'date')::timestamptz, 'SCHEDULED', (v_tie ->> 'a')::uuid, (v_tie ->> 'b')::uuid)
        returning id into v_match;
        insert into public.entity_mappings (entity_type, internal_id, source_type, source_ref, status, confirmed_by_admin_id, confirmed_at)
        values ('MATCH', v_match, 'HIGHLIGHTLY', v_tie ->> 'ref', 'CONFIRMED', v_uid, now());
      end if;
    end loop;
    update public.competitions set bracket_deadline =
      (select min(m.scheduled_at) from public.matches m where m.competition_id = v_comp)
    where id = v_comp;

  else
    insert into public.series (competition_id, round, conference, slot_index)
    values (v_comp, 'NBA_FINALS', null, 0) returning id into v_final;
    -- Finales de conférence, demi-finales, puis 1er tour (l'aval d'abord).
    for i in 0..1 loop
      insert into public.series (competition_id, round, conference, slot_index, next_series_id, next_series_slot)
      values (v_comp, 'CONF_FINALS', (case when i = 0 then 'EAST' else 'WEST' end)::public.conference, i, v_final, i + 1)
      returning id into v_series;
      v_up[i] := v_series;
    end loop;
    for i in 0..3 loop
      insert into public.series (competition_id, round, conference, slot_index, next_series_id, next_series_slot)
      values (v_comp, 'CONF_SEMIS', (case when i < 2 then 'EAST' else 'WEST' end)::public.conference, i, v_up[i / 2], (i % 2) + 1)
      returning id into v_series;
      v_semis[i] := v_series;
    end loop;
    for i in 0..7 loop
      insert into public.series (competition_id, round, conference, slot_index, team1_id, team2_id, next_series_id, next_series_slot)
      values (v_comp, 'ROUND_1', (case when i < 4 then 'EAST' else 'WEST' end)::public.conference, i,
              (v_ties -> i ->> 'a')::uuid, (v_ties -> i ->> 'b')::uuid, v_semis[i / 2], (i % 2) + 1);
    end loop;
  end if;

  -- Semaines à thème : seules les semaines complètes (les autres sont signalées
  -- comme avertissement avant le lancement).
  if jsonb_typeof(p -> 'weeks') = 'array' then
    insert into public.weekly_themes (competition_id, week_end_date, name, question, team_abbreviations, status, published_at)
    select v_comp, (w ->> 'weekEndDate')::date, btrim(w ->> 'name'), btrim(w ->> 'question'),
           array(select jsonb_array_elements_text(w -> 'teams')),
           case when coalesce((w ->> 'publish')::boolean, false) then 'PUBLISHED' else 'DRAFT' end,
           case when coalesce((w ->> 'publish')::boolean, false) then now() end
    from jsonb_array_elements(p -> 'weeks') w
    where btrim(coalesce(w ->> 'name', '')) <> ''
      and btrim(coalesce(w ->> 'question', '')) <> ''
      and jsonb_array_length(coalesce(w -> 'teams', '[]'::jsonb)) > 0
      and (w ->> 'weekEndDate')::date > v_starts
      and (w ->> 'weekEndDate')::date <= v_ends + 7;
  end if;

  insert into public.audit_logs (actor_user_id, action, target_type, target_id, after_value)
  values (v_uid, 'CREATE_COMPETITION', 'competition', v_comp,
          jsonb_build_object('name', v_name, 'type', d.type, 'draftId', d.id,
                             'matches', (select count(*) from public.matches m where m.competition_id = v_comp)));

  update public.competition_drafts
  set launched_competition_id = v_comp, launched_at = now(), updated_at = now()
  where id = d.id;

  return v_comp;
end;
$$;
revoke all on function public.launch_competition(uuid) from public, anon;
grant execute on function public.launch_competition(uuid) to authenticated;

-- Ajoute un soir, ou des matchs à un soir existant, au Match du jour actif.
create or replace function public.add_daily_matches(p_day date, p_matches jsonb) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  c public.competitions%rowtype;
  v_slot integer := to_char(p_day, 'YYYYMMDD')::integer;
  v_series uuid;
  v_match uuid;
  v_item jsonb;
  v_game integer;
  v_total integer;
  v_added integer := 0;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Réservé aux admins.';
  end if;
  select * into c from public.competitions where status = 'ACTIVE' for update;
  if c.id is null or c.type <> 'DAILY_MATCH' then
    raise exception 'Aucune compétition « Match du jour » en cours.';
  end if;
  if jsonb_typeof(p_matches) is distinct from 'array' or jsonb_array_length(p_matches) not between 1 and 20 then
    raise exception 'Choisis entre 1 et 20 matchs.';
  end if;

  select s.id into v_series from public.series s
  where s.competition_id = c.id and s.round = 'DAILY' and s.slot_index = v_slot;
  if v_series is not null and exists (
    select 1 from public.matches m where m.series_id = v_series
      and (m.status <> 'SCHEDULED' or m.scheduled_at is null or m.scheduled_at <= now())
  ) then
    raise exception 'Ce soir a déjà commencé : il ne peut plus changer.';
  end if;
  if v_series is null then
    insert into public.series (competition_id, round, conference, slot_index)
    values (c.id, 'DAILY', null, v_slot) returning id into v_series;
  end if;

  for v_item in select x from jsonb_array_elements(p_matches) x order by (x ->> 'date')::timestamptz loop
    perform public.draft_check_match(v_item, p_day);
    if exists (select 1 from public.matches m where m.series_id = v_series
               and (m.home_team_id in ((v_item ->> 'home')::uuid, (v_item ->> 'away')::uuid)
                 or m.away_team_id in ((v_item ->> 'home')::uuid, (v_item ->> 'away')::uuid))) then
      raise exception 'Une de ces équipes joue déjà ce soir-là.';
    end if;
    v_game := v_game + 1;
    insert into public.matches (competition_id, series_id, game_number, scheduled_at, status, home_team_id, away_team_id)
    values (c.id, v_series, v_game, (v_item ->> 'date')::timestamptz, 'SCHEDULED',
            (v_item ->> 'home')::uuid, (v_item ->> 'away')::uuid)
    returning id into v_match;
    insert into public.entity_mappings (entity_type, internal_id, source_type, source_ref, status, confirmed_by_admin_id, confirmed_at)
    values ('MATCH', v_match, 'HIGHLIGHTLY', v_item ->> 'ref', 'CONFIRMED', v_uid, now());
    v_added := v_added + 1;
  end loop;

  -- Plusieurs matchs : plus d'affiche unique sur la série.
  select count(*) into v_total from public.matches m where m.series_id = v_series;
  if v_total > 1 then
    update public.series set team1_id = null, team2_id = null where id = v_series;
  else
    update public.series s set team1_id = m.home_team_id, team2_id = m.away_team_id
    from public.matches m where s.id = v_series and m.series_id = v_series;
  end if;

  -- Soir éloigné : les jours intermédiaires ne doivent pas être tirés au sort.
  update public.competitions set
    off_days = off_days || array(
      select g::date from generate_series((ends_on + 1)::timestamp, (p_day - 1)::timestamp, interval '1 day') g
      union all
      select g::date from generate_series((p_day + 1)::timestamp, (starts_on - 1)::timestamp, interval '1 day') g)
  where id = c.id and off_days is not null;

  update public.competitions set
    off_days = case when off_days is null then null else array_remove(off_days, p_day) end,
    starts_on = case when starts_on is null then null else least(starts_on, p_day) end,
    ends_on = case when ends_on is null then null else greatest(ends_on, p_day) end
  where id = c.id;

  insert into public.audit_logs (actor_user_id, action, target_type, target_id, after_value)
  values (v_uid, 'ADD_DAILY_MATCHES', 'series', v_series, jsonb_build_object('day', p_day, 'matches', p_matches));

  return v_added;
end;
$$;
revoke all on function public.add_daily_matches(date, jsonb) from public, anon;
grant execute on function public.add_daily_matches(date, jsonb) to authenticated;

-- Retire un match futur sans aucun prono du Match du jour actif.
create or replace function public.remove_daily_match(p_match uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  c public.competitions%rowtype;
  m public.matches%rowtype;
  v_slot integer;
  v_day date;
  v_left integer;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Réservé aux admins.';
  end if;
  select * into c from public.competitions where status = 'ACTIVE' for update;
  -- Verrou sur le match : un prono en cours d'écriture attend (clé étrangère).
  select * into m from public.matches where id = p_match for update;
  if c.id is null or c.type <> 'DAILY_MATCH' or m.id is null or m.competition_id <> c.id then
    raise exception 'Match introuvable dans la compétition en cours.';
  end if;
  if m.status <> 'SCHEDULED' or m.scheduled_at is null or m.scheduled_at <= now() then
    raise exception 'Ce match a commencé : il est figé.';
  end if;
  if exists (select 1 from public.match_predictions p where p.match_id = m.id)
     or exists (select 1 from public.bets b where b.match_id = m.id) then
    raise exception 'Ce match a déjà un prono : il est figé.';
  end if;

  delete from public.entity_mappings where entity_type = 'MATCH' and internal_id = m.id;
  delete from public.matches where id = m.id;

  select s.slot_index into v_slot from public.series s where s.id = m.series_id;
  select count(*) into v_left from public.matches x where x.series_id = m.series_id;
  if v_left = 1 then
    update public.series s set team1_id = x.home_team_id, team2_id = x.away_team_id
    from public.matches x where s.id = m.series_id and x.series_id = m.series_id;
  elsif v_left = 0 then
    if not exists (select 1 from public.bets b where b.series_id = m.series_id) then
      delete from public.series where id = m.series_id;
    end if;
    -- Soir vidé par l'admin : le tirage automatique ne le remplit pas à nouveau.
    v_day := to_date(v_slot::text, 'YYYYMMDD');
    update public.competitions set off_days = array_append(array_remove(off_days, v_day), v_day)
    where id = c.id and off_days is not null;
  end if;

  insert into public.audit_logs (actor_user_id, action, target_type, target_id, before_value)
  values (v_uid, 'REMOVE_DAILY_MATCH', 'match', m.id, to_jsonb(m));
end;
$$;
revoke all on function public.remove_daily_match(uuid) from public, anon;
grant execute on function public.remove_daily_match(uuid) to authenticated;

notify pgrst, 'reload schema';
