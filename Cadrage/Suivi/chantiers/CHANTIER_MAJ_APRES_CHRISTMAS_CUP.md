# Chantier — Mise à jour après la Christmas Cup

> Plan écrit le 22/12/2026 (session Opus), à exécuter sur Sonnet, un lot par session.
> **Plan validé par l'utilisateur le 22/12/2026, sans calendrier** : les dates restent à fixer avec lui.
> Origine : bilan des tests utilisateurs (panel de testeurs simulés) et retours sur la maquette
> https://claude.ai/artifact/XE6DMP4qu74oTvz62H8i3y (la maquette fait foi pour les textes et l'ordre des écrans).

## Règles
- **Rien en production avant la fin de la Christmas Cup** (matchs du 25/12, classement final vérifié le 26/12).
- **Environnement séparé** (décision utilisateur, 22/12), voir la section suivante. Rien vers `main` sans son accord.
- Lire le code sur `origin/main` : le checkout principal porte une autre branche en cours.

## Séparation avec la production
Pièges constatés le 22/12 : le `.env.local` de `C:\dev\nba-pronos` pointe sur la base de **production**, la CLI Supabase
de ce dossier est liée à la **production**, et les préversions Vercel ordinaires aussi lisent la production (voir
`CHANTIER_VERSION_TEST.md`, branche `test-utilisateurs`). Donc :
1. Une copie de travail (worktree) et une branche par lot, réunies dans `feat/maj-apres-xmas` (partie de `origin/main`).
   Ces branches **restent sur le PC** : pas de push, pas de PR, donc aucune préversion Vercel créée.
2. Ne jamais copier ni lire `.env.local`. Pour lancer l'appli : base de test `nba-pronos-test`
   (ref `oagqjpkcfzosinsslcga`), clés de `C:\dev\nba-pronos-test\.env.test-env.local`. Ne jamais afficher ces clés.
3. Migrations : écrites dans les lots, **appliquées par la session d'assemblage seulement**, à la base de test, avec sa ref
   explicite. `supabase db push` ou `link` sans cette ref est interdit.
4. Essai en ligne : `feat/maj-apres-xmas` fusionnée dans `test-utilisateurs`, puis push de cette seule branche. Elle
   alimente https://test.panierballon.fr : accès protégé, base à part, e-mails interceptés, push coupés.
5. `test-utilisateurs` ne va **jamais** dans `main`. À la mise en ligne, c'est `feat/maj-apres-xmas` qui part vers
   `main`, avec l'accord de l'utilisateur ; la migration est appliquée à la production juste avant.

## Décisions (utilisateur, 22/12)
- Guide en **10 étapes**, corrigé. Prono **définitif** après validation (inchangé).
- Contact : chat privé **et** e-mail couplés, une seule entrée.
- Créer une ligue doit être possible depuis « Inviter un ami ».

