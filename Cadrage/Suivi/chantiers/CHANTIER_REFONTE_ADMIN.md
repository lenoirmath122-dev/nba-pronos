# Chantier — Refonte de l'admin en tour de contrôle

Plan global réécrit le 16/12/2026 (session Opus) à partir du plan de Muse
(Drive, `plan-refonte-admin-panier-ballon-claude-code.md`), confronté au code (Lot 0).
Statut (16/12/2026) : Lot 1 dans sa propre PR ; **Lots 2 à 6 codés** (une branche, une PR), non vérifiés à l'écran,
migrations `2026122109*` à pousser après le merge.

## But

Être prévenu quand une décision t'attend, voir en 5 secondes si tout va bien, et ne plus passer par
Claude Code ou Supabase pour les vérifications de routine. Un seul admin, sur téléphone, 40 à 200 joueurs.

## Principes

- **Partir de l'existant** : 7 files dans `/admin/todo`, alertes admin (inscrit, match sans score,
  crédits IA, popup), `sendPushToAdmins`, `/admin/missing`, `/admin/notifications`, rappels automatiques,
  `sync_logs`, `ai_usage_logs`, `funnel_events`. On complète, on ne reconstruit pas.
- **La file est la vérité, la notif est un signal** : les compteurs en direct de `/admin/todo` suffisent
  comme historique ; pas de centre d'alertes.
- **Chiffres bruts avec dénominateur** (`14/36`), comptes test et admins exclus.
- **Pas de nouvelle règle de jeu**, pas de suppression de données, pas d'envoi aux joueurs pendant les tests.

## Définitions

- **Joueurs éligibles** : `users.status = ACTIVE`, `role = PLAYER`, `is_test = false`.
- **Participation à un match** (deux chiffres, la Cup compte les deux) :
  - prono de match : joueurs éligibles avec un `match_predictions` validé / éligibles ;
  - paris perso : joueurs éligibles avec au moins un pari sur ce match / éligibles, plus le nombre de paris.
- **Activé** : notifications actives (au moins un `push_subscriptions`) et a ouvert l'appli
  (`users.last_seen_at`, à créer au Lot 4 ; d'ici là, `tutorial_seen_at` comme approximation, dit à l'écran).
- **Pari à valider** : `bets.status = SUBMITTED` (l'IA n'a pas su le calculer ; raison dans `calculability_diagnosis`).
- **Pari à résoudre** : `VALIDATED`, `is_calculable = false`, match terminé.

## Lots

### Lot 1 — Être prévenu (priorité, avant les paris perso de la Christmas Cup)

- Push admin quand un pari reste `SUBMITTED` après la structuration (`submitBet`, `lib/actions/bets.ts`,
  via `after()`, non bloquant) : « N paris à valider », lien `/admin/validation?betId=…`.
- Push admin quand des paris non calculables deviennent à résoudre (fin de synchro résultats ou
  `results-guard`) : « N paris à résoudre », lien `/admin/resolution`. Anti-répétition : on garde le
  dernier total notifié et on ne prévient que s'il augmente (petite table clé/valeur, migration).
- Champ `tag` dans le payload push (`lib/push/send.ts`) et `sw.js` : une nouvelle notif du même type
  remplace la précédente au lieu de s'empiler.
- (Bouton de notif de test : déplacé au Lot 2.)
- **Fini quand** : un pari non calculable soumis par un compte test produit une notif sur ton téléphone qui
  ouvre le bon pari ; trois paris d'affilée ne laissent qu'une notif.

### Lot 2 — Accueil « Aujourd'hui » et comptes test

- Migration `users.is_test` (`rillettes-49`, `demo_amis` à true) ; exclusion dans les requêtes admin par
  une fonction partagée (pas de condition recopiée).
- `/admin` : bande d'état (vert / orange / rouge) puis 4 cartes, les rubriques actuelles restant dessous :
  1. À traiter : total, plus ancien, bouton « Traiter » ;
  2. Prochain match : heure de Paris, participation prono de match et paris perso (`x/y`), lien vers les absents ;
  3. Inscrits : 24 h et 7 jours, derniers pseudos avec notifs oui/non ;
  4. Santé : une ligne verte, détail seulement si dernière synchro en échec, quota bas ou dépense IA > 80 % du plafond.
- Bouton « M'envoyer une notif de test » sur l'accueil (réutilise l'envoi test de `/admin/notifications`).
- **Fini quand** : l'accueil dit en un coup d'œil s'il y a quelque chose à faire, sans compte test dans les chiffres.

### Lot 3 — Traiter vite sur téléphone

- Validation et résolution : une carte à la fois (raison IA, joueur, match, texte, proposition), passage
  automatique au pari suivant, actions existantes conservées.
- **À trancher avant** : aide de l'IA à la résolution des paris non calculables (piste déjà ouverte dans
  REPRISE). Si oui, la carte de résolution affiche une proposition validée en un clic ; c'est ce qui vide la file.
