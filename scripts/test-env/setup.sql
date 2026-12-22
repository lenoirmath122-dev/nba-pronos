-- Boîte de réception de la version de test (base nba-pronos-test UNIQUEMENT).
-- Schéma à part : `public` reste identique à la production.
create schema if not exists test_env;
revoke all on schema test_env from public, anon, authenticated;
grant usage on schema test_env to service_role, supabase_auth_admin;

create table if not exists test_env.mailbox (
  id uuid primary key default gen_random_uuid(),
  recipient text not null,
  subject text not null,
  body text not null,
  link text,
  code text,
  created_at timestamptz not null default now()
);
create index if not exists mailbox_recent on test_env.mailbox (created_at desc);
alter table test_env.mailbox enable row level security;
revoke all on test_env.mailbox from public, anon, authenticated;
grant select, insert, delete on test_env.mailbox to service_role;

-- Crochet « Send Email » de Supabase Auth : l'e-mail est rangé ici au lieu de partir.
create or replace function test_env.capture_auth_email(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  site constant text := 'https://test.panierballon.fr';
  api constant text := 'https://oagqjpkcfzosinsslcga.supabase.co/auth/v1/verify';
  d jsonb := event -> 'email_data';
  kind text := d ->> 'email_action_type';
  target text;
  subject text;
  body text;
begin
  if kind in ('signup', 'magiclink', 'email', 'login') then
    target := site || '/auth/callback?token_hash=' || (d ->> 'token_hash') || '&type=email';
    if kind = 'signup' then
      subject := 'Confirme ton inscription sur Panier Ballon';
      body := 'Bienvenue sur Panier Ballon ! Ouvre le lien pour confirmer ton adresse et entrer dans le jeu.';
    else
      subject := 'Ton lien de connexion Panier Ballon';
      body := 'Ouvre le lien pour te connecter à Panier Ballon. Il ne sert qu''une fois.';
    end if;
  else
    target := api || '?token=' || (d ->> 'token_hash') || '&type=' || kind
      || '&redirect_to=' || coalesce(nullif(d ->> 'redirect_to', ''), site);
    if kind = 'recovery' then
      subject := 'Choisis un nouveau mot de passe';
      body := 'Tu as demandé à changer ton mot de passe Panier Ballon. Ouvre le lien pour en choisir un nouveau.';
    else
      subject := 'Confirme ton changement d''adresse e-mail';
      body := 'Ouvre le lien pour confirmer le changement demandé sur ton compte Panier Ballon.';
    end if;
  end if;

  insert into test_env.mailbox (recipient, subject, body, link)
  values (lower(coalesce(nullif(event -> 'user' ->> 'new_email', ''), event -> 'user' ->> 'email')), subject, body, target);
  return '{}'::jsonb;
end;
$$;
revoke all on function test_env.capture_auth_email(jsonb) from public, anon, authenticated;
grant execute on function test_env.capture_auth_email(jsonb) to supabase_auth_admin;

notify pgrst, 'reload schema';

-- Remise à zéro : vide toutes les tables et supprime
-- TOUS les comptes. N'existe que dans la base de test ; service_role seulement.
create or replace function test_env.wipe()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  list text;
begin
  select string_agg(format('public.%I', tablename), ', ') into list
  from pg_catalog.pg_tables where schemaname = 'public';
  execute 'truncate ' || list;
  delete from auth.users where true;
  truncate test_env.mailbox;
end;
$$;

-- Empreinte du contenu, table par table, hors horodatages techniques et
-- identifiants tirés au hasard : deux remises à zéro doivent donner la même.
create or replace function test_env.fingerprint()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t text;
  h text;
  n bigint;
  result jsonb := '{}'::jsonb;
begin
  for t in select tablename from pg_catalog.pg_tables where schemaname = 'public' order by 1 loop
    execute format(
      $q$select count(*), md5(coalesce(string_agg(md5((to_jsonb(x) - array['updated_at','computed_at','frozen_at'] %s)::text), '' order by md5((to_jsonb(x) - array['updated_at','computed_at','frozen_at'] %s)::text)), '')) from public.%I x$q$,
      case when t like 'night_journal%%' then $k$- array['id','edition_id','generation_id','created_at','generation_started_at','attempts']$k$ else '' end,
      case when t like 'night_journal%%' then $k$- array['id','edition_id','generation_id','created_at','generation_started_at','attempts']$k$ else '' end,
      t) into n, h;
    if n > 0 then result := result || jsonb_build_object(t, n || ':' || left(h, 12)); end if;
  end loop;
  select count(*), md5(coalesce(string_agg(id::text || email, '' order by id), '')) into n, h from auth.users;
  return result || jsonb_build_object('auth.users', n || ':' || left(h, 12), 'mailbox', (select count(*) from test_env.mailbox));
end;
$$;
revoke all on function test_env.wipe(), test_env.fingerprint() from public, anon, authenticated;
grant execute on function test_env.wipe(), test_env.fingerprint() to service_role;

notify pgrst, 'reload schema';