## Lot 1 — Confiance (petit)
Constat : à égalité, les rangs s'affichent 7, 6, 5 ; « Matchs » désigne deux totaux ; les mentions légales disent
« aucun lot » alors que `/regles` et `/reglement-nba-cup` décrivent deux cartes cadeaux.
1. `lib/queries/leaderboard.ts:320` : à valeur égale, départager par `rank` croissant, dans les deux sens de tri.
2. `components/leaderboard/LeaderboardRow.tsx:45,234` : « Matchs + pronos perso » dans la ligne ; détail en addition
   (pronos de match + pronos perso + bracket + combo de Noël s'il existe = total).
3. `app/mentions-legales/page.tsx:86` : aligner la phrase sur les lots. Texte à faire valider par l'utilisateur.
4. Inscription : liens visibles vers règles, confidentialité et mentions légales.

Tests : égalité à trois dans les deux sens ; somme du détail = total, avec et sans combo.

## Lot 2 — Carte de match (moyen)
Constat : 10 testeurs sur 12 ont buté sur l'écart, qui n'a pas de libellé.
Fichiers : `components/play/UpcomingRow.tsx`, `MarginStepper.tsx`, `ValidateConfirmDialog.tsx`.
1. Étapes « 1 · Ton vainqueur », « 2 · Écart de points », « 3 · Bonus facultatif : ton prono perso ». L'étape 2 est
   **toujours visible**, inactive avec « Choisis d'abord ton vainqueur » tant qu'aucune équipe n'est choisie.
2. Noms d'équipes sous les sigles, légende des cinq derniers matchs.
3. Bouton grisé : afficher la raison. Bouton actif : « Valider : CLE bat PHI de 5 pts ».
4. Confirmation courte. Brouillon complet : « Même sans validation, il comptera au coup d'envoi ». Brouillon sans
   écart : « il ne comptera pas » (comportement réel : `lib/scoring/recompute.ts:59-84`, à ne pas changer).

Tests : libellés selon l'état, clavier et lecteur d'écran sur l'écart, Playwright à 375 px.

## Lot 3 — Arrivée et guide (gros, après le lot 2)
Constat : 0 testeur sur 8 a suivi le guide sans difficulté.
Fichiers : `lib/tour/steps.ts`, `lib/tour/state.ts`, `components/tour/GuidedTour.tsx`, `app/(app)/layout.tsx:124`,
`components/consent/ConsentBanner.tsx`, `components/xmasCupPopup/`, `components/nightJournal/NightJournalWatcher.tsx`.
1. Les 10 étapes : tes pronos, vainqueur, écart, barème, valider ou brouillon, **prono perso (nouvelle)**, résultats,
   score et points, entre amis, barre du bas.
2. Bracket : étape présente en `NBA_CUP` et en `PLAYOFFS` (11 étapes), absente en `DAILY_MATCH` (10)
   (correction de l'utilisateur, 22/12 : « le bracket doit apparaître en NBA Cup et en playoff »).
   Invités compris : le bracket des playoffs leur est ouvert (choix de l'utilisateur, 22/12), avec les
   scores de série, comme en NBA Cup. Seule la NBA Cup
   marque `TOUR_BRACKET_SEEN_KEY` (popup NBA Cup).
3. Barème : le tableau complet, tiré de `MATCH_WINNER_POINTS` et `MARGIN_BONUS_DISPLAY_TIERS`
   (`lib/scoring/engine.ts`), jamais recopié à la main. Vérifier la règle affichée en Match du jour.
4. Prono perso : facultatif, points maximum selon la compétition (15 en Match du jour), aucune pénalité si raté.
5. Bouton **« Précédent »** dès l'étape 2. Doit gérer le retour de Résultats vers Mes pronos et ne pas exiger de
   refaire le geste.
6. « Entre amis » éclaire les puces de ligue (`LeagueScopeChips`). Joueur sans ligue : les puces n'existent pas, donc
   montrer une ligne d'exemple qui renvoie à « Inviter un ami » (lot 4), au lieu de sauter l'étape.
7. Bulle et boutons toujours dans l'écran, y compris clavier ouvert. Bulle au-dessus ou au-dessous de la cible.
8. « Pas de match ouvert » : ne l'afficher que s'il n'y a vraiment aucun match. Cause probable, à confirmer :
   `MISSING_WAIT_MS` (1200 ms) trop court dans `GuidedTour.tsx`.
9. Une fenêtre à la fois : cookies, puis guide. Annonces à la visite suivante.
10. Journal de la nuit : jamais avant le premier résultat du joueur. Le lien d'une notification l'ouvre toujours.
11. Badge Vétéran (`lib/badges/thresholds.ts:105`, palier 1 dès la première compétition) : ne plus l'annoncer à un
    nouveau. Proposition : premier palier à 2 compétitions, sans retirer un badge déjà obtenu.

Les joueurs qui ont déjà fini le guide **ne le revoient pas** ; il reste relançable depuis le Profil.
Tests : `steps.test.ts`, `state.test.ts`, aller et retour sur toutes les étapes à 375 et 320 px, avec et sans
match, avec et sans ligue, en NBA Cup et hors NBA Cup.

## Lot 4 — Amis et contact (moyen, migration)
Constat : 2 testeurs sur 8 ont su inviter un ami, 2 sur 8 ont su joindre l'équipe.
1. « Inviter un ami » dans Classement, Chat et Profil : choix de la ligue, copier, partager (`navigator.share`, sinon
   copie). Réutiliser `components/chat/CreateLeagueCard.tsx` et le lien `/rejoindre/<code>`.
2. **« + Créer une ligue » dans la même fenêtre** ; la ligue créée est sélectionnée et son lien prêt. Joueur sans ligue :
   la fenêtre s'ouvre directement sur la création.
3. `/rejoindre/<code>` : montrer le nom de la ligue avant l'inscription.
4. « Écrire à l'équipe » en tête de l'Aide (`components/profile/InfoSections.tsx`) et dans Chat.
5. Migration RLS : un joueur actif peut écrire le premier message de **son** fil (`peer_id = auth.uid()`), sans
   `dm_thread_open`. Adapter `chat_messages_insert` (`20261207090000_chat_direct_messages.sql`) et
   `app/(app)/chat/page.tsx:80,118`. La limite de 8 messages par 10 s existe déjà.
6. E-mail : `notifyDirect` (`lib/push/notifyChatMessage.ts`) prévient déjà les admins, et envoie un e-mail au joueur sans
   push, **au plus un par 24 h**, seulement si sa préférence est `PUSH`. À compléter : la réponse de l'équipe part aussi
   aux autres joueurs, si `email_chat_enabled`. La case « Me prévenir par e-mail » pilote cette préférence existante.
   Pas de nouvelle colonne. Garder le lien de désinscription.

Tests RLS : un joueur ne peut ni lire ni écrire dans le fil d'un autre ; compte non actif refusé ; admin inchangé.
**Revue obligatoire** : agent `reviewer`, model opus.

## Lot 5 — Vérification
1. Panel : missions 2, 3, 7 et 8, sur https://test.panierballon.fr, jamais en production.
2. Trois vraies personnes qui ne connaissent pas l'appli, sur leur téléphone.
3. Suite vitest, Playwright, build.

## Ordre (sans dates)
1. Lots 1, 2 et 4, en parallèle (fichiers distincts).
2. Lot 3, une fois le lot 2 mergé dans la branche d'intégration.
3. Lot 5, puis corrections.
4. Après la Christmas Cup, combo et classement final vérifiés : accord de l'utilisateur, migration, merge vers `main`,
   contrôle en production.

Si besoin de réduire : lots 1, 2 et 4 d'abord, lot 3 dès qu'il est prêt.

## Critère de fin
- Aucun problème bloquant ou majeur confirmé par le panel.
- Au moins 6 testeurs sur 8 sans difficulté sur le guide, l'invitation et le contact (contre 0, 2 et 2).
- Les trois vraies personnes font un prono validé sans aide.

## Risques et points ouverts
- **Écriture dans la base de production depuis le PC** : règles 2 et 3 de la section « Séparation ».
- **Que joue-t-on à la mise en ligne ?** Vérifier qu'une compétition est active et que le tirage du Match du jour a repris (coupé
  jusqu'au 26/12). Sinon les nouveaux arrivent sur une page vide.
- Lots 2 et 3 touchent la carte de match : le lot 3 part du lot 2 mergé.
- Retour arrière : revert du merge. La migration n'ouvre qu'un droit : l'ancien code continue de marcher avec elle.
- Non vérifié : écart 19e / 21e entre classement et profil ; stats OKC-DET qui ne se chargent pas.

## Avancement (22/12/2026)

- Lots 1, 2 et 4 réunis dans `feat/maj-apres-xmas` et en ligne sur test.panierballon.fr ; migration du chat appliquée à la base de test seulement.
- Corrigé pendant la vérification : bulle du guide écrasée ou hors écran, cartes d'équipe inégales, débordements à 320 px.
- À traiter au lot 3 : étape 5 du guide, bulle à faire défiler à 375 × 667 ; à 320 px, la ligne de résultat (`LockedRow`) élargit la page à 363 px (défaut antérieur aux lots, présent en production).

## Avancement (23/12/2026)
- Lot 3 réuni avec les lots 1, 2 et 4, en ligne sur le site de test uniquement. 2052 tests réussis.
- Corrigé après revue : bracket d'invité perdu à la connexion par mot de passe, ou si l'enregistrement était interrompu ; guide bloqué après « Valider maintenant ».
- Reste : essai sur iPhone (clavier ouvert), lot 5, puis mise en ligne sur accord de l'utilisateur.
- Guide essayé et validé par l'utilisateur le 23/12.
- **En attente** : lot 5, lancé par l'utilisateur plus tard. Message et grille prêts : `C:\dev\Panel-test\LOT5_MESSAGE_TESTEURS.md`. Remettre la base de test à zéro juste avant.
- Mise en ligne, constat du 23/12 : `main` n'a rien de plus que `feat/maj-apres-xmas` (fusion directe, à revérifier) ; une seule migration, `20261224095000_chat_direct_player_opens.sql`, à appliquer juste avant ; caler `VETERAN_LEGACY_BEFORE` ; ne jamais fusionner `test-utilisateurs` dans `main`.

## Tests 2 : menus Profil (décidé le 23/12/2026)
Panel : https://claude.ai/artifact/WSFMQLbyoqUre9im1QXkig (copie locale de la page : `C:\dev\Panel-test\panel\index.html`). Onglets « Tests 1 : l'appli » / « Tests 2 : menus Profil », chacun « avant » / « après corrections » (champs `serie` et `phase` des rapports).
1. **Avant corrections** : lot 2 joué par Claude, un joueur à la fois (la base de test est commune et remise à zéro à chaque fois), chacun dans sa session Sonnet : Inès, Karim, Thomas, Léa, Gérard, Sofia, Nadia.
2. Bilan, choix des corrections avec l'utilisateur, corrections sur la branche de travail puis sur le site de test. Jamais en production.
3. **Après corrections** : rejouer le lot 2 ET tout le lot 1 (6 joueurs), phase « apres », pour comparer et vérifier que rien n'est cassé.
4. Ensuite seulement, lot 5 (vraies personnes).
- 23/12 : étape 1 faite (14 rapports, Claude et Muse) ; 19 corrections validées par l'utilisateur, plan dans `CHANTIER_MENUS_PROFIL.md`.

## Avancement (27/12/2026)
- `main` (jusqu'à `2ad5150`) fusionné dans `feat/maj-apres-xmas` ; site de test à jour. Ordre des popups : annonce de compétition, annonce admin, hebdo.
- Migration du chat renumérotée `20261224095000` (doublon avec `20261224090000_admin_popups`, venue de `main`). Reste à appliquer en production, avant le code : `20261224095000`, `20261224100000`, `20261224110000`, `20261225090000`, `20261225091000`, `20261226090000`.
- `VETERAN_LEGACY_BEFORE` au 31/12 : couvre une mise en ligne le 29 ou le 30/12, à revoir si elle est plus tardive.
- Compétition suivante (décision du 28/12) : du jeudi 31/12 au dimanche 10/01, à créer dans l'admin après la mise en ligne et la clôture de la Christmas Cup.
  Classement hebdo coché : un champion par semaine (figé les lundis 04/01 et 11/01 à
  10 h) et un champion au général. La première semaine partielle est désormais figée en
  partant de 0. **Ne pas clôturer avant le lundi 11/01 10 h** : le figement exige une
  compétition ACTIVE, le champion de la 2e semaine serait perdu.
- Deux ajouts demandés le 27/12, sans migration :
  - Notif au joueur quand l'admin valide, refuse ou recote son prono perso (`lib/push/notifyBetDecision.ts`). Push seulement, pas d'e-mail ; recote et relance de l'IA : avant le coup d'envoi seulement.
  - Jouer : une ligne par nuit NBA (jour de New York), à glisser au doigt ou aux flèches, y compris sur téléphone ; affiches toujours sur une seule ligne, qui glisse aussi (`MatchDayGroup`). Pas de passage automatique au match suivant.
- Ajout du 28/12 : en-tête réduit à une ligne, collé en haut au défilement sur tous les onglets (`CompactBar`, `StickyReminder`), et nuit en cours (dates, affiche à l'écran, pronos prêts) juste dessous sur Jouer. Masqué pendant le guide.
- Suite : validation de l'utilisateur, note de mise à jour (popup admin et Instagram), puis production avec son accord.
