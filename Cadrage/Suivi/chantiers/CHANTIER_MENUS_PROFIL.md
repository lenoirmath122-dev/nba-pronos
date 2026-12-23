# Chantier — Corrections des menus Profil (après « Tests 2 »)

Liste validée par l'utilisateur le 23/12/2026. Suite de `CHANTIER_MAJ_APRES_CHRISTMAS_CUP.md` (section « Tests 2 »).
Source : 14 tests simulés (7 Claude, 7 Muse), points douteux contrôlés sur le site de test.

## Règles
- **Rien en production.** Code sur `feat/maj-apres-xmas` (`C:\dev\nba-pronos-maj`), jamais poussée. Mise en ligne de test : fusion dans
  `test-utilisateurs` (`C:\dev\nba-pronos-test`), seule branche à pousser. Jamais l'inverse, jamais `main`.
- `.env.local` de `C:\dev\nba-pronos`, sa CLI Supabase et les préversions Vercel ordinaires = PRODUCTION : ne pas y toucher.
- Aucune migration prévue. S'il en faut une, s'arrêter et demander.
- Textes : tutoiement, mots simples, couleurs par tokens (`app/tokens.css`), contraste d'au moins 4,5:1.
- Un commit par étape, avec tests vitest des fonctions touchées.

## Étape 1 — Stats, Historique, Palmarès
1. **Historique = mes pronos de match.** Onglet `historique` : pronos sur les matchs terminés, du plus récent au plus ancien, groupés par
   jour (total du jour) : match, score, mon prono (vainqueur, écart), points, bon ou raté écrit en mots. Prono manquant : ne pas l'inventer.
   Compétition active d'abord, chargement par paquets (« Voir plus »). Réutiliser les requêtes de Résultats (`getPlayResults…`,
   `lib/queries/play.ts`) et les points déjà stockés, sans recalcul. En tête, un lien vers les pronos perso (`section=paris`).
2. **Nouvel onglet « Palmarès »** (`tab=palmares`) : contenu actuel de `HistorySection.tsx` et section « Palmarès hebdo » des Stats, qui
   quitte les sous-onglets. Les anciennes adresses (`section=palmares`, `/profile/historique`) restent valides. Ligne ajoutée au menu.
   Cinq onglets à 320 px : libellés entiers, barre défilante si besoin.
3. **Barres nommées** (`StatsPanel.tsx`, `ProgressBar`) : texte visible « Bons vainqueurs : 38 sur 59 (64 %) » et « Écarts exacts : 3 sur
   59 », avec une phrase « Ta précision, c'est la part de matchs où tu as trouvé le bon vainqueur. » Ne pas lire le libellé deux fois au
   lecteur d'écran. Nommer la compétition au lieu de « cette compétition ».
4. **Rang** : « 12e sur 20 » dans le menu et l'en-tête ; « Meilleur rang » devient « Record : 1er ». Vérifier de quoi parle chaque rang
   (saison ou semaine) et l'écrire. Partout « 1er / 2e », plus de « #1 ».
5. **Pronos perso** (`BetHistory`, `betHistory.ts`) : ajouter le match, la date et la vraie stat (`loadBetStatLines`). Stat absente : ne
   rien afficher.
6. **Évolution** : valeur lisible sur chaque barre ou au toucher ; « moyenne des joueurs de la portée » devient « moyenne des joueurs »
   (ou « de ta ligue »).

## Étape 2 — Menu, en-tête, modification du profil
7. **Menu** (`SettingsDrawer.tsx`) : retirer « Préférences » (`/profile/preferences` redirige vers `/profile/modifier` ; adapter
   `LegacyAccountRedirect` et `revalidatePath`). « Zone de danger » devient « Supprimer mon compte » et quitte le voisinage de
   « Déconnexion » : nette séparation, « Déconnexion » reste facile à trouver. `/profile/danger` ne change pas. Le menu se rouvre en haut.
   Le nom lu de la carte de stats contient les chiffres.
8. **En-tête** (`ProfileHeader`) : plus court ; bouton écrit « Modifier le profil » ; titre visible « Mes badges en vitrine » et phrase courte.
9. **Vitrine** (`ShowcaseEditor.tsx`) — bug reproduit : le choix prend environ 2,5 s, la fenêtre reste ouverte, la liste se réordonne et
   un second appui au même endroit remplace « Buzzer-beater » par « Victorieux ». Corriger : dès l'appui, état « Enregistrement… » et
   autres choix bloqués ; au succès, fermer et confirmer « Badge ajouté à ta vitrine » (`role="status"`) ; en échec, message dans la fenêtre.
   Test de non-régression du double appui.
10. **Modifier le profil** : « Enregistré » visible après envoi. Corriger la phrase « Mot de passe, notifications, thème : Identifiants ».
    « Bio » devient « Présentation ». Espace manquant : « 20 caractères », « 30 jours » (contrôler le rendu réel).
11. **Thème** (`ThemeSection.tsx`) : l'appui prend plus de 2 s sans réaction. Appliquer tout de suite à l'écran, revenir en arrière si
    l'enregistrement échoue, confirmer.
12. **Onglets** : changer d'onglet ou de sous-onglet ne remonte plus la page (`scroll={false}`), « Pronos perso » visible en entier à
    360 px, réaction immédiate à l'appui.

## Étape 3 — Notifications
13. Deux blocs titrés : « Sur ton téléphone » (« Désactivées » / « Activées ») et « Par e-mail » ; une phrase dit ce qui se passe quand
    les deux sont actifs. La popup du lundi a son propre bloc, en phrases courtes.
