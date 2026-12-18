-- Journal de la nuit, Lot 4 : dédoublonnage de l'alerte admin (édition bloquée,
-- en brouillon non publié ou génération coupée à l'heure d'envoi du récap).
-- Une colonne texte : dernier état signalé aux admins pour cette édition.
-- NON appliquée par la session : à pousser au merge (supabase db push --remote).
-- Le code tolère l'absence de la colonne (alerte sans dédoublonnage).
alter table night_journal_editions add column if not exists admin_alert_state text;
