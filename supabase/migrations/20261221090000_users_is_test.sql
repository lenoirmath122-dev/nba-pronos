-- ============================================================================
-- Comptes de test (chantier REFONTE_ADMIN, lot 2)
-- ============================================================================
-- `users.is_test` retire les comptes de test des chiffres de l'admin
-- (participation, inscrits, stats). Réservé à un admin : sans la garde du
-- trigger, users_update_self laisserait un joueur se marquer lui-même.
-- RETOUR ARRIÈRE : bloc commenté en fin de fichier.
-- ============================================================================

alter table public.users
  add column if not exists is_test boolean not null default false;

update public.users set is_test = true where pseudo in ('rillettes-49', 'demo_amis');

create or replace function public.enforce_users_invariants()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Contexte système/privilégié (service_role, seed) : aucune garde
  -- utilisateur (cf. migration 20260718120000).
  if auth.uid() is null then
    return new;
  end if;

  if new.pseudo is distinct from old.pseudo and auth.uid() = old.id then
    raise exception 'Le pseudo ne se change que par une demande validee par un admin';
  end if;

  -- Seul un admin peut modifier role, status ou is_test.
  if (new.role is distinct from old.role
      or new.status is distinct from old.status
      or new.is_test is distinct from old.is_test)
     and not public.is_admin() then
    raise exception 'Modification de role/status reservee aux admins';
  end if;
  -- Un admin ne peut pas se retrograder lui-meme.
  if auth.uid() = old.id and old.role = 'ADMIN' and new.role <> 'ADMIN' then
    raise exception 'Un admin ne peut pas se retrograder lui-meme';
  end if;
  -- Le dernier admin actif ne peut etre ni retrograde ni desactive.
  if old.role = 'ADMIN' and old.status = 'ACTIVE'
     and (new.role <> 'ADMIN' or new.status <> 'ACTIVE') then
    if (select count(*) from users
        where role = 'ADMIN' and status = 'ACTIVE' and id <> old.id) = 0 then
      raise exception 'Impossible de retirer le dernier admin actif';
    end if;
  end if;
  return new;
end;
$$;

-- ============================================================================
-- RETOUR ARRIÈRE (à exécuter à la main)
-- ============================================================================
-- Réexécuter d'abord la définition de enforce_users_invariants() de
-- 20261014090000_pseudo_change_requests.sql, puis :
-- alter table public.users drop column if exists is_test;
