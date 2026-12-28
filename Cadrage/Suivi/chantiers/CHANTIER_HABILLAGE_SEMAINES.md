# Chantier — Habillage des semaines, brouillon automatique, invitation générale

> Décisions de l'utilisateur du 23/12/2026. **Rien n'est codé.** Ce fichier prime sur les documents du Drive.
> Maquette : `habillage/maquette-semaine.png` (2 équipes à gauche, 3 à droite).

## Règles
- Travailler dans `C:\dev\nba-pronos-maj` (`feat/maj-apres-xmas`, ne pas pousser), fusionner dans `test-utilisateurs` (`C:\dev\nba-pronos-test`) et pousser cette seule branche. **Jamais `main`, rien en production.**
- `.env.local` de `C:\dev\nba-pronos` et la CLI Supabase de ce dossier = PRODUCTION : ne pas les utiliser. Migration appliquée à la base de TEST seulement (`oagqjpkcfzosinsslcga`).
- La compétition en cours, le tirage, le barème et les points ne changent pas.
- Une compétition sans semaine publiée garde exactement l'affichage actuel.

## Décisions
- La compétition à venir se joue en semaines, classement remis à zéro chaque lundi.
- Forme du bandeau (demande du 23/12, maquette `habillage/maquette-bandeau-v2.png`, VALIDÉE) : pleine largeur, collé en haut, sans marges ni coins ni bordure de carte, un trait en bas ; défile avec la page. 75 px, 215 px avec la semaine. Prévoir la zone de l'encoche (`safe-area-inset-top`).
- Bandeau commun sur Jouer, Classement et Chat ; rien d'ajouté sur Actualité et Profil.
- Jouer : la semaine est DANS le bloc du titre, sous le nom de la compétition, toujours visible (pas de repli).
- 1 à 3 équipes vedettes. Pas de photo : logo en blanc transparent sur la couleur principale. Prévoir la place d'une photo plus tard, sans la coder.
- Couleurs de match sur les deux boutons d'équipe seulement (toute l'année depuis le 28/12, plus seulement les semaines à thème). L'orange reste au bouton principal.
- Journal de la nuit : nom de la semaine et ligne de couleur.
- Prono choisi non validé = brouillon enregistré tout seul ; « Valider » reste définitif.

## Lot 1 — Bandeau commun et petites modifications
1. `components/ui/ScreenHeader.tsx` : titre Sora 20 px, sous-titre, pastille d'aide, action à droite, zone libre dessous. Remplace les en-têtes de `play/page.tsx`, `play/results`, `leaderboard/page.tsx` (3 fois) et `chat/page.tsx` (3 états ; le nom du salon reste le titre dans un salon). Aligner aussi les marges de page.
2. `components/ui/SegmentedTabs.tsx` : fusion de `PlayTabs` et `LeaderboardViewTabs` (CSS identique). Ne pas toucher au sélecteur Général / Matchs / Bracket.
3. Invitation générale (`components/invite/InviteFriend.tsx`, `lib/invite/invite.ts`) : choix « Sans ligue » qui copie ou partage l'adresse de l'appli, sans code. Proposé aussi à qui n'a aucune ligue (aujourd'hui la fenêtre oblige à en créer une). Texte du bouton et du partage à adapter (« il rejoint ta ligue » devient faux). Vérifier `lib/tour/steps.ts`.

## Lot 2 — Brouillon automatique (`components/play/useMatchPronoForm.ts`)
1. Joueur connecté : enregistrement 700 ms après le dernier changement, par `saveMatchPredictionDraft`. Jamais de validation automatique. Invité : aucune écriture, aucune demande de connexion.
2. La dernière valeur gagne : écritures une par une ; `clearDirty` seulement après la dernière. « Valider » attend l'écriture en cours.
3. Affichage discret : « Enregistrement… », « Brouillon enregistré », erreur visible. Vainqueur sans écart : « Ajoute l'écart pour que ton prono compte ».
4. Le bouton « Garder en brouillon » reste utile en cas d'erreur seulement : le retirer du parcours normal.
5. Vérifié : un brouillon complet compte déjà (`lib/scoring/recompute.ts`). Mais `lib/reminders/matchesReminder.ts:33` ignore tous les brouillons : traiter un brouillon complet comme joué, sinon rappel à tort.
6. Vérifier `ValidateAllBanner`, l'Accueil (`NextPronoCard`) et le guide, qui partagent ce hook ou ces états.

