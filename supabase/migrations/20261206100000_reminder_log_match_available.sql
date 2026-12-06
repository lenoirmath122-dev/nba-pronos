-- Push « nouveau match disponible » : nouveau type de ligne de dédoublonnage
-- (une ligne par joueur et par match annoncé, ref_id = match_id).
alter table reminder_log drop constraint reminder_log_kind_check;
alter table reminder_log
  add constraint reminder_log_kind_check
  check (kind in ('MATCH_TONIGHT', 'MATCH_8H', 'BRACKET_DEADLINE', 'MATCH_AVAILABLE'));
