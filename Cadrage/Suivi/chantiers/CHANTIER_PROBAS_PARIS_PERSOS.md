# Cadrage : fiabiliser les probabilités des paris persos

> Projet `nba-pronos` (Panier Ballon). Analyse du 28/12/2026, sur le commit `989ac79` et la base de production lue en lecture seule.
> Emplacement conseillé : `Cadrage/Suivi/chantiers/CHANTIER_PROBAS_PARIS_PERSOS.md`.
> Les 17 points et les règles métier du §3 sont validés par Mathieu. Les pistes techniques sont des propositions : vérifie-les dans le code avant de les suivre.

## 1. Comment travailler

Mathieu veut **une seule validation au début**, puis revenir **à la fin**. Tu travailles en autonomie complète entre les deux.

### Étape A : vérifier, sans rien modifier

Contrôle que tu peux tout faire seul. Teste réellement chaque accès, avec des commandes sans effet, au lieu de le supposer.

| Besoin | À vérifier |
|---|---|
| GitHub | pousser une branche, ouvrir et fusionner une PR, lancer un workflow |
| Supabase | lire la production, appliquer une migration (`npx supabase db push --remote`), utiliser le projet `nba-pronos-test` |
| Google Cloud | lire et écrire `gs://nba-pronos-stats-2026-models-backup`, déployer `nba-pronos-stats` par `deploy-stats-service.yml` |
| Modèles | présence de `Cadrage/Stats/models/`, sinon restauration depuis la sauvegarde |
| Données d'entraînement | présence et fraîcheur de `Cadrage/Stats/data/nba.db`, sinon reconstruction (plusieurs heures, voir `REPRODUCTIBILITE.md`) |
| Vercel | suivre un déploiement et lire ses journaux |
| VM `nba-refresh` | seulement si ton plan la modifie |
| Clé Anthropic | nécessaire pour tester les prompts en vrai ; indique le coût estimé |
| Permissions de Claude Code | aucune commande prévue ne doit s'arrêter sur une demande d'autorisation |

### Étape B : expliquer, puis attendre l'accord

Envoie **un seul message**, en français simple, avec :

1. **Le verdict d'autonomie, en première ligne** : « Je peux tout faire seul » ou « Je ne peux pas tout faire seul ».
2. Si quelque chose bloque : quoi, pourquoi, et l'action exacte attendue de Mathieu. Tout doit être demandé maintenant, pas en cours de route.
3. Ce que tu vas faire, lot par lot, et ce que les joueurs verront changer.
4. La liste complète des actions en production : fusions, migrations, déploiements, envoi de modèles, dépenses IA.
5. Les risques, et comment revenir en arrière.
6. Tes désaccords avec ce cadrage, et tes questions, avec une réponse conseillée pour chacune.

**N'écris aucun code et ne modifie rien avant un accord explicite.** Cet accord vaut pour les actions listées au point 4, et seulement pour elles.

### Étape C : exécuter sans interruption

- `Cadrage/Suivi/README.md` demande une étape par conversation. Mathieu y déroge pour ce chantier : enchaîne les lots.
- Une branche et une PR par lot, dans l'ordre du §4. Tests, lint et build au vert avant chaque fusion.
- Choix mineur : tranche, note-le, continue.
- Lot bloqué : laisse la production dans son état précédent, note la cause, passe aux lots qui n'en dépendent pas.
- Ne contourne jamais une protection et n'élargis pas tes droits. Une action de production absente de la liste validée n'est pas faite : elle va dans le bilan final.
- Mets à jour le suivi du projet selon son `README.md`.

### Étape D : bilan final

Un message court : fait / non fait et pourquoi, chiffres avant et après, liens des PR, ce que Mathieu doit vérifier, comment revenir en arrière.

## 2. Constats de départ

Base : 520 paris, dont 469 des trois vraies compétitions (NBA Cup 2026, Saison régulière - Semaine 6, Christmas Cup). 406 sur 469 sont calculables (87 %).