- **Fini quand** : un pari se traite en moins de 30 secondes sans revenir à la liste.

### Lot 4 — Joueurs

- `/admin/players` : recherche fixe, tri par inscription, filtres (nouveaux 24 h / 7 j, sans notifs,
  jamais ouvert, sans prono au prochain match, inactifs 7 j, test masqués), badges courts.
- Carte : inscription, appareils push, dernier prono, nombre de pronos et de paris perso ; e-mail masqué, révélé au toucher.
- Migration `users.last_seen_at` (mise à jour au plus une fois par jour à l'ouverture de l'appli).
- Fiche joueur : pronos et paris récents, ligues, rappels reçus ; actions sensibles en bas.
- **Fini quand** : retrouver un joueur et savoir s'il est activé prend moins de 10 secondes.

### Lot 5 — Stats et effet des rappels

- Écran Stats (aujourd'hui, 7 j, 30 j, compétition) : inscrits, activés, entonnoir, pronos et paris par jour,
  participation par match, paris auto-validés / manuels / en attente, dépense IA.
- Effet des rappels : pour chaque envoi (`reminder_log`, `admin_broadcast_deliveries`), pronos faits dans
  les 2 h et avant le coup d'envoi.
- Vue Christmas Cup par jour : match, éligibles, pronos de match, paris perso, paris en attente, nouveaux inscrits.
- Sources d'inscription agrégées (`funnel_events` : `account_created` relié aux UTM du même visiteur),
  jamais par joueur (choix de confidentialité maintenu).

### Lot 6 — Finitions

Santé système lisible (échecs séparés des succès), historique admin en libellés humains, ligues vides ou de
test repérées (fermeture avec aperçu et confirmation), popups des anciennes compétitions archivées,
navigation basse mobile si le besoin se confirme après les lots 2 à 5.

## Écarté

Centre d'alertes avec lu/résolu, heures calmes, résumé quotidien, seuils réglables sans code, alertes de
participation (doublon des rappels automatiques), source par joueur, rôles, CRM, BI, appli admin native.

## Décisions (16/12/2026)

1. Lot 1 seul, PR à part, lancé tout de suite (la Cup démarre le 17/12). Le bouton de notif de test
   passe au Lot 2 (le Lot 1 ne touche pas l'accueil admin). Migration Lot 1 : `20261220090000_*`.
2. Lots 2 à 6 : une seule session Sonnet autonome, une branche, un commit par lot, une PR.
   Migrations à partir de `20261221090000_*`. Ne touche pas aux fichiers du Lot 1.
3. Lot 3 : **pas** d'aide de l'IA à la résolution (chantier à part) ; seulement le traitement rapide.
4. Lot 4 : `users.last_seen_at` validé.
5. Fusion : Claude merge chaque PR dès que la CI est verte (accord du 16/12/2026), puis
   `npx supabase db push --remote` et `migration list`.

## Choix faits en route (lots 2 à 6)

- Les files « à traiter » comptent aussi les paris des comptes de test (ce sont de vraies tâches) ; les chiffres
  de participation et de joueurs les excluent, admins compris (« Qui manque à l'appel » aussi).
- Santé de l'accueil : dernière synchro de chaque type sur 7 jours, quota lu le jour même, dépense IA > 80 %.
- Prochain match = le premier à venir ; la participation ignore les paris brouillons, refusés et annulés.
- File de validation : une carte, plus de pagination ; les auto-validés sont repliés dessous.
- Joueurs : les filtres se cumulent et ne portent que sur les joueurs actifs (la recherche seule porte sur tous).
  « Jamais ouvert » = ni visite enregistrée, ni tutoriel vu, ni action (estimation). « Inactif 7 j » = ni visite
  ni prono depuis 7 jours.
- `users.last_seen_at` est écrit à l'ouverture de l'appli (chargement complet), une fois par jour. Comme les
  autres colonnes de `users`, un joueur connecté peut la lire ; un visiteur anonyme non.
- Actions sensibles (rôle, activation) : déplacées sur la fiche `/admin/players/[userId]`.
- Stats : « compétition » part de la création de la compétition active ; entonnoir et sources sont par
  navigateur, comptes de test non retirables. Effet des rappels : un envoi automatique = un type et un jour.
- Ligues : fermeture = `leagues.closed_at` + refus des nouvelles inscriptions ; rien n'est supprimé, les membres
  actuels (comptes de test) la voient encore.
- Popups des anciennes compétitions : liste repliée en lecture seule sur `/admin/popup`.
- Navigation basse mobile : **non faite**, le besoin n'est pas confirmé (à juger après usage des lots 2 à 5).
- Avant `db push` : les nouveaux écrans s'affichent, mais les chiffres qui dépendent de `is_test` restent à zéro.

