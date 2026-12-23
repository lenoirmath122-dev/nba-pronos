# Chantier — Bandeau unique et habillage des semaines à thème

> Préparé le 23/12/2026 à partir du Google Drive. **Rien n'est codé.** Démarrage après la fin de
> `CHANTIER_MENUS_PROFIL.md` (mêmes fichiers). Site de test uniquement, rien en prod sans accord.

## Sources (Google Drive, 20-21/12/2026)
- `spec-habillage-semaines-theme-claude-code.md` (id `1MRkmNsY0Xkmdq4pNr3Nxc_vRELq_Lcfi`) : la référence ; ses « Décisions du 20 décembre » finales priment.
- `carte-zones-action-habillage-panier-ballon-2026-12-20.md` (id `1ffEU5ZSFuQUK2u8ukXNl3GSWpgEzV1Nj`) : fichiers par lot.
- `note-cadrage-panier-ballon-semaines-theme-janvier-2027.md` (id `1sHcs8mscAaB3ziONMpY27rNZ2pwuxxl9`) : semaines de janvier.
- `correctif-prono-vainqueur-perdu-prompt-claude-code-2026-12-21.md` (id `1ym-Pj7Yzq5v0LpJ9Z0-1Xs0lXwkxCtpg`).

## Décisions déjà prises (20/12)
- Bandeau d'écran fin, pleine largeur, identique sur les 5 onglets ; carte identité d'Actualité et Profil inchangée dessous ; Chat = « Chat » + « Général » en sous-titre.
- Onglets de période : orange plein, texte noir. Général / Matchs / Bracket garde son style.
- Carte de semaine détachée, sur Jouer seulement, sous le bandeau.
- Couleurs en code ; duel sur toutes les cartes match ; 3 équipes = 3 zones, 4 équipes = 2 grandes + chips.
- Images de stars : fichiers versionnés pour janvier, envoi par l'admin au lot 4.
- Ailleurs : nom de semaine sous Classement, fine ligne de couleur sur Actualité, rien sur Chat ni Profil.
- Exclus : barème, règles de prono, thème complet, image générée.

## Périmètre (utilisateur, 23/12) : interface seulement
- La compétition en cours et le tirage ne bougent pas. Base : migration écrite et essayée sur la base de TEST ; appliquée à la base officielle seulement à la mise en ligne, avec accord.
- Reprise du 28/12 RETIRÉE du chantier : ce sera une toute nouvelle compétition, à traiter à sa création. À savoir alors : `lib/dailyMatch/draw.ts` refuse tout tirage après le 25/12 (dates en dur), à adapter si elle utilise le Match du jour.

## Revue de la spec — propositions EN ATTENTE d'arbitrage (23/12)
Mesuré à 375 px : bandeau Jouer 105 px, Chat 66 px ; Actualité et Profil commencent par leur carte.
Bloquants : A format de la nouvelle compétition (semaines ou non) ; B photos de joueurs (droits) ; C sauvegarde auto et prono définitif.
Propositions : 1 pas de bandeau sur Actualité/Profil ; 2 carte de semaine compacte, qui se replie, bandeau Jouer réduit ; 3 couleurs sur les boutons d'équipe seulement, pas le fond de carte ; 4 trois équipes max ; 5 Journal : nom + ligne de couleur, sans photo.

## Lots
1. Bandeau unique : créer `ScreenHeader`, `SegmentedTabs`.
2. Carte de semaine sur Jouer : table `weekly_themes`, `WeekBanner`, images, repli en couleurs seules.
3. Duel de couleurs sur `UpcomingRow` (visuel seulement).
4. Admin : équipes, nom, fil rouge, aperçu, publication.
5. En-tête du Journal de la nuit.
S. Sauvegarde automatique du brouillon (`useMatchPronoForm.ts`), indépendante des autres.

## Écarts constatés entre les documents et le code (23/12)
- `lib/labels/teamColors.ts` contient DÉJÀ les couleurs des 30 équipes (la carte dit le contraire). À réutiliser ; son commentaire demande un accord explicite avant tout nouvel usage : la spec validée le donne pour ce chantier.
- La carte match a changé dans `feat/maj-apres-xmas` : l'étape 2 est désormais l'écart et le bonus est en 3. Garder ce nouvel ordre, pas celui de la spec.
- Spec et carte ont été écrites sur `c4b0046` (= `main`) ; Jouer, Classement et Profil ont bougé depuis sur la branche de maj.
- La sauvegarde automatique n'existe ni dans `main` ni dans la branche de maj. À concilier avec « prono définitif » (lot 2 de la maj).

## Risques
Contraste (argent, or, jaune) dans les 3 thèmes et à 200 % ; droits des photos de joueurs ; caches 600 s / 24 h à invalider.

## Fin
Critères de la spec §10, captures avant/après des 5 onglets validées par l'utilisateur, puis tests « après » des lots 1 et 2 du panel sur la version complète.