**Fiabilité globale** : 423 paris résolus, 41,8 % prédit contre 42,6 % réel. Ce bon total cache des erreurs qui se compensent.

| Constat | Mesure |
|---|---|
| Paris au codage strictement identique, sur un même match | 13 groupes, dont 4 avec des probas différentes |
| Paris sur un joueur (simples ou combos) perdus car il n'a pas joué | 34 sur 301 (11 %) |
| Points d'un joueur, quand il a joué | 40,8 % prédit, 57,8 % réel (102 paris, 73 couples joueur-match) |
| Rebonds d'un joueur, quand il a joué | 41,2 % prédit, 27,3 % réel (22 paris, échantillon faible) |
| « 10 joueurs à 10 points ou plus » (Boston - San Antonio) | 94 % prédit ; 64,2 % des matchs sur 3 saisons |

Les paris de joueurs se concentrent sur quelques stars : ces écarts sont des signaux, pas des preuves. D'où le point 12.

## 3. Règles métier validées

- **R1.** « +N » et « N » sans autre précision veulent dire « N ou plus ». « Plus de N » reste strict. « Exactement N » doit être écrit en toutes lettres.
- **R2.** La proba affichée à la soumission est provisoire. Elle est recalculée au coup d'envoi, et **ce second calcul fixe la difficulté et les points définitifs**.
- **R3.** Au coup d'envoi, tous les paris identiques d'un même match ont la même proba.
- **R4.** Si le recalcul échoue, la proba figée à la soumission est conservée.
- **R5.** Une difficulté fixée ou corrigée par un admin n'est jamais modifiée.
- **R6.** Un pari sur un joueur absent reste perdu, y compris un pari « moins de N ».
- **R7.** Les paris déjà résolus ne sont ni recalculés ni renotés. Les paris déjà soumis gardent leur interprétation, mais ont droit au recalcul du coup d'envoi.
- **R8.** « Mener à chaque quart » = être devant au score cumulé à la fin de chacun des 4 quarts. « Gagner / remporter chaque quart » = marquer plus que l'adversaire dans chacun.

## 4. Travaux

### Lot 1 : cohérence

**1. Lecture des stats d'équipe.** `Cadrage/Stats/service/supabase_context.py`

- Cause : `fetch_all_rows()` pagine avec `.range()` sans `.order()`. PostgreSQL change de plan selon l'offset : index sur `(team_id, game_date)` pour la première page, ordre physique pour les dernières. Les pages se recouvrent.
- Preuve, en rejouant les 6 pages de Boston en SQL : 5 549 lignes lues, 4 825 distinctes, 58 matchs absents sur 523, 95 totaux faux, 10 derniers matchs comptés double (262 points au lieu de 131).
- C'est très probablement l'origine de `CONSISTENCY_CHECK_NOTE`. Cas réel : Boston - Miami, +220 points, 74,6 % le 24/12 puis 60,4 % le 25/12, sans match joué entre les deux.
- À faire : un ordre total et unique sur **toutes** les lectures paginées (par exemple `game_id, player_id` pour les box scores), y compris dans `refresh_daily.py` et les scripts `backfill_*`. Ajouter un contrôle des doublons.
- Garder la double vérification tant que la stabilité n'est pas démontrée. Mettre ensuite la note à jour.
- Fini quand : un test avec des pages qui se recouvrent échoue sur l'ancien code et passe sur le nouveau, et 50 appels identiques à `/predict-total-points` donnent la même valeur.

**2. Règle « +N » et « N ».** `lib/ai/structure*.ts`, `lib/ai/inclusiveThreshold.ts`

- Constats : « +220pts » devient > 219 mais « +230pts » devient > 230. « Embiid prend 10 rebonds » est lu « exactement 10 » (11 %), alors que « MEM Prennent 40 rebonds » est lu « au moins 40 ». « Donovan Clingan , 10 rebonds » est lu « plus de 10 ».
- À faire : une consigne unique, partagée par tous les schémas, et un contrôle en code après l'IA pour les formes sans ambiguïté. Attention à « + de N », qui veut dire « plus de N ».
- Exceptions : un nombre de quarts reste exact quand le texte dit « uniquement », « seulement » ou « N sur 4 ». « Il gagne 3 quarts » suit R1.
- Adapter la page `/regles` et l'aide à la saisie.

