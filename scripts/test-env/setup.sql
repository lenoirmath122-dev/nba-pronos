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
