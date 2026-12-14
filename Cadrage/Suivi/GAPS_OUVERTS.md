# Gaps ouverts — NBA Pronos

> **Nature** : vivant. Seulement ce qui reste OUVERT. Un point traité est
> **retiré** (sa trace va dans `JOURNAL_SESSIONS.md`), jamais barré ni
> annoté « fait ». Les gros chantiers ont leur détail dans `chantiers/` ;
> ici, un résumé de quelques lignes chacun. Version complète avant le
> nettoyage du 12/10/2026 : `archive/GAPS_OUVERTS_archive_jusquau_2026-10-12.md`.

> **Autre tracker, périmètre distinct** : les gaps issus de l'audit
> sécurité/qualité de septembre 2026 vivent dans `audit/ANOMALIES.md` et
> `audit/PLAN_ACTION.md` — vérifier les deux pour une vue complète.


## Dette technique

### Dates du Match du jour en dur par compétition (Christmas Cup, 14/12/2026)
- **Constat** : le premier/dernier jour, la date de premier lancement de la publication, la fenêtre (9 jours) et le
  jour sans match (24/12) sont des constantes de code (`lib/dailyMatch/draw.ts`, `lib/dates/paris.ts`), pas des
  colonnes de `competitions`. Chaque nouvelle compétition `DAILY_MATCH` oblige à modifier le code et à redéployer.
- **Cron de tirage** : désactivé pour la Christmas Cup (`DAILY_MATCH_CRON_START` après `LAST_DAY`), les affiches sont
  imposées à la main (`match=<id>` / `picks=`, `all=1`). À réactiver (ou remplacer) pour une édition au tirage aléatoire.
- **Piste** : colonnes `starts_on`, `ends_on`, `publish_window_days`, `off_days` sur `competitions`, lues par
  `runDailyDraw`, `dailyPublishDay` et le cron.

## Bugs ouverts

### Récap « points de la nuit » : deux nuits additionnées (signalé le 22/11/2026)
- **Constat** : le 21/11, deux matchs le même jour calendaire. L'un très tôt le matin (nuit du 20 au 21), l'autre le
  soir avec un horaire avancé (nuit du 21 au 22). Le récap du 22/11 affiche le total des deux : coksino est à
  **22 pts** alors qu'il a pris 10 pts sur un match et 12 sur l'autre.
- **Attendu** : le récap de la nuit du 21 au 22 ne compte que le match du soir du 21.
- **Code concerné** : fenêtre de récap = veille 10h → jour 10h, heure de Paris (`lib/recaps/period.ts`). Les points
  gagnés valent le total actuel moins le dernier snapshot quotidien d'avant le jour du récap (`lib/recaps/build.ts`,
  `leaderboard_snapshots`), pas une somme par match.
- **Pistes, à vérifier, rien n'est confirmé** : (1) les points du match du matin sont tombés après le snapshot de 10h
  du 21/11 (box scores importés par la VM à 12h/16h Paris, ou résolution tardive), donc ils sont comptés le 22 ;
  (2) le snapshot du 21/11 manque, et le calcul repart de celui du 20. Requête de contrôle : les lignes de
  `leaderboard_snapshots` des 20, 21 et 22/11 pour coksino, et l'heure de scoring de ses pronos sur les deux matchs.
- **Correctif possible** : rattacher les points à la nuit du match (`scheduled_at`) plutôt qu'au moment où ils
  tombent, ou repousser le figeage du snapshot après la résolution des matchs. À décider avec l'utilisateur.

## Chantiers en cours — résumé (détail dans `chantiers/`)

> Chaque chantier a son fichier détaillé, à n'ouvrir que si la session porte
> dessus. Ici : seulement ce qui reste ouvert et la prochaine étape.

### Aide aux débutants (forme des équipes, détail des effectifs) — [`chantiers/CHANTIER_AIDE_DEBUTANTS.md`](chantiers/CHANTIER_AIDE_DEBUTANTS.md)
Lots 1-4 codés (L1 mergé en prod, L2 #268, L3 #269, L4 #270 à merger dans l'ordre). Restent : MAJ de la VM après #268, L1-4 (bilans vs classement NBA), L1-5 (titulaires C), test e2e + captures du réel (Docker, sur demande), L5 session visuel, points ouverts §11 (blessures, playoffs).

### Profil & badges — [`chantiers/CHANTIER_PROFIL_BADGES.md`](chantiers/CHANTIER_PROFIL_BADGES.md)
Plan et maquettes (`Cadrage/V1/Spec visuelle/maquettes_profil_badges/`). Branche d'intégration `release/profil-badges`, livraison en prod prévue le 26/10/2026. Tous les lots (Q, 0 à 8) sont faits au 05/11/2026. **Reste la livraison** : `release/profil-badges` n'a jamais été mergée dans `main` ; recette visuelle sur l'aperçu (icônes dessinées du Lot 7 non vues à l'écran), puis merge.