**3. Recalcul au coup d'envoi.**

- Déclencheur conseillé : le passage d'un match à `IN_PROGRESS`, déjà poussé toutes les 2 minutes par la VM vers `/api/sync/results-nba`. Prévoir un rattrapage si ce passage est manqué, toujours **avant** la résolution du pari. Le recalcul ne doit ni ralentir ni faire échouer la mise à jour des scores.
- **Aucun appel à l'IA** : repartir des champs `structured_*` déjà en base.
- Un seul calcul par pari distinct, appliqué à tous les paris identiques. La clé de regroupement doit ignorer l'ordre des conditions et des joueurs.
- `build_context()` (joueur) et l'historique d'équipe ne filtrent pas sur la date du match. Ajouter cette borne, pour qu'un rattrapage tardif n'utilise jamais le résultat du match lui-même.
- Écriture par une fonction SQL dédiée, réservée au rôle de service, idempotente. `update_bet_structuration` n'accepte que les paris `SUBMITTED` et exige un utilisateur connecté : ne pas l'assouplir. Vérifier le trigger `enforce_bet_transitions`.
- Conserver la proba initiale, la proba finale et leurs dates. Colonnes non modifiables par le joueur.
- Paris de série : même principe, au coup d'envoi du premier match de la série.
- Fini quand : des tests couvrent paris identiques, échec du service, difficulté admin, double exécution, match reporté, pari modifié juste avant le début.

**4. Affichage.** « Calculée le… » sur chaque pari, avec une mention claire : points provisoires avant le match, définitifs ensuite. Expliquer dans `/regles` que les points peuvent changer au coup d'envoi.

### Lot 2 : aiguillage

**5. Faux « OU ».** `COMBO_NESTED_OR_KEYWORD_REGEX` dans `lib/ai/structureAndScoreBet.ts` prend « ou plus » et « ou moins » pour une alternative. Les ignorer.
- Doivent devenir des combos simples : « Murray réalise 6 passes ou plus et Green 5 passes ou plus », et « Lamelo réalise 5 passes ou plus, Hartenstein réalise 3 passes ou plus, Shai marque 20 points ou plus et Stirtz réalise moins de 15 de points/rebonds/passes ».
- Ne doit pas changer : « triple-double avec au moins 40 points et au moins 20 rebonds ou passes ».

**6. Paris déjà calculables mais refusés.**
- Part des points : « Tatum marque au moins 1 quart des points de son équipe », « Doncic marque au moins un tiers des points de son équipe ». Le duel avec multiplicateur le fait déjà pour « Victors met plus d'un quart des points de son équipe ». Attention : « quart » n'est pas ici un quart-temps, et le joueur fait partie du total de l'équipe, donc les deux côtés ne sont pas indépendants.
- « Flagg et Wembanyama cumulent minimum 8 stocks » : stocks = interceptions + contres.
- « Les Lac prennent 35 rebonds » : rebonds d'équipe.

**7. « Mener à chaque quart ».** Appliquer R8. Le code confond aujourd'hui les deux sens : même idée notée 4 à 7 % par calcul et 33 % par estimation IA. Le calcul lui-même est le point 16. « Mener tout le match » reste hors périmètre.

**8. Paris compris mais sans proba** (`STATS_NO_PREDICTION`). Trouver la cause de chacun et corriger :
- « Shannon Jr joue au moins 20 minutes »
- « Dallas fini avec un meilleur 3PT% que San Antonio »
- « Les deux équipes mettent plus de 100 points »
- « Les Lakers mènent à la mi-temps » et « Les Lakers mènent à chaque quart temps »
- « Wenbenyama meilleur marqueur du match »

