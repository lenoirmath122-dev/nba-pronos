# Chantier — Guide interactif (visite guidée « projecteur »)

> Plan écrit le 29/11/2026 (session Opus). Lots 1 à 4 codés le 29/11 (PR #327).
> Branche unique `feat/guide-interactif` (partie de `main`), un commit par lot, une PR. Jamais sur `main`.

## But
À la première ouverture, un guide pas à pas présente les fonctionnalités : fond assombri, un seul élément
éclairé, une bulle qui explique. Le joueur **fait** les gestes (choisir une équipe, un écart…) ; les étapes
d'explication se passent avec « OK ». Mobile d'abord (pas de desktop dédié pour l'instant).

## Décisions (utilisateur, 29/11)
- Deux types d'étapes : **action** (on avance quand le geste est fait) et **info** (bouton « OK »).
  Toujours « Passer le guide » + progression « n/N ». Relançable (Règles et/ou Profil).
- **Validation** : l'étape propose « Valider maintenant » ou « Plus tard » ; rien d'imposé.
- **Résultats** : étape(s) sur Jouer › Résultats.
- **Aucun match visible** (journée sans match, tout est commencé, pas de résultat) : **match générique** de
  démonstration, jamais enregistré.
- **Anciens joueurs** : la visite s'affiche aussi, une fois, à leur prochaine connexion.
- **Invités** : visite faite aussi aux invités (tranché le 29/11, voir § Invités).

## Déroulé
| # | Page | Élément éclairé (`data-tour`) | Type |
|---|---|---|---|
| 1 | /play | 1er match pronostiquable (`match-card`) | info : « Chaque soir, tu pronostiques… » |
| 2 | /play | les deux équipes (`match-winner`) | action : choisir une équipe |
| 3 | /play | le choix de l'écart (`match-margin`) | action : choisir un écart |
| 4 | /play | le barème (`match-bareme`) | info |
| 5 | /play | bandeau « Valider » (`validate-banner`) | « Valider maintenant » / « Plus tard » |
| 6 | /play | entrée du bracket NBA Cup (`bracket-entry`) | info (masquée hors période Cup) |
| 7 | /play | onglet Résultats (`tab-results`) | action : toucher l'onglet → /play/results |
| 8 | /play/results | un match terminé (`result-row`) : score, ton prono, tes points | info |
| 9 | /play/results | filtres ligue (`league-scope`) : se comparer à ses ligues | info (masquée si aucune ligue) |
| 10 | toutes | barre d'onglets (`tab-bar`) : classement, stats, Chat | info, fin |

Match générique : carte maquette (deux équipes fictives ou réelles fixes) qui reprend l'apparence de
`MatchAffiche`/`MatchBetZone` et du rang Résultats, rendue par le guide par-dessus la page, gestes non enregistrés.
En mode démo, l'étape 5 explique seulement (pas de vrai bouton Valider).

## Fichiers
- `lib/tour/steps.ts` : définition des étapes (route, cible `data-tour`, type, texte, condition d'affichage).
- `lib/tour/state.ts` (+ test) : règle pure « afficher / reprendre / terminé », localStorage clé versionnée
  `tour:play:v1` (`done` | `skipped` | n° d'étape en cours). Pas de migration (même règle que les pastilles « vu »).
- `components/tour/GuidedTour.tsx` + `.module.css` : moteur. Calque assombri avec découpe autour de la cible
  (mesure `getBoundingClientRect`, suivi scroll/resize), `scrollIntoView` auto, bulle placée au-dessus ou
  en dessous selon la place, clics bloqués hors cible, `FocusTrap` existant, « Passer », progression.
- `components/tour/DemoMatchCard.tsx` (+ démo rang Résultats) : match générique.
- Étapes action : les composants émettent un événement (`tour:winner-picked`, `tour:margin-picked`)
  — plus fiable que deviner un clic. À poser dans `MatchBetZone` (et le bouton d'onglet pour l'étape 7 :
  détection par changement de route).
- Attributs `data-tour` : `MatchAffiche`, `MatchBetZone`, `MatchBaremeGrid`, `ValidateAllBanner`, `BracketEntry`,
  `PlayTabs`, rang de `app/(app)/play/results`, `LeagueScopeChips`, `TabBar` / `GuestTabBar`.
- `app/(app)/layout.tsx` : monter `GuidedTour`.
- `components/weeklyPopup/WeeklyPopupProvider.tsx` : contexte « guide ouvert » ; `OnboardingGuide` (notifs + écran
  d'accueil), `NbaCupPopupWatcher`, `WeeklyPopupWatcher`, `NewBadgesWatcher`, `ActivityRecapWatcher` attendent
  sa fin. **Ordre : guide d'abord, puis notifications.** Popup NBA Cup inutile si l'étape 6 a été vue.
- Bouton « Revoir le guide » : `app/regles/page.tsx` et/ou Profil.
- Coupe-circuit e2e `tour:disabled` dans `e2e/fixtures.ts` (comme les autres popups).

## Invités (tranché le 29/11 : oui)
- **Pour** : c'est le public qui en a le plus besoin (premier contact, souvent venu d'Instagram, aucun repère) ;
  l'étape « Valider maintenant » est un point de conversion naturel vers le compte ; un seul guide pour tous.
- **Contre** : un visiteur qui veut juste regarder peut être freiné (risque de rebond) ; « Valider » qui ouvre
  l'inscription peut sembler un piège si mal annoncé ; barre d'onglets invité différente (étape 10 à adapter).
- **Mise en œuvre** : bouton libellé « Valider (crée ton compte) » ; si l'invité valide, le guide est marqué terminé
  et le parcours d'inscription existant (`PendingActionReplay`) prend la main — pas de reprise du guide après
  inscription (même appareil : la clé localStorage reste). « Passer » bien visible dès l'étape 1.
- Mesurer : départ / fin / abandon (n° d'étape) ; réutiliser les événements funnel invité si adaptés (à vérifier).
  - **TODO mesure (lot 4, non fait)** : les événements funnel invité ne s'y prêtent pas. Ils décrivent le parcours invité → compte, et leur nom est bloqué par une contrainte CHECK en base (`supabase/migrations/20261019090400_funnel_events.sql`). Il faudrait une migration pour ajouter `tour_started` / `tour_finished` / `tour_skipped` (avec l'id d'étape), puis brancher l'envoi dans `GuidedTour` (`advance`, `skip`, première étape).

## Lots
- [x] 1. Moteur `GuidedTour` + `lib/tour/state.ts` (tests unitaires) + coupe-circuit e2e. Fait le 29/11 : avancement mémorisé par id d'étape (`step:<id>`, pas le n°, à cause des étapes conditionnelles) ; géométrie pure dans `lib/tour/geometry.ts` (testée) ; cible absente 4 s → bulle seule, étape geste devenue « Continuer ». Limite connue : au clavier, le FocusTrap garde le focus dans la bulle, une étape geste ne se fait qu'au doigt/souris (à revoir au lot 2).
- [x] 2. Étapes 1-6 sur /play + `data-tour` + événements + match générique. Fait le 29/11, écarts au plan : vainqueur/écart/« Valider » vivent dans `UpcomingRow` (pas `MatchBetZone`, qui est le pari libre) ; barème = bouton « ? » (`RuleHelpButton`, la grille n'est pas sur la page) ; étape 5 éclaire les boutons Brouillon/Valider de la carte (le bandeau « Tout valider » n'existe qu'après un brouillon enregistré) et « Valider maintenant » ouvre la confirmation de la carte ; bracket = étape facultative, repère posé seulement en NBA Cup. Le guide se met en pause tant qu'un autre dialogue modal est ouvert. Monté dans `app/(app)/layout.tsx` (comptes et invités) via `PlayTour`.
- [x] 3. Étapes 7-10 (Résultats, navigation entre pages, reprise d'étape) + démo rang Résultats. Fait le 29/11 : l'étape 7 avance à l'arrivée sur /play/results (`advanceOnRoute`) ; étape 8 = 1er match terminé (`LockedRow`), sinon `DemoResultRow` ; étape 9 facultative (sautée sans ligue) ; étape 10 sur `TabBar` / `GuestTabBar`, texte invité dédié. Reprise : l'étape mémorisée ne s'affiche que sur sa page.
- [x] 4. Orchestration des popups, bouton « Revoir le guide », cas invité, mesure.
  - L'état « guide ouvert » est lu par `useIsGuidedTourOpen` (`WeeklyPopupProvider`). Il est lu dans le stockage de l'appareil, si bien qu'il marche aussi pour les invités, qui n'ont pas de provider. Il vaut « vrai » côté serveur.
  - Le guide d'arrivée et les popups NBA Cup, hebdo, récap et badges attendent la fin de la visite.
  - Quand l'étape 6 est vue, la clé `tour:seen:bracket-entry` est posée et la popup NBA Cup ne s'affiche plus.
  - Le bouton « Revoir le guide » (`ReplayTourButton`) est sur la page Règles et dans Profil > Aide.
  - Mesure : voir le TODO ci-dessus (pas de migration).
  - Limite connue : un compte neuf qui n'ouvre jamais /play voit ses popups attendre, puisque le guide ne tourne que sur /play.

## Risques
- Empilement avec les popups existantes (6 watchers) : lot 4 indispensable avant mise en prod.
- Cible absente ou hors écran (liste vide, chargement) : attendre la cible puis basculer sur la démo, jamais bloquer.
- Calcul de découpe faux sur iOS (barre d'adresse, clavier) : tester sur vrai téléphone.
- Bêta Cup le 04/12 : éviter une mise en prod qui gêne la bêta ; le guide n'est pas bloquant pour elle.

## Critère de fin
Nouveau compte, ancien joueur et invité voient le guide une fois, peuvent le passer ou le relancer ; journée sans
match → match générique ; aucune autre popup ne se superpose ; tests unitaires et e2e existants verts.
