-- Alertes admin « un pari t'attend » (Lot 1, chantier refonte admin) : mémoire
-- anti-répétition. Une ligne par type d'alerte, avec le dernier total notifié.
-- RLS activée sans politique pour authenticated : lecture et écriture par le
-- serveur seulement (service_role, lib/admin-alerts/notify.ts).

create table public.admin_alert_state (
  key text primary key,
  value integer not null,
  updated_at timestamptz not null default now()
);

alter table public.admin_alert_state enable row level security;

-- ============================================================================
-- RETOUR ARRIÈRE (à exécuter à la main)
-- ============================================================================
-- drop table if exists public.admin_alert_state;