Certains ont pu être corrigés depuis : le vérifier d'abord.

### Lot 3 : fiabilité

**9. Absences et sous-estimation des points, livrées ensemble.** Corriger un seul des deux déséquilibrerait le total.
- Absence : le projet n'a pas de source de blessures. Estimer P(joue) à partir de la part des matchs récents de l'équipe que le joueur a disputés. Puis P(gagné) = P(joue) × P(gagné s'il joue), pour « plus de » comme pour « moins de » (R6). Vérifier que la résolution applique bien cette règle.
- Combos, duels, comptages et « meilleur marqueur » doivent utiliser la même logique, sans compter deux fois l'absence d'un joueur.
- Points : chercher la cause avant de corriger (historique court, minutes, dispersion sur 10 matchs, début de saison). Pas de coefficient ajusté sur les seuls 102 paris.

**10. Demi-point.** Pour une stat entière traitée par loi normale, avec un seuil entier :
- P(X > N) se calcule à N + 0,5, et P(X < N) à N − 0,5.
- « Moins de N » n'est donc pas le complément de « plus de N » : il manque le cas N. Le code fait `1 - proba` presque partout, y compris pour les stats en loi de Poisson. À corriger aussi.
- Ne pas toucher aux minutes, aux pourcentages, ni aux seuils déjà en demi.
- S'applique aux joueurs, équipes, totaux, périodes, sommes et écarts.
- Sur un modèle simplifié (moyenne et écart-type des 10 derniers matchs, 3 saisons), la correction réduit l'erreur sur points, rebonds et passes, à tous les seuils testés. À confirmer avec les vrais modèles.

**11. Comptages de joueurs.** Surestimés : le calcul suppose que les 15 joueurs du groupe jouent tous et sont indépendants. Intégrer P(joue) et la dépendance entre coéquipiers, puis vérifier sur l'historique.

**12. Test obligatoire avant mise en ligne**, pour les points 9 à 11 et tout modèle nouveau.
- Rejouer les saisons passées avec les seules données connues avant chaque match. Évaluer sur des matchs absents de l'entraînement.
- Mesurer le score de Brier et l'écart prédit / réel, par type de stat et par tranche de proba.
- Livrer seulement si le Brier baisse et si aucune stat importante ne se dégrade nettement. Sinon, ne pas livrer et l'expliquer.
- Conserver le script et ses résultats dans le dépôt.

### Lot 4 : nouveaux paris

Chaque type demande : lecture du texte, calcul, stockage, **résolution automatique**, libellé, tests. Composer les modèles existants d'abord ; n'entraîner un modèle que si le test du point 12 le justifie.

**13. Stats d'équipe** : paniers réussis, lancers francs réussis et tentés, tirs à 3 points tentés, % à 2 points. Exemples : « Les Lakers mettent plus de 40 paniers », « Boston tente au moins 30 tirs à 3 points », « Portland tire plus de lancers francs que Memphis ».

**14. Points d'une équipe par quart ou mi-temps.** Exemples : « SAS marque plus de 50 pts à la mi-temps », « Detroit marque plus de 30pts dans le dernier quart temps », « Warriors marque minimum 27pts par quart temps ».

**15. Banc contre banc, 5 majeur contre 5 majeur**, avec multiplicateur possible. Exemples : « Le banc des Suns marque plus que le banc du Jazz », « Le 5 majeur des Knicks marque plus de 2 fois plus que celui des Pistons ».

**16. Être devant à la fin de chaque quart** (R8). Les scores cumulés d'un quart à l'autre sont liés : ne pas multiplier des probas indépendantes. Résolution par `matches.quarter_scores`.

**17. Total de points pair ou impair.** Égalité impossible en fin de match ; se caler sur la fréquence historique.

**Repères historiques pour contrôler les ordres de grandeur :**

| Événement | Fréquence |
|---|---|
| Une équipe gagne les 4 quarts | 4,6 % |
| Une équipe est devant à la fin de chaque quart | 24,9 % |
| Une équipe gagne exactement 3 quarts / exactement 2 | 22,0 % / 39,4 % |
| Une équipe marque 27 points ou plus dans chaque quart | 14,0 % |
| Une équipe marque plus de 30 points au 4e quart | 29,6 % |
| Total du match pair | 48,8 % |

Quarts : 8 872 équipes-matchs de 2023-24 à 2026-27. Parité : 3 119 matchs de 2024-25 à 2026-27.

## 5. Hors périmètre

MVP ou homme du match, blessures, dunks, spectateurs, paris vagues : ils restent à l'admin. Pas de changement du barème ni des seuils de difficulté (`difficultyTiers.ts`) : mesurer l'effet des lots et le signaler dans le bilan.

## 6. Précautions

- Le dépôt GitHub est **public** : aucun secret, pseudo, e-mail ou identifiant de joueur dans le code, les tests, les journaux ou les PR.
- Des compétitions peuvent être en cours. Pas de déploiement pendant des matchs, ni pendant l'import de la VM (12 h et 16 h, heure de Paris).
- Fusionner n'applique pas les migrations et ne redéploie pas le service de stats. Ordre : migration compatible avec l'ancien code, puis service, puis application.
- Après un entraînement, synchroniser les modèles vers la sauvegarde **avant** de déployer. Garder une copie de la version précédente pour pouvoir revenir en arrière.
- Tester l'écriture sur `nba-pronos-test`, jamais sur les paris réels.
- Après chaque déploiement, contrôler `/health`, les modèles chargés et quelques probas connues.
- Vitest lancé depuis la racine ramasse `.claude/worktrees/**` : ajouter `--exclude ".claude/**"`.

## 7. Terminé quand

- [ ] Les 17 points sont livrés, ou leur non-livraison est expliquée et chiffrée.
- [ ] Des appels identiques donnent la même proba.
- [ ] Deux paris identiques ont la même proba et les mêmes points au coup d'envoi, hors décision d'un admin.
- [ ] Chaque exemple cité ici est couvert par un test.
- [ ] Un vrai coup d'envoi a été observé en production. Si aucun match n'a encore eu lieu, le dire dans le bilan et donner la requête de contrôle.
- [ ] Le suivi du projet est à jour et le bilan final est envoyé.

---

## Bilan (28/12/2026)

17 points livrés et en production : lot 1 (#396), lot 2 (#397), lot 3 (#398), lot 4 (#399). Une migration (`20261228190000_bet_tipoff_proba.sql`), 4 déploiements du service, aucun modèle réentraîné (un modèle neuf ne gagnait que 1 à 4 %).

| Mesure | Avant | Après |
|---|---|---|
| Appels identiques | jusqu'à 5 valeurs sur 12 | 1 seule |
| Brier, 150 vrais paris joueurs résolus | 0,220 | 0,202 |
| Brier « le joueur joue-t-il » (matchs jamais vus) | 0,147 | 0,080 |
| Brier duel de joueurs | 0,240 | 0,186 |
| Brier « N joueurs à 10 points ou plus » | 0,400 | 0,190 |

Incident : vers 20 h 35, le 3e déploiement a mis tous les calculs en erreur pendant environ 3 minutes (clé Supabase finissant par un retour à la ligne). Retour arrière immédiat, corrigé et vérifié avant le 4e déploiement.

**Reste à observer** : un vrai coup d'envoi (premier le 31/12 à 19 h, Paris). Requête de contrôle :

```sql
select m.scheduled_at, b.status, b.initial_proba, b.final_proba, b.final_proba_at,
       b.initial_difficulty, b.validated_difficulty
from bets b join matches m on m.id = b.match_id
where m.scheduled_at between '2026-12-31' and now()
  and b.is_calculable and b.calculated_proba is not null
order by m.scheduled_at;
```

Attendu : `final_proba` et `final_proba_at` remplies, sauf pari validé ou corrigé par un admin, ou recalcul impossible (la proba de soumission est alors gardée).
