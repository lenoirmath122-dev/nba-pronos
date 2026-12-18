-- NBA PRONOS — LE JOURNAL DE LA NUIT, LOT 1c : BASE ET LECTURE JOUEUR
--
-- Chantier : Cadrage/Suivi/chantiers/CHANTIER_JOURNAL_NUIT.md (§3, §6quinquies).
-- NE PAS APPLIQUER SANS L'ACCORD DE MATHIEU : `npx supabase db push --remote`,
-- puis vérifier `npx supabase migration list --remote`.
--
-- Effet     : 1. competitions.theme_key (habillage) + night_journal (interrupteur,
--                faux par défaut) + night_journal_settings (jsonb) ;
--             2. night_journal_editions (une ligne par version d'édition) ;
--             3. night_journal_user_editions (« Ma nuit », une ligne par joueur) ;
--             4. night_journal_views (état « vu » par joueur, pas par appareil) ;
--             5. RLS : lecture ADMIN seule sur les trois tables ; le joueur ne
--                lit que par current_night_journal() (security definer) ;
--             6. night_journal_reserve() : réservation atomique d'une édition
--                (idempotence + nouvelle version), service_role seul ;
--             7. current_night_journal() / mark_night_journal_seen() ;
--             8. delete_account_data : version de 20261215100000 + purge du Journal.
-- Réversible : drop function / drop table (les trois tables) puis
--             alter table competitions drop column theme_key, night_journal,
--             night_journal_settings ; remettre delete_account_data de
--             20261215100000. Aucune donnée existante n'est modifiée, hormis
--             theme_key de la Christmas Cup.
-- Contrat   : lib/nightJournal/content.ts (JournalEditionContent, PersonalEdition).
--             Les textes stockés citent les joueurs par {{u:<uuid>}} ; le serveur
--             les résout après la RPC (lib/nightJournal/view.ts). La RPC renvoie
--             la table `names` (uuid -> pseudo) SANS les comptes supprimés ni les
--             joueurs « ne pas me citer » (popup_mentions_opt_out), sauf soi-même.

-- ── 1. competitions : thème, interrupteur, réglages ─────────────────────────
alter table competitions
  add column if not exists theme_key text not null default 'default',
  add column if not exists night_journal boolean not null default false,
  add column if not exists night_journal_settings jsonb not null default '{}'::jsonb;

alter table competitions drop constraint if exists competitions_theme_key_check;
alter table competitions
  add constraint competitions_theme_key_check
  check (theme_key in ('default', 'christmas', 'nba_cup', 'playoffs'));

update competitions set theme_key = 'christmas'
 where type = 'DAILY_MATCH' and name ilike '%christmas%' and theme_key = 'default';

-- ── 2. night_journal_editions ───────────────────────────────────────────────
create table if not exists night_journal_editions (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references competitions(id) on delete cascade,
  recap_date date not null,                       -- matin de parution (Europe/Paris)
  version int not null default 1 check (version >= 1),
  status text not null default 'GENERATING' check (status in (
    'GENERATING', 'DRAFT', 'BLOCKED', 'SCHEDULED', 'PUBLISHED', 'EXPIRED', 'ARCHIVED', 'SUPERSEDED'
  )),
  theme_key text not null default 'default' check (theme_key in ('default', 'christmas', 'nba_cup', 'playoffs')),
  publish_at timestamptz,
  expires_at timestamptz,
  published_at timestamptz,
  published_by uuid references users(id) on delete set null,
  -- Paquet de faits (libellés remplacés par des jetons) : audit et régénération, admin seul.
  facts_snapshot jsonb,
  -- Contenu tel que généré, et contenu courant (retouches de l'admin au Lot 3).
  generated_content jsonb,
  content jsonb,
  warnings jsonb not null default '[]'::jsonb,
  attempts jsonb,                                 -- journal du rédacteur (WriterLog)
  featured_user_ids uuid[] not null default '{}',
  provider text,
  model text,
  prompt_version text,
  generation_id uuid,
  generation_started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (competition_id, recap_date, version)
);

-- Une seule édition « courante » par compétition et par jour.
create unique index if not exists uq_night_journal_current
  on night_journal_editions (competition_id, recap_date)
  where status not in ('SUPERSEDED', 'ARCHIVED');

create index if not exists idx_night_journal_published
  on night_journal_editions (competition_id, recap_date desc)
  where status in ('PUBLISHED', 'EXPIRED');

create or replace function night_journal_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_night_journal_editions_touch on night_journal_editions;
create trigger trg_night_journal_editions_touch
  before update on night_journal_editions
  for each row execute function night_journal_touch_updated_at();

alter table night_journal_editions enable row level security;
drop policy if exists night_journal_editions_select_admin on night_journal_editions;
create policy night_journal_editions_select_admin on night_journal_editions
  for select using (public.is_admin());
-- Aucune policy d'écriture : service_role seul. NE JAMAIS ajouter de policy de
-- lecture joueur ici (le snapshot de faits et les avertissements sont admin).

-- ── 3. night_journal_user_editions (« Ma nuit ») ────────────────────────────
create table if not exists night_journal_user_editions (
  edition_id uuid not null references night_journal_editions(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  scenario_key text not null,
  generation_status text not null default 'TEMPLATE' check (generation_status in ('AI', 'TEMPLATE', 'FAILED', 'PENDING')),
  content jsonb not null,                         -- PersonalEdition (content.ts), jetons non résolus
  model text,
  prompt_version text,
  created_at timestamptz not null default now(),
  primary key (edition_id, user_id)
);

create index if not exists idx_night_journal_user_editions_user on night_journal_user_editions (user_id);

alter table night_journal_user_editions enable row level security;
drop policy if exists nj_user_editions_select_admin on night_journal_user_editions;
create policy nj_user_editions_select_admin on night_journal_user_editions
  for select using (public.is_admin());

-- ── 4. night_journal_views (état « vu » par joueur) ─────────────────────────
create table if not exists night_journal_views (
  edition_id uuid not null references night_journal_editions(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  seen_count int not null default 1,
  source text not null default 'auto' check (source in ('auto', 'push', 'email', 'history')),
  primary key (edition_id, user_id)
);

create index if not exists idx_night_journal_views_user on night_journal_views (user_id);

alter table night_journal_views enable row level security;
drop policy if exists nj_views_select_own on night_journal_views;
create policy nj_views_select_own on night_journal_views
  for select using (user_id = auth.uid() or public.is_admin());
-- Écriture par mark_night_journal_seen() uniquement (pas de policy d'insertion).

-- ── 5. night_journal_reserve : réservation atomique ─────────────────────────
-- Crée la ligne GENERATING d'une édition. Sans p_replace_version : échoue
-- (null) si une édition courante existe déjà (idempotence : deux passages du
-- cron ne génèrent pas deux fois). Avec p_replace_version : passe la version
-- courante correspondante en SUPERSEDED puis crée la suivante, dans la même
-- transaction (le bloc d'exception annule aussi le SUPERSEDED si l'insertion
-- échoue). Rend l'id de la nouvelle ligne, ou null.
create or replace function night_journal_reserve(
  p_competition uuid,
  p_date date,
  p_replace_version int,
  p_generation uuid,
  p_theme text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_version int;
begin
  begin
    if p_replace_version is not null then
      update night_journal_editions
         set status = 'SUPERSEDED'
       where competition_id = p_competition
         and recap_date = p_date
         and version = p_replace_version
         and status in ('GENERATING', 'DRAFT', 'BLOCKED');
      if not found then
        return null;
      end if;
    end if;

    select coalesce(max(version), 0) + 1 into v_version
      from night_journal_editions
     where competition_id = p_competition and recap_date = p_date;

    insert into night_journal_editions
      (competition_id, recap_date, version, status, theme_key, generation_id, generation_started_at)
    values
      (p_competition, p_date, v_version, 'GENERATING', case when p_theme in ('default','christmas','nba_cup','playoffs') then p_theme else 'default' end, p_generation, now())
    returning id into v_id;
    return v_id;
  exception when unique_violation then
    return null;
  end;
end;
$$;

revoke all on function night_journal_reserve(uuid, date, int, uuid, text) from public;
revoke all on function night_journal_reserve(uuid, date, int, uuid, text) from anon;
revoke all on function night_journal_reserve(uuid, date, int, uuid, text) from authenticated;
grant execute on function night_journal_reserve(uuid, date, int, uuid, text) to service_role;

-- ── 6. RPC de lecture joueur ────────────────────────────────────────────────
-- Sans argument : dernière édition PUBLISHED de la compétition ACTIVE, non
-- expirée. Avec p_edition : cette édition si elle est PUBLISHED ou EXPIRED
-- (historique, lien profond). Ne renvoie JAMAIS snapshot, avertissements ni
-- tentatives. `names` : uuid -> pseudo des joueurs cités ou listés, sans les
-- comptes supprimés (absents de users) ni les refus d'être cités, sauf
-- l'appelant ; `discreet` : uuid des refus d'être cités (le serveur écrit
-- « un joueur discret »). Un uuid dans aucune des deux listes = compte supprimé.
create or replace function current_night_journal(p_edition uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  e night_journal_editions%rowtype;
  v_me jsonb;
  v_auto boolean;
  v_ids uuid[];
  v_names jsonb;
  v_discreet jsonb;
begin
  if v_uid is null then
    return null;
  end if;

  if p_edition is null then
    select ed.* into e
      from night_journal_editions ed
      join competitions c on c.id = ed.competition_id
     where c.status = 'ACTIVE'
       and c.night_journal
       and ed.status = 'PUBLISHED'
       and ed.content is not null
       and (ed.expires_at is null or ed.expires_at > now())
     order by ed.recap_date desc, ed.version desc
     limit 1;
  else
    select ed.* into e
      from night_journal_editions ed
     where ed.id = p_edition
       and ed.status in ('PUBLISHED', 'EXPIRED')
       and ed.content is not null;
  end if;
  if not found then
    return null;
  end if;

  select u.content into v_me
    from night_journal_user_editions u
   where u.edition_id = e.id and u.user_id = v_uid;

  v_auto := e.status = 'PUBLISHED'
    and e.published_at is not null
    and e.published_at > now() - interval '48 hours'
    and (e.expires_at is null or e.expires_at > now())
    and not exists (
      select 1 from night_journal_views v where v.edition_id = e.id and v.user_id = v_uid
    );

  select coalesce(array_agg(distinct m[1]::uuid), '{}'::uuid[]) into v_ids
    from regexp_matches(
           e.content::text || coalesce(v_me::text, ''),
           '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})',
           'g'
         ) as m;

  select coalesce(jsonb_object_agg(u.id::text, u.pseudo), '{}'::jsonb) into v_names
    from users u
   where u.id = any (v_ids)
     and (u.id = v_uid or (u.popup_mentions_opt_out = false and u.status = 'ACTIVE'));

  select coalesce(jsonb_agg(u.id::text), '[]'::jsonb) into v_discreet
    from users u
   where u.id = any (v_ids)
     and u.popup_mentions_opt_out = true
     and u.id <> v_uid;

  return jsonb_build_object(
    'editionId', e.id,
    'version', e.version,
    'publishedAt', e.published_at,
    'autoShow', v_auto,
    'content', e.content,
    'me', v_me,
    'names', v_names,
    'discreet', v_discreet
  );
end;
$$;

revoke all on function current_night_journal(uuid) from public;
revoke all on function current_night_journal(uuid) from anon;
grant execute on function current_night_journal(uuid) to authenticated;

-- Marque l'édition « vue » par l'appelant (idempotent : compte les ouvertures).
create or replace function mark_night_journal_seen(p_edition uuid, p_source text default 'auto')
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return false;
  end if;
  if not exists (
    select 1 from night_journal_editions e
     where e.id = p_edition and e.status in ('PUBLISHED', 'EXPIRED')
  ) then
    return false;
  end if;
  insert into night_journal_views (edition_id, user_id, source)
  values (p_edition, v_uid, case when p_source in ('auto', 'push', 'email', 'history') then p_source else 'auto' end)
  on conflict (edition_id, user_id)
  do update set last_seen_at = now(), seen_count = night_journal_views.seen_count + 1;
  return true;
end;
$$;

revoke all on function mark_night_journal_seen(uuid, text) from public;
revoke all on function mark_night_journal_seen(uuid, text) from anon;
grant execute on function mark_night_journal_seen(uuid, text) to authenticated;

-- ── 7. delete_account_data : version de 20261215100000 + purge du Journal ───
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

  -- Journal de la nuit : « Ma nuit » et vues de la cible supprimées ; dans les
  -- éditions qui la citent, le jeton devient {{u:supprime}} et son uuid nu
  -- (podium, liste des pronos, rubriques) devient « supprime » (valeur non uuid,
  -- affichée « un joueur discret ») ; le paquet de faits et le journal du
  -- rédacteur, qui contiennent ses données, sont effacés pour ces éditions.
  delete from night_journal_views where user_id = p_user_id;
  delete from night_journal_user_editions where user_id = p_user_id;
  update night_journal_user_editions set
    content = replace(replace(content::text, '{{u:' || p_user_id::text || '}}', '{{u:supprime}}'), p_user_id::text, 'supprime')::jsonb
  where content::text like '%' || p_user_id::text || '%';
  update night_journal_editions set
    content = replace(replace(content::text, '{{u:' || p_user_id::text || '}}', '{{u:supprime}}'), p_user_id::text, 'supprime')::jsonb,
    generated_content = replace(replace(generated_content::text, '{{u:' || p_user_id::text || '}}', '{{u:supprime}}'), p_user_id::text, 'supprime')::jsonb,
    warnings = replace(replace(warnings::text, '{{u:' || p_user_id::text || '}}', '{{u:supprime}}'), p_user_id::text, 'supprime')::jsonb,
    featured_user_ids = array_remove(featured_user_ids, p_user_id),
    facts_snapshot = null,
    attempts = null
  where p_user_id = any (featured_user_ids)
     or content::text like '%' || p_user_id::text || '%'
     or generated_content::text like '%' || p_user_id::text || '%'
     or facts_snapshot::text like '%' || p_user_id::text || '%'
     or warnings::text like '%' || p_user_id::text || '%'
     or attempts::text like '%' || p_user_id::text || '%';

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