## Lot 3 — Semaine : données et affichage
1. Migration `weekly_themes` : `competition_id`, `week_end_date`, `name`, `question`, `team_abbreviations` (1 à 3), `status` DRAFT/PUBLISHED, dates ; unique (`competition_id`, `week_end_date`). RLS : lecture joueur et invité du publié seulement, écriture admin. Modèle : `20261013090000_weekly_popup.sql`. Relecture par `reviewer` (opus) avant de l'appliquer au test.
2. `lib/weeklyTheme/` : semaine en cours (lundi 10 h Paris, réutiliser `lib/weekly/`), couleurs, contraste. Réutiliser `lib/labels/teamColors.ts` ; les principales trop claires (SAS) ont besoin d'une teinte foncée (maquette : `#4F585E`). Mettre à jour le commentaire d'usage du fichier : accord donné le 23/12.
3. `components/play/WeekBanner.tsx` dans la zone libre de `ScreenHeader` : zones en diagonale, logos, voile sombre, dates et noms d'équipes écrits, nom, question. Hauteur visée 140 px ; doit s'agrandir avec le texte à 200 %.
4. Boutons d'équipe (`UpcomingRow`) : bordure éclaircie, fond plein et coche quand choisi. Variables CSS, aucune logique.
5. Classement : nom de la semaine en sous-titre. Actualité : fine ligne de couleur.
6. Semaine d'exemple Spurs + Warriors dans les données de test (`test:reset`).

## Lot 4 — Admin et Journal
1. Éditeur dans Compétitions, sur le modèle de `WeeklyPopupEditor` : équipes, nom, question, aperçu, publier, dépublier. Vider les caches à la publication.
2. Journal : figer nom et couleurs dans l'édition à la génération ; ne pas étendre `theme_key`.

## Contrôles
- 320, 375 px et ordinateur ; thèmes sombre, clair, photo ; texte à 200 % (Règles, Jouer et Résultats débordent déjà : corriger Jouer et Résultats ici).
- Contraste des 30 équipes testé automatiquement (4,5:1 pour le texte).
- Vitest, types, lint, build ; une vraie saisie de prono sur le site de test ; captures avant/après.

## Fin
Tout est sur le site de test, l'utilisateur a validé les captures. Ensuite seulement : tests « après » des lots 1 et 2 du panel.
**À la mise en ligne** (avec accord) : migration `weekly_themes` à appliquer à la base officielle avant le code. Nouvelle compétition : `lib/dailyMatch/draw.ts` refuse tout tirage après le 25/12, dates à adapter à sa création.

## État au 23/12/2026 (site de test seulement, rien en production)
- Lot 1 : fait. Bandeau pleine largeur sur Jouer, Classement et Chat, invitation sans ligue.
- Lot 2 : fait. Brouillon enregistré tout seul, pastille « incomplet / prêt » alignée sur la saisie, « Valider » définitif.
- Lot 3 : fait. Table `weekly_themes` (base de test seulement), bandeau de la semaine, couleurs des boutons, logos blancs (réglage par équipe dans `WeekBanner.tsx`), 16 px sous le bandeau.
- Lot 4 : fait. Éditeur `/admin/competitions/semaines`, Journal qui fige le nom et les couleurs.
- Contrôles : vitest 2085 réussis et 3 ignorés, types, lint (0 erreur) et build OK. Tests d'intégration/RLS non lancés (Supabase local).
- Écarts : « Mes pronos » gardé (maquette « À venir ») ; semaine qui bascule le lundi à 9 h ; une semaine publiée à l'avance est lisible par l'API.
- Reste : validation des captures (`habillage/final-*-375.png`), puis tests « après » du panel.
