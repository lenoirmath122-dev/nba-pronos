# Chantier — Créer une compétition de A à Z dans l'admin

> Demande du 23/12/2026. Découpage accepté par l'utilisateur, **plan validé le 23/12/2026.**
> Le barème, les formats inédits (type Combo de Noël) et les règlements avec lots restent dans le code.
> Mêmes règles que `CHANTIER_HABILLAGE_SEMAINES.md` : site de test seulement, rien en production, jamais `main`.

## 1. Ce qui distingue les trois types (relevé dans le code)

| | Match du jour (`DAILY_MATCH`) | NBA Cup (`NBA_CUP`) | Playoffs (`PLAYOFFS`) |
|---|---|---|---|
| Matchs | Choisis ou tirés, 1 à 20 par soir | 7 matchs : 4 quarts, 2 demies, 1 finale | 15 séries de 7 matchs au plus |
| À saisir | Dates + matchs | 4 affiches (8 équipes) | 8 affiches (16 équipes, Est / Ouest) |
| Quand on le sait | Dès que le calendrier NBA est publié | Fin des groupes, peu avant les quarts | Fin du play-in, très peu avant le 1er tour |
| Matchs suivants | Rien n'arrive tout seul | Demies et finale créées par la synchro | Matchs et tours créés par la synchro |
| Bracket | Non | Vainqueurs | Vainqueurs + score de série |
| Échéance du bracket | Sans objet | 1er match des quarts, calculée | 1er match du 1er tour, calculée |
| Prono de match | 10 pts + bonus d'écart | Idem | Idem |
| Prono perso | 1 par match, 3 à 15 pts | 1 par match, 5 à 25 pts | 3 par série + 1 sur la série, 5 à 25 pts |
| Apparition des matchs | Fenêtre glissante, 10 h Paris | Avec le tour | Avec la synchro (4 jours d'avance) |
| Annonces | Popup et lancement écrits pour Noël | Popup bracket + règlement des lots | Rappel bracket seulement, pas de popup |
| Semaines à thème | Oui, cas principal | Peu utile (une dizaine de jours) | Oui (environ deux mois) |

### En dur aujourd'hui
- Match du jour : `lib/dailyMatch/draw.ts` (premier et dernier jour, jours sans match, début du tirage auto), `lib/dates/paris.ts` (`DAILY_FIRST_PUBLISH_DAY`, `DAILY_WINDOW_DAYS`).
- NBA Cup : `lib/competitions/cupWindows.ts` (jours officiels 2026 par tour), `components/play/LiveTicker.tsx` (`NBA_CUP_CHALLENGE_DATE`), `nbaCupPrize.ts`, `/reglement-nba-cup`, détection des quarts (04-05/12).
- Lancement : `lib/reminders/launchReminder.ts`, `lib/push/launchMessage.ts`, `launchEmail`, cron du 17/12 dans `vercel.json`. Popup : `lib/xmasCupPopup`, `lib/nbaCupPopup`. Règles : `app/regles/page.tsx`.
- Combo de Noël : lié à la seule journée `20261225` ; il ne se déclenchera pas ailleurs.

## 2. Décision d'architecture : le brouillon vit à part
`competitions` et `matches` sont lisibles par tous, et la compétition active est lue à environ 80 endroits. Donc **pas de statut « brouillon » dans `competitions`**.
- Table `competition_drafts` : `id`, `type`, `name`, `payload jsonb` (étapes), `created_by`, dates. Lecture et écriture : admins seulement.
- « Lancer » appelle UNE fonction SQL (transaction unique) qui revérifie les droits et le contenu, puis crée compétition, code, séries, matchs, correspondances et semaines. En cas d'erreur, rien n'est écrit. Remplace les écritures successives de `createCompetition`, qui peuvent laisser une compétition à moitié créée.
- La règle « une seule compétition active » reste : le lancement est refusé tant que la précédente n'est pas clôturée.
- Réglages nouveaux sur `competitions` : `tagline`, `starts_on`, `ends_on`, `off_days`, `publish_from`, `publish_window_days`, `round_windows` (Cup), `draw_mode` (MANUAL / RANDOM). Vides = comportement actuel, pour ne rien changer aux compétitions existantes.

## 3. Le parcours s'adapte au type

| Étape | Match du jour | NBA Cup | Playoffs |
|---|---|---|---|
| 1. Identité | nom, phrase, thème, classement hebdo | idem | idem |
| 2. Calendrier | début, fin, jours sans match, apparition | jours officiels de chaque tour | début prévu |
| 3. Matchs | calendrier NBA à cocher par soir, « tous », ou tirage | 4 quarts, bouton de détection | 8 affiches ; « à déterminer » permis en brouillon |
| 4. Semaines | proposées, éditeur existant | masquées par défaut | proposées |
| 5. Annonces (lot C) | lancement, popup, règles | popup bracket, règles | popup bracket (à créer), règles |
| 6. Vérifier et lancer | liste des manques, aperçu, lancement | idem | idem |

- Bloquant au lancement : nom, dates cohérentes, au moins un match (Match du jour), toutes les affiches connues (Cup, Playoffs), aucune équipe en double, aucun match déjà commencé, aucune autre compétition active.
- Simple avertissement : soir sans match, semaine sans thème, semaine incomplète en début ou fin.
- Au lancement, relire les horaires NBA : un match a pu bouger depuis le brouillon.
- Après le lancement : nom, phrase, semaines et matchs FUTURS sans prono restent modifiables. Type, matchs déjà pronostiqués et matchs commencés : figés.

## 4. Lots
**A — Réglages en base.** Migration des colonnes ; `draw.ts`, `paris.ts`, `cupWindows.ts` et leurs appels lisent la compétition au lieu des constantes. Aucun changement visible. Tests : la Christmas Cup garde exactement ses dates et ses matchs visibles. Attention : `dailyPublishDay` est appelé à plusieurs endroits et par `scripts/*.mjs` ; `revalidate` des caches.

**B — Brouillon et parcours.** `competition_drafts`, fonction de lancement, écrans `/admin/competitions/brouillons/[id]` (étapes 1 à 4 et 6), choix des matchs. Calendrier NBA chargé semaine par semaine puis gardé dans le brouillon : 1 requête Highlightly par jour affiché, arrêt sous `CRON_MIN_REMAINING`. L'éditeur de semaines accepte un brouillon. L'ancien formulaire est retiré quand les trois types passent par le parcours.

**C — Annonces, textes, duplication.** Popup et message de lancement génériques (textes préremplis par type, modifiables), présentation dans `/regles`, date de lancement en base et cron quotidien au lieu du 17/12. Dupliquer : reprend les réglages et les textes, jamais les dates, matchs, pronos ou points.

Relecture `reviewer` (opus) obligatoire sur A et B avant toute migration de la base de test.

## 5. Risques
- Fuite d'un brouillon côté joueurs : évitée par la table à part ; test avec un compte joueur et un visiteur.
- Un match NBA n'est rattaché qu'à une seule compétition (`entity_mappings`) : le signaler dans le choix des matchs.
- Playoffs : affiches complètes connues très tard. Tout le reste doit être prêt d'avance, pour n'avoir que les dernières équipes à choisir.
- Synchro des horaires : seulement pour la compétition active et 4 jours d'avance.

## 6. Critère de fin
Sur le site de test, l'utilisateur crée seul une compétition de chaque type, la reprend le lendemain, la lance, puis un joueur pronostique. Un brouillon n'apparaît nulle part côté joueur. Les parcours et points de la compétition en cours sont inchangés.

## 7. Souplesse réelle par type (vérifiée dans le code le 23/12/2026)
Plan validé par l'utilisateur le 23/12/2026. Il a demandé cette précision avant tout code.

**Commun.** Nom, phrase, thème, classement hebdo (possible sur les trois types), semaines du lundi au lundi (nom 40 caractères, question 90, 1 à 3 équipes), textes. Fixes : une seule compétition active, 10 pts + bonus d'écart, 30 franchises seulement (pas de All-Star Game).

**Match du jour.** Le plus souple : d'un soir à toute la saison, 1 à 20 matchs par soir, jours sautés, toute affiche entre franchises, playoffs compris.
- Un match déjà rattaché à une compétition passée est écarté par `filterCandidates` (`mappedMatchRefs`).
- `runDailyDraw` saute un jour qui a déjà un match : AJOUTER un match à un soir existant est à écrire au lot B, comme la sélection de plusieurs matchs (`picks` n'en accepte qu'un par jour).
- Passage de 1 à plusieurs matchs : vider `team1_id` / `team2_id` de la série.

**NBA Cup.** 8 équipes, 4 quarts, 2 demies, 1 finale. Réglables : affiches, jours par tour, textes. Fixes : nombre d'équipes et de tours, échéance du bracket (premier match), barème.

**Playoffs.** 16 équipes, 8 affiches Est / Ouest, 4 tours, au meilleur des 7. Réglables : affiches, habillage, textes. Fixes : arbre, échéance (premier match), barème, 3 pronos perso par série + 1 sur la série.

### Options (arbitrées le 23/12/2026 : 1 et 2 incluses au lot B, 3 et 4 plus tard)
1. Filtre par équipe et « prendre tous ses matchs » dans le choix des matchs (lot B, peu de risque) : recommandé.
2. Pronos perso activables ou non par compétition (lot B ; garde à mettre aussi dans `save_bet` et la politique `bets_insert`).
3. Soirée combo sur n'importe quel soir à plusieurs matchs, au lieu du seul 25/12 (chantier à part : touche les points).
4. Playoffs lancés à partir d'un tour plus tardif (chantier à part : arbre, affiches connues, barème). Repli sans code : Match du jour sur les matchs de playoffs.

## 8. Matchs choisis d'après les équipes de la semaine (lot B, Match du jour)
- Pour le Match du jour, l'étape Semaines passe AVANT l'étape Matchs : les équipes de la semaine servent à préremplir.
- Réglage par compétition, modifiable semaine par semaine : à la main / équipes de la semaine / tirage au hasard.
- « Équipes de la semaine » coche tous les matchs où joue au moins une des 1 à 3 équipes. Un match entre deux d'entre elles compte une fois. Option : un seul match par soir (priorité au duel entre équipes de la semaine, sinon tirage entre leurs matchs).
- Soir où aucune ne joue : laissé vide par défaut, ou un match tiré au hasard (au choix).
- C'est une proposition : l'admin voit la liste, ajoute ou retire, puis confirme. Rien n'est publié sans son accord.
- Changer les équipes d'une semaine propose de recalculer, sans écraser les choix faits à la main ni toucher un match déjà publié ou pronostiqué.
- Rattacher un match à sa semaine avec la fonction de semaine existante : la nuit du dimanche au lundi appartient à la semaine qui se termine.

## 9. État du lot A (23/12/2026) : en ligne sur le site de test
- Migration `20261224110000_competition_settings.sql` appliquée à la base de TEST seulement. Réglages : `lib/competitions/settings.ts` (résolution) et `readSettings.ts` (lecture). Début et fin vont ensemble (CHECK).
- `draw_mode` vide ou `MANUAL` = pas de tirage automatique. `tagline` : colonne seule, pas encore affichée.
- Une lecture en échec masque ou refuse, ne publie jamais.
- Contrôles : Vitest 2109 passés, 3 ignorés ; types, lint (0 erreur), build. Relecture `reviewer` (opus) : rien de bloquant.
- En ligne : Jouer et Résultats (joueur) sans erreur ; essai d'un Match du jour à règle personnalisée (un jour visible, un masqué) ; `test:reset` passe avec les nouvelles colonnes.
- **Pas vérifié en ligne : les pages admin** (2FA à activer après chaque remise à zéro ; l'auto mode a refusé que Claude l'active). À regarder : Compétitions et Résultats.

### À la mise en ligne (avec accord)
Migration à appliquer à la base officielle (avant ou après le code, les deux marchent).

## 10. État du lot B (23/12/2026) : en ligne sur le site de test
- Migrations `20261225090000_competition_drafts.sql` et `20261225091000_competition_drafts_game_number.sql` appliquées à la base de TEST seulement. Rien en production. À la mise en ligne (avec accord) : les appliquer AVANT le code.
- Parcours : `/admin/competitions/brouillons/[id]`, modification après lancement `/admin/competitions/modifier`. Règles : `lib/drafts/*`. Ancien formulaire retiré. Les deux défauts du lot A (invité, formulaire de pari) sont corrigés.
- Contrôles locaux (avant les derniers correctifs SQL et CSS) : Vitest 2131 passés, 3 ignorés ; types ; lint 0 erreur ; build. Relecture `reviewer` (opus) : 9 défauts, tous corrigés.
- En ligne (375 px) : brouillons des trois types repris après rechargement ; lancements réels Match du jour, NBA Cup, Playoffs, Match du jour sans prono perso ; lancement refusé sans rien écrire ; soir ajouté, match retiré ; prono joueur validé ; aucun texte de prono perso quand coupé (joueur et sans compte) ; brouillons illisibles et fonctions refusées pour joueur et anonyme (API comprise) ; pages admin Compétitions et Résultats ; `test:reset`.
- Trouvé en ligne et corrigé : ajout d'un soir après lancement en échec (`game_number` nul) ; grands vides sous les champs.

### Écarts au plan
- La politique `bets_insert` n'existe plus (20261119120000) : garde par déclencheur d'insertion.
- Calendrier simulé sur le site de test (branche `test-utilisateurs` seulement) : aucun appel Highlightly.
- Premiers matchs visibles avant leur choix : avertissement, pas un refus.

### Restes connus
- `save_bet` appelé directement en RPC sur un match pas encore publié : pas de garde SQL.
- Ni les actions ni les fonctions SQL n'exigent la 2FA (comme le reste du projet).
- Non vérifié en ligne : vrai calendrier Highlightly (quota, horaires changés), détection réussie des quarts (calendrier simulé à 3 matchs ce soir-là), choix « équipes de la semaine », grand écran.

### Captures (375 px)
Dossier `creation-competition/` : 1-identite, 2-calendrier, 3-semaines, 4-matchs, 5-verifier, 6-nba-cup-matchs, 7-playoffs-matchs, 8-modifier-apres-lancement, 9-jouer-sans-prono-perso (2 à 9 prises avant le correctif des vides).

## 11. Lot C (lot 3) : annonces et duplication — fait le 23/12/2026

Sur `feat/maj-apres-xmas` (non poussée) et `test-utilisateurs` (en ligne sur le site de test). Rien en production.

Fait : étape « Annonces » (popup, message de lancement, présentation dans `/regles`, aperçu), modifiables après le lancement sauf message déjà envoyé ; popup générique (les popups NBA Cup et Xmas se taisent si la compétition a sa ligne d'annonces) ; envoi quotidien lu en base (`competition_launch_log`, un envoi par joueur) ; duplication d'un brouillon ou d'une compétition passée ; garde SQL sur les matchs non publiés ; accords ; `NBA_CUP_CHALLENGE_DATE` supprimée. Relecture `reviewer` (opus) : migration validée, 4 défauts d'envoi corrigés.

Vérifié sur le site de test (375 px et grand écran) : un lancement de chaque type ; popup joueur et visiteur ; règles ; envoi déclenché deux fois, reçu une fois (boîte de test, `example.com`), préférence e-mail respectée ; brouillons et annonces refusés au joueur et au visiteur en base ; match non publié refusé (prono et pari perso) ; duplication ; « équipes de la semaine » avec 3 équipes ; détection des quarts. Base remise à zéro (double authentification du compte admin de test effacée).

Écarts :
- L'envoi part au passage de 8h UTC : 9h en hiver, 10h en été. La date du jour est refusée après 8h15 UTC.
- Branche de test seulement : `/api/test-env/launch` (les tâches planifiées y sont fermées) et calendrier simulé ajusté (soirs à 4 matchs : 2 par conférence).

Contrôles après les derniers correctifs : Vitest 2153 réussis (3 ignorés), types sans erreur, lint 0 erreur, build réussi.

Une remise à zéro a donné une empreinte différente (`9465a300e261cd79`) juste après un test ; relancée, elle a redonné `29d969998fd38c26`. Cause non cherchée.

Non testé : vrai envoi Resend et push réel, passage par le cron de Vercel, Combo de Noël, annulation complète d’un lancement aux annonces invalides.

Reste, hors lot : `/regles` déborde de 5 px à 375 px (cartes `statCard`, antérieur). Les 24 px de l'admin n'ont pas été reproduits (0 px sur tous les écrans admin mesurés).

### Migrations à appliquer à la mise en ligne, dans l'ordre et AVANT le code (avec accord)

1. `20261224110000_competition_settings.sql`
2. `20261225090000_competition_drafts.sql`
3. `20261225091000_competition_drafts_game_number.sql`
4. `20261226090000_competition_announcements.sql`

Captures : `creation-competition/10-annonces.png` à `16-playoffs.png`.
