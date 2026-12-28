-- =============================================================================
-- Panier Ballon — Une semaine peut n'avoir que ses équipes
-- Fichier : 20261228170000_weekly_themes_teams_only.sql
-- =============================================================================
-- 1. Nom et question facultatifs (texte vide accepté), une équipe reste exigée.
-- 2. launch_competition : crée aussi ces semaines (seul le bloc « Semaines à
--    thème » change par rapport à 20261225091000).
-- 3. Compétition en cours : recrée, en brouillon non visible des joueurs, les
--    semaines saisies avant son lancement et ignorées par l'ancienne règle.
--    Une semaine déjà créée n'est pas touchée.

alter table public.weekly_themes drop constraint if exists weekly_themes_name_check;
alter table public.weekly_themes add constraint weekly_themes_name_check check (char_length(name) <= 40);
alter table public.weekly_themes drop constraint if exists weekly_themes_question_check;
alter table public.weekly_themes add constraint weekly_themes_question_check check (char_length(question) <= 90);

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
        v_game := v_game + 1;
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

  -- Semaines à thème : une équipe suffit, le nom et la question sont facultatifs.
  if jsonb_typeof(p -> 'weeks') = 'array' then
    insert into public.weekly_themes (competition_id, week_end_date, name, question, team_abbreviations, status, published_at)
    select v_comp, (w ->> 'weekEndDate')::date, btrim(coalesce(w ->> 'name', '')), btrim(coalesce(w ->> 'question', '')),
           array(select jsonb_array_elements_text(w -> 'teams')),
           case when coalesce((w ->> 'publish')::boolean, false) then 'PUBLISHED' else 'DRAFT' end,
           case when coalesce((w ->> 'publish')::boolean, false) then now() end
    from jsonb_array_elements(p -> 'weeks') w
    where jsonb_array_length(coalesce(w -> 'teams', '[]'::jsonb)) > 0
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

insert into public.weekly_themes (competition_id, week_end_date, name, question, team_abbreviations, status)
select c.id, (w ->> 'weekEndDate')::date, btrim(coalesce(w ->> 'name', '')), btrim(coalesce(w ->> 'question', '')),
       array(select jsonb_array_elements_text(w -> 'teams')), 'DRAFT'
from public.competitions c
join public.competition_drafts d on d.launched_competition_id = c.id
cross join lateral jsonb_array_elements(d.payload -> 'weeks') w
where c.status = 'ACTIVE'
  and jsonb_typeof(d.payload -> 'weeks') = 'array'
  and jsonb_array_length(coalesce(w -> 'teams', '[]'::jsonb)) > 0
  and (w ->> 'weekEndDate')::date > c.starts_on
  and (w ->> 'weekEndDate')::date <= c.ends_on + 7
on conflict (competition_id, week_end_date) do nothing;