14. Interrupteurs (`EmailNotificationSettings.tsx`) : un appui pendant un enregistrement ne doit plus être perdu ; ne bloquer que la ligne
    concernée, garder le focus au clavier, « Enregistré » à côté de la ligne touchée. État écrit en mots (« Activé » / « Coupé ») et
    interrupteur éteint bien visible en thème Clair.

## Étape 4 — Lisibilité
15. **Thème Photo conservé**, mais textes secondaires lisibles : voile ou fond de carte plus opaque sur le profil et ses sous-pages, texte
    gris éclairci. Mesurer le contraste au pire endroit de chaque photo (Fresque, Panier, Hong Kong).
16. **Connexion en thème Clair** : `.force-photo` (`app/globals.css`) impose une photo sombre alors que les textes suivent le thème Clair.
    Imposer les couleurs de texte du thème sombre sur connexion, inscription et réinitialisation.
17. **Texte agrandi à 200 %** à 390 px : barre du bas, menu, onglets, pseudo, fenêtre « Inviter un ami » et notifications sans débordement
    ni superposition ; les lignes grandissent avec le texte.
18. **Clavier** : contour net sur les lignes du menu (pas un filet), élément actif jamais caché par la barre du bas (`scroll-padding`),
    focus en haut de la nouvelle page après le menu, un titre `h1` sur chaque page du profil.

## Étape 5 — Textes et finitions
19. Mots simples : « push », « JSON » (dire que c'est un fichier à garder ou transmettre), « bracket » expliqué une fois.
    `app/confidentialite/page.tsx` (~252) et `app/regles/page.tsx` (~322) : chemins réels. Lots NBA Cup : ne plus les montrer comme en
    cours après la date limite, sans modifier les conditions du jeu. Autre texte légal : signaler, ne pas réécrire.
20. Résultats (`MatchBetZone.tsx` ~311, 349) : le bloc bonus ne s'appelle plus « Mon prono ». Retours (`SubPageHeader`, pages Aide et
    légales) : ramener à la page précédente attendue. Actions d'Aide et de Mes données présentées comme des boutons ; lien vers la
    suppression du compte dans « Mes données ».

## Étape 6 — Défauts déjà connus (ajoutés et validés par l'utilisateur le 23/12, après le lancement)
À faire après l'étape 5, avant de conclure ; un commit, puis nouvelle mise en ligne de test.
21. **Choix de visiteur perdu** : date limite passée entre le choix et la fin de l'inscription ou de la connexion → message clair (« Trop tard
    pour ce match : ton choix n'a pas été enregistré. ») et écran utile. Prono et bracket, inscription et connexion par mot de passe.
    Départ : `components/auth/PendingActionReplay.tsx`, `lib/auth/pendingAction.ts`. Ne jamais enregistrer après la limite.
22. **« Pas de prono » à 320 px** : `PronoBug.tsx`, `PredictionSummary.tsx`, `LockedRow.tsx` ; aucun débordement horizontal.
23. **Erreur React #418 sur `/chat`** : corriger la cause, sans la masquer ; console vide.
24. **Onglets du profil lents** : mesurer avant et après, supprimer les requêtes en série ou inutiles. Pas de cache partagé entre joueurs.

Fin du chantier : les **24** points en ligne sur le site de test, et non 20.

## Vérification
- vitest (`--maxWorkers` ≈ un tiers des cœurs), lint, types, build. Au navigateur : 320, 390, 1280 px, trois thèmes, texte à 200 %, clavier.
- Relecture par l'agent `reviewer` si les données ou les droits sont touchés.
- Fusion dans `test-utilisateurs`, push de cette branche seule, contrôle sur https://test.panierballon.fr, puis `npm run -s test:reset`.

## Fin
Les 20 points sont en ligne sur le site de test, suite verte, écarts au plan notés ci-dessous. Ensuite seulement : rejouer les lots 1 et 2, phase
« apres ». Risque principal : l'Historique sur une longue saison (limiter le nombre de lignes chargées).

## Avancement

**23/12 — les 24 points sont sur le site de test** (`d7557a0` de `test-utilisateurs`), base de test remise à zéro. Rien en production.

Tests : vitest 2053 passés (3 ignorés), types propres, lint 0 erreur (12 avertissements anciens), build réussi. Après le dernier
correctif (CSS de la barre du bas), seul le contrôle au navigateur a été refait. Intégration et e2e non lancés.

Onglets du profil (médiane de 4 passages, site de test) : avant 0,68 à 0,93 s, après 0,51 à 0,60 s.

Écarts au plan :
- Étapes 1 et 2 dans un seul commit. Des correctifs ont été ajoutés après coup (page Profil en erreur, texte à 200 %, barre du bas).
- Barre du bas : les libellés ne grossissent presque pas avec le texte agrandi (sinon ils se chevauchent).
- Point 21 : le choix d'un visiteur n'était pas gardé, on n'ajoute que l'heure limite pour dire « trop tard ». Le message n'a été
  vérifié au navigateur qu'avec une action simulée, pas avec une vraie inscription.
- Point 24 : lectures faites une fois par requête et en parallèle ; « Chargement… » dès le toucher.
- `confidentialite` : chemin corrigé, date « Mise à jour le » inchangée.

Restes, non traités :
- À 200 % (et à 320 px pour Règles) : débordements sur Règles, les onglets et filtres de Jouer et Résultats.
- `lib/queries/betHistory.ts` : lecture un match à la fois sur un historique non paginé.
- Console du site de test : deux messages (en-tête `interest-cohort`, barre d'aide Vercel bloquée), sans erreur d'affichage.
