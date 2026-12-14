# Chantier — Christmas Cup (17 → 25/12/2026)

> **Nature** : vivant. Plan écrit le 14/12/2026 (session de conception).
> À ne lire que quand la session porte sur la Christmas Cup.

## Décisions (14/12/2026, utilisateur)

- Format **Match du jour** (`DAILY_MATCH`) : un match par soir du jeudi 17 au
  mercredi 23/12 (jours NY), puis **les 5 matchs du 25/12**. Normalement aucun
  match NBA le 24 : journée vide, sans alerte.
- **Tout visible dès le lancement** (jeudi 17/12, 10h Paris) : pas de fenêtre
  glissante.
- **Affiches choisies à la main** (proposées par Claude, validées par
  l'utilisateur), pas de tirage au sort.
- Barème habituel du Match du jour. Paris perso **ouverts** comme à l'automne.
- Classement **repart de zéro**, inscriptions **ouvertes** jusqu'au 25.
- **Combo de Noël** : multiplicateur sur les points des **pronos du 25**
  (vainqueur + écart ; pas les paris perso) selon le nombre de bons vainqueurs
  parmi les matchs pronostiqués (pas besoin d'avoir joué les 5) :
  **3/5 → x1,25 · 4/5 → x1,5 · 5/5 → x2**. Le bonus vaut
  `(multiplicateur − 1) × points des pronos du 25`, arrondi à l'entier.
  Calculé quand les 5 matchs sont terminés, affiché « Combo de Noël ».
- Système de **Bonus à activer** par les joueurs : chantier séparé, APRÈS la
  Christmas Cup (touche au moteur de points).

## Échéances

- **Lot 1 en prod mercredi 16/12 au soir** (PR mergée + migration poussée par
  l'utilisateur + `npx supabase migration list` vérifié).
- **Opération de lancement jeudi 17/12 avant 10h Paris.**
- **Lot 2 (combo) en prod avant le 25/12 au soir** (avant la fin du dernier
  match du 25, ~05h Paris le 26).

## Lot 1 — structure (PR A, avec migration)

1. **Dates de la compétition** — `lib/dailyMatch/draw.ts:12-22`
   (`DAILY_MATCH_FIRST_DAY` = 2026-12-17, `LAST_DAY` = 2026-12-25,
   `CRON_START`) et `lib/dates/paris.ts:62-109` (`DAILY_FIRST_PUBLISH_DAY`
   = 2026-12-17). Constantes, pas de colonne de dates (pas le temps) : noter
   dans `GAPS_OUVERTS.md` la dette « dates en dur par compétition ».
2. **Publication d'un bloc** : tous les jours de la compétition publiés le
   17/12 à 10h Paris (`dailyPublishDay`). Vérifier les lecteurs de
   `DAILY_WINDOW_DAYS` : `lib/queries/play.ts:398` (fenêtre de lecture des
   matchs : doit couvrir 17 → 25, soit 9 jours), `lib/queries/dailyVisibility.ts`.
   Mettre à jour `lib/dates/paris.test.ts`.
3. **Affiche imposée** : option `picks` (jour NY → id de match Highlightly)
   dans `runDailyDraw` (`lib/dailyMatch/draw.ts`), exposée par la route
   `app/api/daily-match/draw/route.ts` (ex. `?from=&to=&match=<id>`) et par
   `scripts/daily-match-draw.mjs`. Garder `dry_run=1`. Un id absent du
   calendrier du jour = erreur, pas de repli au hasard.
4. **Plusieurs matchs le 25** : option « tous les matchs du jour »
   (ex. `all=1`) pour un jour donné. Aujourd'hui une série DAILY = un jour
   (`slot_index` YYYYMMDD) = un seul match (`game_number = 1`), imposé par
   `supabase/migrations/20261007100000_daily_match_guards.sql`.
   **Recommandé** : migration qui autorise `game_number` 1..N dans une série
   DAILY (5 matchs dans la série du 25), plutôt que 5 séries (le
   `slot_index` sert de clé de jour partout, `slotToNyDay`). Ne pas mettre à
   jour `team1_id/team2_id` de la série quand elle a plusieurs matchs
   (`writeDraw`, ~l. 336).
   Puis passer en revue les endroits qui supposent 1 match par jour :
   `lib/sync/schedule.ts` (l. 27, 54, 111), `lib/sync/results.ts` (l. 228-235),
   `lib/queries/play.ts` (l. 564, 1052), `lib/recaps/sendRecaps.ts:52`
   (push « Match du jour » : doit lister les matchs, cf. PR #336),
   `lib/queries/home.ts`, `lib/queries/admin-results.ts`.
5. **Journée sans match (24/12)** : le cron du tirage ne doit ni échouer ni
   renvoyer de non-2xx (alerte « match manquant ») un jour sans match NBA.
   Le cron ne doit pas non plus retirer/écraser un jour déjà tiré à la main.
6. Tests unitaires (`draw.test.ts`, `paris.test.ts`, sync) ; `npm test`,
   lint, tsc. Pas de test Docker sans accord.

## Lot 2 — Combo de Noël (PR B, avec migration)

1. Table `competition_bonuses` (competition_id, user_id, kind = 'XMAS_COMBO',
   points, détail jsonb : bons vainqueurs, multiplicateur, base), unique
   (competition_id, user_id, kind). RLS en lecture comme `match_predictions`.
2. Ajout dans la vue `user_scores` (dernière définition :
   `20261019090300_pending_users_hidden.sql`) : colonne `bonus_points`, incluse
   dans `total_points`. Vérifier `leaderboard_snapshots` et les lecteurs
   (`lib/queries/leaderboard.ts`, `weeklyLeaderboard.ts`, `pointsEvolution.ts`,
   `stats.ts`) et `delete_account_data`.
3. Calcul pur `computeXmasCombo` (lib/scoring, testé) + écriture idempotente
   déclenchée quand le dernier match du 25 est scoré (`recompute`) ET par un
   bouton admin « Calculer le combo de Noël » (secours, relançable si
   correction admin d'un score).
4. Affichage : ligne « Combo de Noël » (x1,5 → +N pts) dans Résultats et dans
   le récap du 26 ; règle expliquée sur la page règles de la compétition.

## Affiches validées (14/12)

Jours NY, ids Highlightly, heures de Paris du coup d'envoi.

| Jour NY | Id Highlightly | Affiche | Heure Paris |
|---|---|---|---|
| 2026-12-17 | 1779827 | Mavericks @ 76ers | 01:00 |
| 2026-12-18 | 1790929 | Lakers @ Timberwolves | 02:00 |
| 2026-12-19 | 1806110 | Bulls @ Mavericks | 02:00 |
| 2026-12-20 | 1811901 | Warriors @ Bucks | 02:00 |
| 2026-12-21 | 1822868 | Knicks @ Cavaliers | 01:00 |
| 2026-12-22 | 1834695 | Pistons @ Thunder | 02:00 |
| 2026-12-23 | 1840605 | Nuggets @ Lakers | 04:00 |
| 2026-12-24 | — | aucun match | — |
| 2026-12-25 | `all=1` | 1863163 Spurs @ Knicks, 1863164 Heat @ Celtics, 1863165 76ers @ Lakers, 1863166 Thunder @ Timberwolves, 1863167 Nuggets @ Warriors | — |

Commandes (compétition Christmas Cup ACTIVE ; à lancer avant 10h Paris le 17/12,
sinon les jours sont « déjà publiés »). Simulation d'abord, puis réel :

```
node --conditions=react-server --env-file=.env.local scripts/daily-match-draw.mjs --from=2026-12-17 --to=2026-12-23 --picks=2026-12-17:1779827,2026-12-18:1790929,2026-12-19:1806110,2026-12-20:1811901,2026-12-21:1822868,2026-12-22:1834695,2026-12-23:1840605 --dry-run
node --conditions=react-server --env-file=.env.local scripts/daily-match-draw.mjs --from=2026-12-25 --to=2026-12-25 --all --dry-run
```

Puis les mêmes commandes sans `--dry-run`. Un id absent du calendrier du jour
= erreur, rien n'est écrit. Le 24/12 n'est pas tiré.

## Opération de lancement (utilisateur + Claude, mercredi soir / jeudi matin)

1. Vérifier qu'aucune autre compétition n'est ACTIVE (index unique
   `uniq_one_active_competition`). Créer « Christmas Cup » en `DAILY_MATCH`
   depuis `/admin/competitions/new`, classement hebdo désactivé.
2. Affiches : Claude propose 1 match par soir du 17 au 23 (horaires Paris),
   l'utilisateur valide. Tirage en `dry_run=1` puis réel ; 25/12 en `all=1`.
3. Vérifier `/play` en compte joueur (essai admin, jamais un test irréversible
   sur la compétition réelle) : 8 journées visibles, 5 matchs le 25.
4. Push d'annonce aux joueurs (après accord explicite de l'utilisateur).

## Risques

- **Délai** : 2,5 jours pour le lot 1. Repli si la migration multi-match
  n'est pas prête mercredi : lancer le 17 avec 17 → 23 visibles et ouvrir le 25
  au plus tard le 19 (le reste ne dépend pas de la migration).
- Hypothèse « 1 match par jour » dispersée dans le code (sync, résultats,
  push, accueil) : bien relire chaque endroit du point 4.
- Migration = merger ≠ déployer : vérifier `supabase migration list`.
- Combo : modifier `user_scores` touche tous les classements ; revue
  `reviewer` (model opus) avant merge du lot 2.
- Calendrier Highlightly : vérifier que les 5 matchs du 25 y sont bien
  (ids, horaires) avant le tirage.

## Critère de fin

Christmas Cup ACTIVE, 8 journées visibles dès le 17/12 10h, 5 matchs le 25,
scores synchronisés chaque nuit, combo calculé et visible au classement le
26/12, chantier retiré de `GAPS_OUVERTS.md`.

## Lot 2 — réalisé (PR ouverte le 14/12/2026)

- Migration `20261215100000_christmas_combo.sql` : table `competition_bonuses`, `user_scores.bonus_points` (inclus dans `total_points`), `delete_account_data`. **À pousser AVANT de merger** : le code lit `bonus_points` (classement).
- Calcul : `lib/scoring/xmasCombo.ts` (pur) + `xmasComboSync.ts` (écriture idempotente, déclenchée par `recomputeMatch` sur la série slot 20261225) ; bouton admin « Calculer le combo de Noël » (page Compétitions, DAILY_MATCH).
- Prêt si tous les matchs du 25 sont FINISHED/CANCELLED (≥ 1 FINISHED) ; un match reporté/en cours bloque. Annulé = jamais bon vainqueur.
- Non inclus : les badges « à vie » (vues badges_lifetime) ignorent le bonus.
