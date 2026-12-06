# Chantier — Notification « nouveau match disponible » (06/12/2026)

But : envoyer un push dès qu'un match devient pronostiquable dans l'appli,
AVANT de corriger le blocage des demies/finale NBA Cup (pour que ces matchs,
une fois débloqués, soient annoncés automatiquement).

## Où un match « devient disponible »
1. **NBA Cup / Playoffs** : insertion dans `lib/sync/schedule.ts` (boucle,
   `result.created++`, ~l.207-240). Le match est visible dès l'insertion.
2. **Match du jour (DAILY_MATCH)** : l'insertion (tirage) ne suffit pas, le jour
   est publié plus tard (D-6 10h Paris, `lib/queries/dailyVisibility.ts`).
   Hors périmètre tant que la Cup est la compétition active : à traiter si le
   Match du jour revient (voir Risques).

## Étapes
1. **Migration** : ajouter `MATCH_AVAILABLE` à `reminder_log_kind_check`
   (modèle : `20261021090000_reminder_log_match_8h.sql`). Poussée par l'utilisateur
   (`supabase db push --remote --yes`).
2. **`lib/push/notifyNewMatches.ts`** (nouveau, server-only) :
   `notifyNewMatches(matchIds: string[])`
   - relit les matchs (SCHEDULED, équipes connues, `scheduled_at` futur) ;
   - cible `users.status = 'ACTIVE'` et `notification_preference = 'PUSH'` ;
   - dédoublonnage via `reminder_log` (`kind = MATCH_AVAILABLE`, `ref_id = match_id`) ;
   - **un seul push par utilisateur et par passage** : 1 match → « Nouveau match :
     NYK - BOS (demi-finale NBA Cup) » ; plusieurs → « 2 nouveaux matchs à
     pronostiquer » ; `url: "/play"`, `ttl` jusqu'au coup d'envoi (`ttlUntil`) ;
   - purge des abonnements morts (même schéma que `lib/reminders/matchesReminder.ts`).
3. **Brancher** dans `syncSchedule` : collecter les ids insérés, appeler
   `notifyNewMatches` en fin de run (hors `isDaily`), sans faire échouer la
   synchro si l'envoi plante (try/catch + `console.error`).
4. **Tests** (vitest) : fonction pure de composition du message (1 vs N matchs,
   libellé du tour via `lib/labels/rounds.ts`) + filtrage déjà-notifiés.

## Risques
- Rafale : premier passage après déploiement = tous les matchs à venir sans
  log → filtrer sur les matchs créés DANS ce run uniquement (ids collectés), pas
  sur « tous les matchs futurs ».
- Le rappel « match ce soir » (MATCH_8H / MATCH_TONIGHT) peut suivre de près :
  acceptable, kinds distincts.
- Match du jour : non couvert (publication différée) — à ajouter le jour où
  DAILY_MATCH redevient actif.

## Critère de fin
`npm test` vert, tsc/lint propres sur les fichiers touchés, migration écrite,
une synchro calendrier qui crée un match envoie un push unique par joueur
abonné, et une 2e synchro n'en renvoie aucun.
