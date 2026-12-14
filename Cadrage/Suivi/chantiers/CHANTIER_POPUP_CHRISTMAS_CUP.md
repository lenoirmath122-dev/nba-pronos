# Chantier : popup « Christmas Cup » à l'ouverture de l'appli (14/12/2026)

Cadré avec l'utilisateur le 14/12/2026 (session Opus). Exécution sur Sonnet,
branche `feat/christmas-cup-popup` + PR (jamais de commit sur main).
Modèle à suivre : la popup NBA Cup (`CHANTIER_POPUP_NBA_CUP.md`, section
Exécution), déjà en prod. `/admin/popup` est la popup hebdo IA : hors sujet.

## But

Présenter rapidement la Christmas Cup (17 → 25/12) à l'ouverture de l'appli,
notamment aux visiteurs venus du réel Instagram promu. **Aucun lot** : ne rien
suggérer de tel (pas de « gagne », « récompense »).

## Règles tranchées (utilisateur, 14/12)

| Sujet | Décision |
|---|---|
| Cible | Connectés **et** visiteurs (appli invité) |
| Période | Compétition active `DAILY_MATCH` qui a la série DAILY `slot_index = 20261225` (`XMAS_COMBO_SLOT_INDEX`, `lib/scoring/xmasCombo.ts`), jusqu'au **coup d'envoi du dernier match du 25** (max `scheduled_at` des matchs de cette série ; repli si aucun : `2026-12-26T05:00` Paris). Aucun interrupteur admin. |
| Fréquence | À **chaque ouverture** de l'appli tant que le joueur n'a pas cliqué le bouton principal |
| Bouton principal | Connecté « C'est parti » → `/play` ; visiteur « Créer mon compte » → `/signup`. Marque la popup **faite** (localStorage, définitif pour cette audience) |
| « Plus tard » | Masque jusqu'à **demain minuit, heure de Paris** |
| Croix / clic à côté / Échap | Masque pour **cette visite** (sessionStorage) |
| Clés | `xmas-cup-popup:{user|guest}:done|snoozed-until|closed` ; clés invité ≠ connecté (le visiteur inscrit doit la revoir en version connectée) |
| Ordre des popups | Même place que la NBA Cup : « Pari validé » → guide d'arrivée → **Christmas Cup** → popup hebdo → récap → badges |
| État « vu » | Client uniquement, **aucune migration** |

## Contenu (exact, vérifié le 14/12 dans le code)

- Visuel de Noël en tête (SVG/CSS maison, pas de logo officiel NBA).
- Titre : « Christmas Cup 🎄 ».
- 4 puces courtes :
  1. Du 17 au 25/12 : un match NBA chaque soir, puis les 5 matchs de Noël (pas de match le 24).
  2. Tous les matchs sont déjà ouverts : pronostique quand tu veux, jusqu'au coup d'envoi.
  3. Vainqueur + écart (10 à 15 pts) et un pari perso par match.
  4. Combo de Noël : 3, 4 ou 5 bons vainqueurs le 25 → points du jour x1,25, x1,5 ou x2.
- Mention : « Classement remis à zéro, inscriptions ouvertes jusqu'au 25. »
- Lien discret « Toutes les règles » → `/regles#match-du-jour`.
- Ne pas écrire « gratuit » (non confirmé) ni d'horaires du 25.
- Valeurs du barème lues dans le code (`MATCH_WINNER_POINTS`, `MARGIN_BONUS_DISPLAY_TIERS`,
  `XMAS_COMBO_TIERS` + `formatMultiplier`), pas recopiées.

## Fichiers (prévision, calqués sur la NBA Cup)

- `lib/xmasCupPopup/eligibility.ts` (+ test) : fonction pure `resolveXmasCupPopup`
  (compétition, série du 25 présente, dernier coup d'envoi, now, audience).
- `lib/xmasCupPopup/dismissal.ts` (+ test) : masquage (done / snooze demain Paris /
  session / coupe-circuit) ; réutiliser `nextParisMidnightMs` de
  `lib/nbaCupPopup/dismissal.ts` (importer, ne pas dupliquer).
- `lib/queries/xmasCupPopup.ts` + `lib/actions/xmas-cup-popup.ts` : requête légère
  (compétition active + série 20261225 + max `scheduled_at` de ses matchs).
- `components/xmasCupPopup/XmasCupPopupWatcher.tsx` + `.module.css`, sur
  `components/ui/ModalDialog.tsx` (thèmes clair/sombre).
- `components/weeklyPopup/WeeklyPopupProvider.tsx` : état « popup Christmas Cup
  ouverte » (même mécanique que `nbaCupOpen`, initialisé à `true` le temps que le
  watcher décide) ; `WeeklyPopupWatcher.tsx:117` attend aussi cet état.
- `app/(app)/layout.tsx` : monter le watcher dans les deux branches (l. ~51 et ~110,
  à côté de `NbaCupPopupWatcher`, qui reste : il ne s'affiche que pour une compétition `NBA_CUP`).
- `e2e/fixtures.ts` : coupe-circuit `xmas-cup-popup:disabled`.
- Vérifier que `GuidedTour` (`OTHER_DIALOG_SELECTOR`) ne se superpose pas.

## Étapes

1. Éligibilité + masquage (fonctions pures, tests unitaires).
2. Requête + action serveur.
3. Composant + styles.
4. Branchement dans la file des popups + layouts + coupe-circuit e2e.
5. `npx vitest run --exclude ".claude/**"`, eslint, tsc (ignorer `.next/dev/types`).
   Vérification navigateur en local (`preview_start` « dev ») : visiteur, connecté si
   possible, « Plus tard », croix/Échap, bouton principal, ordre guide → Christmas Cup.
   Pas de Docker / Supabase local sans accord.

## Risques

- **Délai** : utile surtout avant le 17/12 10h et pendant la pub ; si mergée tard, elle
  sert jusqu'au 25 au soir.
- Piège de rendu vu le 14/12 : un texte JSX contenant `&apos;` juste après un élément
  ou une expression perd son espace de tête (ex. « Sniper— » sur `/regles`, PR #343).
  Vérifier le rendu des puces.
- Ne rien tester d'irréversible en prod (pas de prono réel pour tester).

## Critère de fin

PR ouverte, tests verts, vérifiée en local sur les cas de l'étape 5, mergée par
l'utilisateur ; popup visible en prod pour un visiteur.

## Visuels (ajoutés le 14/12/2026)

- Guirlande lumineuse et sapin : SVG maison (pas de source externe).
- Bonnet de Père Noël animé : LottieFiles, « Christmas hat » (yanan Wang), Lottie
  Simple License. `public/xmas/santa-hat.json` (6 Ko).
- Neige : CSS maison (16 petits flocons de 5 à 10 px, derrière le sapin et le titre),
  coupée par `prefers-reduced-motion`. (Essai Lottie « Snowing » abandonné : flocons
  trop gros, `snow.json` retiré.)
- Lecteur (bonnet seulement) : `lottie-web` build `lottie_light` (SVG, sans eval, compatible CSP),
  import dynamique à l'ouverture de la popup (`components/xmasCupPopup/LottieLayer.tsx`).
  `prefers-reduced-motion` : bonnet figé, neige absente.
- Non fait : vrai sapin GIF Pixabay (Udayjot) : Pixabay renvoie 403 aux
  téléchargements automatiques ; à déposer à la main si souhaité (sapin SVG gardé).