### Enrichissement des modèles / types de paris — [`chantiers/CHANTIER_ENRICHISSEMENT_MODELES.md`](chantiers/CHANTIER_ENRICHISSEMENT_MODELES.md)
Cadrage : `Cadrage/Fonctionnel/nba_pronos_cadrage_enrichissement_modeles_paris.md` (scénario A).
- **Correctif Memphis mergé (#192, 20/10/2026)**. Reste : rejouer le pari `f4f3ebd6…` après
  déploiement (coût d'un appel IA, demander d'abord).
- **Seuils inclusifs corrigés (#195, 20/10/2026)** : « N ou plus » / « au moins N » étaient
  encodés `OVER N` alors que le calcul est strict. `inclusiveThreshold.ts` convertit en code
  (enum `AT_LEAST`/`AT_MOST` dans `structureBet`, booléen `inclusive` ailleurs). Vérifié par appels
  réels. Reste : « Hauser ou Pritchard » (COMPARISON/OR) non vérifié ; rejouer d'anciens paris ?
- **Lot 1 clos (21/10/2026)**. Reste : Lots 2 à 4 (S6 + L8, puis play-by-play, puis séries) avant la bêta Cup du 04/12 / playoffs d'avril.
- **À part, conversation dédiée** : instabilité des probas (3 valeurs pour 20
  appels identiques, avec ou sans cache).
- **Revue des 28 paris traités par l'admin (28/10/2026)** : lots 1 à 4 mergés (#260, #261), lot 5 réduit à
  l'aiguillage (#263). Reste : premier essai réel de `GENERAL>X`, question de précision, Estimation IA et combos de
  quarts. Détail dans `chantiers/CHANTIER_ENRICHISSEMENT_MODELES.md`, section « Revue du 28/10/2026 ».
- Après le plan A : outil admin pour les paris non calculables (non cadré). Pistes notées dans `REPRISE.md` (12/12/2026, finale NBA Cup) : IA à la résolution ou nouveaux types sans modèle de proba.

### Communication et Match du jour — [`chantiers/CHANTIER_COMMUNICATION.md`](chantiers/CHANTIER_COMMUNICATION.md)
- Étapes A et C faites. **B (Instagram)** : publier le Reel R1 v3 et le Reel
  de clôture du test (`DA/instagram/Réels/…cloture-test-reel-v3.mp4`, + Story
  de repost), suite du calendrier oct.-nov. **D (recrutement)** : mode d'emploi d'inscription,
  tableau de suivi, message aux ambassadeurs, exécution du calendrier.
- **Match du jour** : publié depuis le 16/10, tirage en cron Vercel (PR #178 à
  #181 mergées). À surveiller : horizon de synchro de 4 jours (création auto des
  matchs à ≥ 4 jours à vérifier), quota Highlightly, Thanksgiving.
- **Conversion pub Instagram** (PR #177 mergée le 15/10, captcha retiré) :
  vérifier que le captcha est bien désactivé côté Supabase (Auth > Attack
  Protection). Restent : compteur d'inscrits et captures sur la landing (p5-2),
  UTM sur les liens de pub, surveillance des faux comptes sans captcha.
- **Pseudo modifiable + onboarding** (PR #176 mergée le 12/10, changement de
  pseudo avec validation admin inclus) : reste à valider sur de vrais téléphones
  (Android Chrome, iPhone Safari, iPhone installé).

### Données NBA (crons, résultats, box scores) — [`chantiers/CHANTIER_DONNEES_NBA.md`](chantiers/CHANTIER_DONNEES_NBA.md)
- **VM `nba-refresh` figée sur le noyau Debian 6.1.0-55 (18/11/2026)** : kernel panic `ext4_mb_load_buddy_gfp` en boucle
  dès le 17/11 (installé par unattended-upgrades le 16/11). Réparé : e2fsck hors ligne (2 compteurs faux), retour au 6.1.0-54,
  `linux-image-cloud-amd64` purgé : **plus aucun noyau ne s'installe seul**. À faire : réinstaller ce méta-paquet quand un
  noyau corrigé (> 6.1.0-56) sera publié, en le testant sur une VM jetable. Instantané `nba-refresh-avant-reset-20261118`
  à supprimer une fois la VM stable (quelques jours). `apt-listchanges` en erreur sur la VM (contourné par
  `APT_LISTCHANGES_FRONTEND=none`), à vérifier. Garde « match sans score » en place (#304, cron Vercel 5 h-13 h Paris).
- Crons passés sur Vercel : récap, tirage du match du jour, rappel du match
  du soir, `heartbeat`, `snapshot-leaderboard`, `reminder-bracket` (20/10/2026,
  workflows GitHub supprimés ; plus d'issue `cron-failure` automatique pour
  ces trois-là). Les autres workflows planifiés (`sync-*`, watchdogs,
  health-check) n'ont pas été réexaminés. Au 28/10, `daily-match-draw.yml`,
  `recaps.yml` et `reminder-matches.yml` sont encore actifs côté GitHub (secours ?).
- **Constat prod du 28/10/2026 : la chaîne tourne seule.** Poller VM en écriture
  réelle (c'est lui qui pose `FINISHED`, Highlightly lui laisse le match), watchdog
  du poller actif et vert, import des box scores sans échec depuis le 18/10 (56 matchs
  de saison), tous les paris des matchs finis résolus, tricodes alignés sur les 30
  équipes, calendrier Highlightly complet sur 10-27/11 (5 dates sondées).
- **Facturation GCP vérifiée le 28/10/2026** : aucune SKU d'IP externe (IPv4 non facturée),
  total d'octobre 0,00 € (coût 2,18 € couvert par des remises 1,37 € + crédits promo 0,81 €).
  Le crédit « Free Trial » (261,62 € restants) **expire le 20/11/2026** : revérifier la
  facture début décembre (ce qu'il couvrait, ~0,8 €/mois, pourrait devenir payant).
- **Feuilles de match statiques** (13/11/2026, PR #298) : à mettre en
  service après merge (migration du bucket `box-scores`, `BOX_SCORES_PUBLISH=dry` un soir puis `1`,
  rattrapage `--backfill --since 2026-10-21`, voir DEPLOIEMENT_VM.md). Testé seulement sur une
  capture synthétique de BoxScoreTraditionalV3 (stats.nba.com injoignable hors VM) : le soir en
  `dry` est la vraie vérification. Non vérifié non plus : droit d'accès du compte de service de
  la VM au secret `nba-pronos-supabase-key` depuis le poller (même compte que `run.sh`, attendu OK).
- Reste : 983 `stats_box_scores.pf` vides ; 38 matchs de compétitions de test bloqués en
  `SCHEDULED` (à archiver).
- Idée non décidée : remplacer Highlightly par la VM + l'API NBA.

### Invité dans la vraie appli (`/play` ouvert) — [`chantiers/CHANTIER_INVITE_PLAY.md`](chantiers/CHANTIER_INVITE_PLAY.md)
- Lots 1 à 3 mergés (#309) et recettés le 18/11/2026. Reste : **mesurer** le quota CPU Vercel (chaque visite invitée rend `/play`
  en dynamique ; sinon cache des lectures publiques).
- **SEO tranché (18/11/2026)** : `/play` ouvert aux robots (titre d'accueil, canonique `/play`, remplace `/` dans le sitemap ; `/play/` reste
  en `Disallow`). Reste à décider : supprimer la page d'accueil jouable (`app/(public)/page.tsx`, `lib/publicHome/*`), plus servie.
- Migration `20261118120000` (événements funnel invité) gardée : sert à mesurer `guest_action_attempted` / `auth_modal_opened` / `action_completed`.

### Accueil jouable et pronos invités — [`chantiers/CHANTIER_ACCUEIL_INVITES.md`](chantiers/CHANTIER_ACCUEIL_INVITES.md)
- Phase 1A livrée (PR #184 et #188 mergées le 19/10) : accueil jouable, pronos
  invités `PENDING`, mesure de l'entonnoir.
- **1B e-mails** livrée (PR #185 à #187 mergées le 19/10, migration `email_log`
  appliquée, Resend en place). **Reste** : essai réel (dry-run puis envoi) et
  recette Gmail/Outlook/iCloud, spam, désinscription, 1 relance, ≤ 1 mail/jour.
- **Mesure de l'entonnoir fiabilisée** (branche `feat/funnel-utm`, PR à merger) : UTM, navigateur
  intégré, filtre robots/hors-prod, `account_created`. **À faire après merge** : valider le texte de
  `/confidentialite`, appliquer la migration `20261027090000_funnel_utm.sql`, lancer
  `scripts/sql/funnel_report.sql`. Le `.env.local` local pointe sur la base de PROD (pas de base de dev).
  Deux flags coexistent : `recap_enabled` (push) et `email_results_enabled` (mail).
- Refonte UI/UX : à refaire de zéro plus tard (branche locale `refonte-ux`
  non poussée, à supprimer).

### Classement hebdo et popup LLM — [`chantiers/CHANTIER_CLASSEMENT_HEBDO.md`](chantiers/CHANTIER_CLASSEMENT_HEBDO.md)
- Lots 0 à 4 codés (vérifier que les PR des lots 2 et 4 sont mergées).
- **Lot 5, popup LLM** : codé de bout en bout (PR 3, 4 et 5 mergées : #170,
  #172, #171). Points ouverts après la PR 3 listés dans le fichier.
- À faire par l'utilisateur : activer `weekly_ranking` (puis `weekly_popup`)
  sur la compétition réelle ; vérifier que Vercel autorise 3 crons ;
  contrôler le premier figement du **lundi 26/10**.
- **E-mails applicatifs bloqués en production (26/10/2026)** : Resend
  refuse `RESEND_API_KEY` (400 « API key is invalid »). `email_log` est vide :
  aucun e-mail applicatif (résultats, relances, rappels, popup) n'est jamais
  parti. La popup du 26/10 est publiée, son mail n'est pas envoyé. À faire :
  clé Resend valide + `EMAIL_FROM` sur un domaine vérifié dans Vercel
  (Production), redéploiement, test `/api/emails?kind=popup&only_owner=1`
  (Bearer `SYNC_SECRET`). Chantier mis en pause par l'utilisateur.
- **Mail de la popup envoyé à tous les comptes actifs, case « résultats »
  ignorée (PR #252, décision du 26/10/2026, cercle d'amis)** : à revoir
  avant d'ouvrir à d'autres joueurs (RGPD, p2-9). Les crons reprennent toute
  popup publiée depuis moins de 7 jours : une clé corrigée avant le 02/11
  déclenche l'envoi sans clic.

## Retours de l'alpha (03/10/2026)

> Détail et correspondance avec le code/la feuille de route :
> `RETOURS_ALPHA_NBA_CUP.md`. Priorisés le 03/10/2026 dans la Phase 3 de
> la feuille de route (p3-3 à p3-12, dans l'ordre de traitement).

- **Récaps, suite de p3-10/p3-11 (05/10/2026)** : journalier et hebdo
  livrés (push à 10h + bloc en tête de « Ça vient de tomber »), mais jamais
  vus avec de vraies données : aucune compétition active depuis la clôture
  de l'alpha, et pas de session de test en local. À vérifier à la prochaine
  compétition (y compris un lundi pour le hebdo). Restent : la version « par
  ligue » du hebdo (payante plus tard, Phase 7, à brancher dans
  `canReceiveRecap()`) ; le rapprochement des articles TrashTalk se fait
  par surnom d'équipe dans le titre, heuristique jamais éprouvée en saison
  régulière (en présaison, le flux ne contenait aucun article de résultats).
- **Déjà dans la feuille de route mais reportés, redemandés par les
  testeurs** : photo de profil/avatars (p6-22), landing page (p5-2).
- **Badges, suite de p3-9 (05/10/2026)** : popup et écusson livrés, mais les
  icônes restent celles de la bibliothèque lucide ; les visuels dessinés du
  PDF (vieille dame, chien en laisse, coupe + formulaire, joker...) restent
  à faire (p6-20). La popup est vérifiée aussi juste après un geste du
  joueur depuis le 05/10/2026 ; les badges liés aux résultats (points, bons
  vainqueurs...) restent découverts à l'ouverture ou au retour au premier
  plan, puisqu'ils changent avec la synchro et non avec un geste.
- **Paris sans joueur identifié, cas restants (suite de p3-14, 05/10/2026)** :
  `resolveNotInMatchBets.ts` couvre désormais les paris JOUEUR simples
  (MATCH et SÉRIE), période joueur et superlatif. Restent à l'admin : un nom
  ambigu sur la feuille (nom de famille seul), et les formes à plusieurs
  joueurs (duel, combo) dont l'id manquerait. L'alerte « Joueur non
  identifié » compte dès l'échéance passée, donc un pari « envoyé quand
  même » y apparaît le temps que le box score soit importé (en général le
  lendemain) -- et, pour un pari SÉRIE, jusqu'à la fin de la série.

## Capacité — test de charge

- **Test de charge réel jamais fait** (11/09/2026) — cible théorique connue
  (pooler Supabase local : `default_pool_size=20`, `max_client_conn=100`,
  largement au-dessus des dizaines d'utilisateurs visées par ligue de 10-30
  personnes), mais aucune mesure empirique. Tentative de test local via
  Docker/Supabase CLI abandonnée le jour même : la machine principale (8 Go
  RAM) fait chuter la RAM libre à moins d'1 Go dès le démarrage de Docker
  Desktop (même profil que le BSOD du 07/09/2026) ; la machine de secours
  envisagée a un disque C: saturé (0 Go libre, DISM cassé, nettoyages sans
  effet). Nouveau plan : projet Supabase cloud dédié (`load-test/setup.mjs`
  et `load-test/k6-scenario.js` déjà écrits dans le repo, non commités,
  pointent encore sur `127.0.0.1:54321` — à adapter au projet cloud une fois
  créé). Bloqué sur le quota de 2 projets gratuits Supabase : le projet perso
  "saoulking" doit être mis en pause pour libérer un slot. Reporté après
  l'alpha (voir item P3-1 de la feuille de route).

## e2e / cross-browser

- `t-ui-03-custom-bet-status` et `t-err-02-session-expired-submit` ciblent l'ancienne fenêtre « Proposer un pari » (retirée de la carte /play par #216) : non lancés, à adapter.

- **WebKit (Safari) mis de côté pour la suite e2e** (p1-2, 07/09/2026) —
  `playwright.config.ts` n'a que `chromium`/`mobile-chrome` (Pixel 7).
  Essayé sur un projet `mobile-safari` (`devices["iPhone 14"]`) : 2 des 3
  specs échouent de façon reproductible (pas des flakes) :
  - **T-UI-01** (focus-trap) : le focus n'est jamais restauré sur le bouton
    déclencheur après `Échap`, contrairement à Chromium — quirk WebKit
    documenté sur la restauration de focus programmatique des `<button>`.
  - **T-UI-02** (connexion → prono → déconnexion) : le flux de validation
    du prono n'aboutit pas (le texte récap "✓ E2H +3" n'apparaît jamais) —
    piste la plus probable : `hasTouch: true` de l'émulation iPhone change
    la sémantique tap/click sur les contrôles `UpcomingRow.tsx`/dialogue de
    validation, jamais testée jusqu'ici.
  - Pas creusé plus loin (décision utilisateur, priorité au viewport mobile
    -- livré et fiable via `mobile-chrome` -- plutôt qu'au moteur Safari).
    À reprendre si Safari/iOS devient un profil de trafic significatif :
    commencer par `components/ui/FocusTrap.tsx` (focus restoration) et le
    dialogue de validation de `UpcomingRow.tsx`/`UpcomingRowForm.tsx`.

## Modèles de probabilité — maintenance

- **Grosses perfs des stars sous-estimées (bilan du 12/11/2026)** — sur 137 paris persos, SGA 30+
  à 24 % (46 % réel cette saison), Luka +35 à 31 % (54 %), Jokic triple-double à 13 % (25 %).
  Cause 1 (présaison dans le contexte) corrigée par la PR #295, déployée le 12/11. Cause 2
  (tassement par la forêt) quasi écartée par backtest : biais ≈ -0,85 pt au-dessus de 25 de
  moyenne, P(30+/35+/40+) calibrées ; seul le début de saison 2025-26 sous-estime (1 à 3 pts,
  joueurs moyens compris, n faible). Reste : re-mesurer sur les paris 2026-27 vers fin novembre.
- **« Meilleur marqueur » : formule saine, moyennes en cause (12/11)** — backtest 3 saisons : la
  méthode (normales indépendantes, joueurs de rotation) est calibrée (Giannis 50 % prédit / 49 %
  réel) ; queues des remplaçants sans effet ; l'adversaire est déjà pris en compte (Giannis 39 %
  vs Utah, 23 % vs Lakers). Restent : Doncic sous-estimé (55 % / 65 %), moyennes des stars basses
  en début de saison (étape 3). Pistes laissées de côté : absents du soir, rythme du match,
  concentration des points sur la star.
- **Proba 0 % sur un remplaçant** — « Isaiah Joe meilleur marqueur » (03/11) calculé à 0 %, palier 5.
  Cause non cherchée (historique vide ? arrondi ?).
- **Grille de difficulté** — paliers 3/4 abaissés à 35/20 % (PR #296, 12/11). À revoir fin novembre :
  le palier 2 (53-66 %) gagne ~80 % du temps pour ~59 % annoncé -> abaisser le palier 1 vers 60 % ?

- **Calibration Poisson/normale jamais revérifiée à l'échelle PÉRIODE** —
  `train_player_period_model.py` réutilise `POISSON_STATS` tel quel depuis
  l'échelle match entier ; biais mesuré (sur-estimation) jusqu'à +22% sur
  passes >1 et tirs à 3pts tentés >1 à l'échelle période, alors que les
  stats déjà en Poisson (fg3m/stl/blk/oreb) restent bien calibrées à ce
  grain. Piste : refaire le test empirique Poisson-vs-normale (même
  méthode que `test_overdispersion_ft.py`) spécifiquement à l'échelle
  période pour les 6 stats concernées (pts/reb/ast/fga/fg3a/min).
- **`team_blk.joblib` mal calibré** — écarts jusqu'à +12.3% (le pire point,
  seuil >4), pire que toutes les autres stats équipe du même script (sous
  8% d'écart). Pas un problème d'hyperparamètres (déjà retunés, sans
  effet) : suggère un manque de features utiles (profil défensif adverse,
  taille/mobilité des joueurs sur le terrain), jamais capturées
  actuellement.

## Chantier "paris personnalisés IA" — types encore non calculables

- **Paris « le joueur joue seulement N quarts-temps »** (ex. « Shai joue
  seulement 3 quart temps », constaté le 06/10/2026, pari `7db72374…`
  resté `is_calculable=false`, en validation manuelle). Cause vérifiée :
  `PERIOD_KEYWORD_REGEX` (`lib/ai/structureAndScoreBet.ts`) matche « quart
  temps » et route vers `handlePeriodBet`, qui attend une stat joueur
  limitée à une période (ou un résultat de période), pas un temps de jeu :
  `markNotCalculable()`, sans repli. Besoin décidé par l'utilisateur : en
  faire un type de pari avec son propre modèle à entraîner, pris en compte
  dans le calcul. Pas commencé. Pistes à instruire : définir « a joué un
  quart » (minutes > 0 par période ?), vérifier que
  `stats_box_scores_by_period` permet de le dériver, nouveau routage avant
  le filtre période, nouveau modèle dans `stats-service`, résolution
  automatique WON/LOST. En attendant, une formulation en minutes
  (« joue moins de N minutes ») est déjà calculable.
- **+/- joueur par période** mal résolu : `plus_minus` est exclue des 10
  modèles `train_player_period_model.py` et absente de
  `stats_box_scores_by_period` — un pari "+/- en 1ère mi-temps" reste
  structurable côté IA mais se résout toujours à 0. Nécessite un backfill,
  laissé de côté.
- **Paris "cumulé sur la série"** (ex. "Doncic marquera 100+ points sur la
  série") — distinct de "au moins une fois sur la série" (seul cas géré) :
  demanderait une distribution de somme sur un nombre de matchs aléatoire,
  pas construit. Retombe sur validation manuelle admin.
- **Paris SÉRIE sur stat équipe/total** (pas seulement joueur) —
  `resolveCalculableSeriesBets()` filtre encore sur
  `structured_player_id` non-null uniquement (vérifié dans
  `lib/ai/resolveCalculableBets.ts`) ; pièce (a) du chantier "paris série"
  (modèle équipe pour ce scope) jamais construite.
- **Comparer 2 comptages entre équipes** (ex. "Knicks utilisent 3 joueurs de
  plus que les 76ers") et **égalité exacte entre 2 comptages** — différé du
  chantier ROSTER_COUNT, mécanisme distinct à construire.
- **Performance propre d'un joueur sur une période** (ratio, ex. "40% de ses
  points au Q4") et **égalité exacte entre 2 joueurs / sur tout le roster**
  — explicitement laissés de côté du plan de reprise du 24/08/2026, jamais
  repris depuis.
- **"LF suite à des fautes personnelles"** — probablement quasi équivalent à
  la stat FT équipe déjà gérée, jamais vérifié.
- **Paris hors-terrain (public, célébrités)** — ex. « Il y a au moins 1
  acteur dans les spectateurs des rangs 1 à 5 » (pari `cec837fa…`, match
  terminé le 23/10/2026, `VALIDATED`, `is_calculable=false`, diagnostic
  `COVERAGE / GENERAL / UNKNOWN_TYPE`, « pari fun hors-terrain »). Constaté
  le 23/10/2026 : **comportement normal**, aucune donnée de box score ne
  peut le trancher ; la résolution est manuelle par l'admin (WON/LOST à la
  main). Rien à construire ; à lister ici pour mémoire et pour ne pas le
  prendre pour un bug de structuration.
- **Décision TTL cache (5 min) / classify-then-structure** reportée faute de
  données de trafic réel (pause actuelle entre alpha et vraie Cup) — à
  revisiter une fois du trafic réel disponible (~20/09/2026).
- **Backtesting du moteur de proba sur de vrais paris résolus** reporté
  après le lancement de l'alpha (trop peu de paris résolus avec
  `calculated_proba` en base pour l'instant).

## NBA Cup — bêta réelle (octobre-novembre 2026)

> Distinct de l'alpha fictive de septembre (automatisée, voir
> `JOURNAL_SESSIONS.md`) : la vraie NBA Cup n'a pas encore de tirage au sort
> officiel connu.

- **Mapping automatique A7** (détection via `/api/sync/schedule` des 4
  matchs de quarts, puis construction des 7 séries internes) jamais
  construit — l'API est match-centrique, jamais série-centrique, règle
  jamais sondée empiriquement. Reporté à la fenêtre Cup réelle (~fin
  octobre 2026) pour sonder avant de concevoir.
- **Garde `bet_scope=SERIES` interdit en NBA Cup** vérifiée seulement par
  relecture de code, jamais exercée en conditions réelles (aucune
  compétition NBA Cup réelle testée à ce jour).
- **Rendu "à pronostiquer" d'un match Cup encore `SCHEDULED`** jamais
  vérifié en conditions réelles — calendrier 2026-27 pas encore publié côté
  Highlightly au dernier sondage.
- **`SYNC_SECRET` exposé en clair plusieurs fois dans le chat** pendant des
  tests (dry-run Cup) — régénération (`.env.local` + secret GitHub Actions,
  synchronisés) recommandée, jamais confirmée faite.

## Chantier juridique — validations professionnelles restantes

> Le reste du cadrage (§2.1-2.11) est fait ; ces points nécessitent une
> validation qu'un agent IA ne peut pas apporter.

- **Base légale précise pour les 15-17 ans** (§8.5,
  `conseils_juridiques_deploiement_application.md`) — nécessite la
  validation d'un professionnel du droit.
- **Logos NBA sans licence** (`public/logos/teams/*.svg`) — risque accepté
  tel quel pour la bêta fermée gratuite actuelle, à revoir obligatoirement
  avant toute ouverture publique/commerciale (2027, 2 options déjà
  identifiées : licence ou remplacement des visuels).
- **Nom de marque "Panier Ballon"** — direction de travail réévaluable,
  pas un choix figé (voir le cadrage business). Le logo, lui, est final
  depuis le 05/10/2026 (wordmark `public/brand/logo-*.svg`).

## Gaps techniques du prototype

- **Performance de `lib/botScripting.ts`** : requêtes Supabase séquentielles
  non batchées — a saturé la mémoire une fois (16 bots, "Avancer de N
  jours" élevé). Jugé hors scope pour un prototype jetable, pas de
  correction prévue sauf gêne concrète.
- **Compte de démo partagé `Demo_Amis`** (bracket/pronos communs à tout le
  groupe de test) — à retirer ou reconvertir en comptes individuels dès que
  l'utilisateur y passe, prévu après la V1. Les dates du jeu de données de
  test (`bracket_deadline`, matchs) sont des timestamps absolus posés au
  seed — à redécaler périodiquement tant qu'un mécanisme relatif à `now()`
  ne les remplace pas.
- **`eslint` bloqué en v9** — `eslint-plugin-react` (via
  `eslint-config-next`) n'a toujours aucune version compatible eslint 10
  déclarée. À revérifier périodiquement.

## Petite dette UI / backlog produit

> Issue de l'audit UX du 16/08/2026 et de sessions ultérieures, jamais
> reprise depuis.

- **Listes déroulantes qui ne passent pas au-dessus du reste de la page**
  (demandé par l'utilisateur, 06/09/2026 -- reproduit sur le Profil) --
  `components/profile/TeamPicker.tsx`/`.module.css` a pourtant déjà
  `position: absolute` + `z-index: 10` sur son `.list` (pensé dès le
  30/07/2026 pour flotter au-dessus, cf. commentaire dans le fichier) :
  le bug est donc un contexte d'empilement d'un ANCÊTRE qui piège ce
  z-index, pas un z-index manquant -- suspect principal, `.photo-page`
  (`app/globals.css`) pose `isolation: isolate` sur toute la page Profil.
  Vérifier aussi `components/chat/ChatNotificationToggle.module.css`
  (`.error`, même patron trigger + `position: absolute`) et refaire un
  grep large (`position: absolute` dans les `.module.css`, pas seulement
  ceux qui ont déjà un `z-index`) pour trouver d'éventuels autres menus
  du même genre encore non recensés.
- **Notifications/popup à la connexion** (résumé depuis la dernière visite,
  badges débloqués, actus) — retenue comme piste produit face à une
  mécanique récurrente, jamais cadrée ni codée.
- **Photo de profil** — validée comme principe côté DA mais explicitement
  "non tranché, à reprendre avant de coder" par le document source : bucket
  Supabase Storage à créer, format/taille, recadrage auto vs. manuel.
- **Ticker "en direct"** (`LiveTicker.tsx`, Jouer/Mes pronos, ne montre plus
  que les matchs IN_PROGRESS depuis le 06/10/2026) posé à
  l'essai, pas un chantier figé — décision garder/retirer jamais prise.
- **Composant `Button` partagé** jamais factorisé (19+ déclarations quasi
  identiques) — refactor identifié, pas pressant.
- **`LeaderboardRow` non mémoïsé** ; regroupements de requêtes possibles
  (`getBracket()`, `getHomeData()`).
- **Classes CSS mortes** `.hero-banner-title`/`.hero-banner-subtitle`
  (référencées dans le JSX, aucune règle CSS ne les stylise).
- **Logos de franchise encore en texte seul** sur le feed "Ça vient de
  tomber" (Accueil) et sur le Classement (icônes de résultat à la place,
  jamais de pastille d'équipe).
- **Badges** : badge Grimpeur (progression de rang) reporté par choix
  explicite ; remplacement des icônes stopgap `lucide-react` par des
  visuels IA en pause (3/35 badges pilotés), reprise à date non fixée.
- **Backlog produit jamais repris** : export `.ics`, Hall of shame,
  classement all-time (nécessite un barème de scoring stable dans le
  temps, ou une neutralisation des changements de barème — pas tranché).
- **Taille du logo de la carte-sélecteur d'équipe** — piste évoquée, jamais
  tranchée.
- **3 abonnements Apple dupliqués** sur `Demo_Amis` (Safari iOS recrée un
  abonnement à chaque tentative) — sans conséquence fonctionnelle, pas
  dédupliqué.
- **Refonte de l'onglet Profil en panneau** (PR #212 mergée 21/10/2026) —
  reste : recette sur téléphone, pastille « badge non vu » (TODO dans
  `SettingsDrawer.tsx`).
- **Accueil : carte « Prochain prono »** (22/10/2026, PR « Accueil : carte
  Prochain prono ») — recette visuelle à faire sur téléphone (375 px) et
  desktop ; « À faire aussi » (bracket, paris à finaliser) à vérifier avec de
  vraies données ; « Résultats de la nuit » volontairement non dépliable, sans
  compteur.
- **Récap envoyé à 13h (Paris) au lieu de 8-10h UTC** (demandé 21/10/2026) —
  objectif : être sûr d'avoir tous les résultats avant l'envoi. Aujourd'hui
  `/api/recaps` tourne à 08:00/09:00/10:00 UTC (`vercel.json`) ; à revoir en
  tenant compte de l'heure d'été/hiver (13h Paris = 11h ou 12h UTC).

- **Politique de stockage `tmp_upload_instagram_recaps`** (migration `20261027125048`, bucket public `instagram-recaps`) — autorise l'upload ANONYME pour les chemins `2026-10-27/%`. Temporaire à l'origine : à vérifier en prod et supprimer si encore active.
- **Upload avatar / logo de ligue et parcours `/rejoindre` en visiteur** (PR #286) — jamais testés à la main.
