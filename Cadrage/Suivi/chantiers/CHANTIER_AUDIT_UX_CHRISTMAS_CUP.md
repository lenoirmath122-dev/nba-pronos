# Chantier — Audit UX /play (Christmas Cup)

Source : `Cadrage/Suivi/AUDIT_UX_16_12_2026.md`. Statut : **plan proposé, en attente de validation** (16/12/2026).
Échéance Lot 1 : avant le 1er match (nuit du 17 au 18/12). Aucune règle de notation, aucune migration.

## Constats du code qui corrigent l'audit

1. **Audit fait avec un compte admin.** `lib/queries/play.ts:575` : `isRevealed = isAdmin || own?.status === "VALIDATED"`.
   Un joueur normal ne voit les vainqueurs/écarts des autres qu'après avoir validé le sien. La « contradiction » P1.4 est
   donc en grande partie un effet admin. La phrase de `MatchBetZone` parle du prono perso (caché tant qu'il est
   modifiable, `bet_is_public`), mais elle est ambiguë → reformuler (P1.4 devient un simple texte, pas une décision produit).
2. **Le prono perso n'est pas « modifiable jusqu'au coup d'envoi »** : une seule modification (`ReopenBetButton`,
   `canReopen`). Le prono de base validé est définitif (`isReadOnly`). Le micro-texte P0.3 doit le dire.
3. **Pas de pénalité** : confirmé dans `/regles` (« 0 point, jamais de pénalité »). Évaluation IA : confirmée.
4. **« 2/38 » et « n'ont pas joué »** : `ParticipationTrigger` (aria-label) et `RevealPanelUpcoming` (compteur + liste absents).
5. **Badge « 9+ »** : `components/nav/TabBar.tsx:174` plafonne à 9 ; le nombre vient de `lib/queries/home.ts` (`playPendingCount`).
6. **« Rang 1er · 0 pt »** : `HomeHeader.tsx` affiche le rang dès qu'une ligne existe, même à 0 pt partout.
7. **« sur ce téléphone »** : `PushPrompt.tsx:118` variante `device`, texte en dur quel que soit l'appareil.
8. **Nom de compétition absent de `getPlayUpcoming`** (seulement `id`, `type`) : à ajouter en lecture (table competitions).
   Dates de la Cup : `lib/dailyMatch/draw.ts` (en dur, dette déjà notée dans GAPS_OUVERTS) — réutiliser, ne pas dupliquer.
9. **Doublon de bienvenue sur /home** : probablement deux actualités en base, pas un bug de code → à vérifier avant de coder.
10. **État vide des résultats** : `app/(app)/play/results/page.tsx:98`, sans lien vers /play.
11. Événements funnel existants (`lib/funnel/events.ts`) : `team_picked`, `prono_added`… suffisants pour le Lot 1, rien à ajouter.

## Lot 1 — avant le 17/12 au soir (3 sessions Sonnet en parallèle, fichiers disjoints)

### Session A — carte de match (`components/play/`)
Fichiers : `UpcomingRow.tsx/.module.css`, `MatchBetZone.tsx/.module.css`, `ParticipationTrigger.tsx/.module.css`, `RevealPanelUpcoming.tsx`.
- P0.2 : « 1 · Ton vainqueur » au-dessus des équipes (cartes non validées) ; « 2 · Bonus facultatif : ton prono perso » au lieu de « Mon prono » (état ouvert). Garder « jusqu'à N pts ».
- P0.3 : « Soumettre » → « Envoyer mon prono bonus » ; micro-texte : « Évalué par l'IA, 0 point si c'est raté, jamais de pénalité. Tu pourras le modifier une fois avant le coup d'envoi. » ; contraste du bouton désactivé.
- P0.4 + P0.5 : bouton participation avec texte visible « N ont joué » (« Voir qui a joué » si 0) ; aria-label identique ; popup : « N joueurs ont déjà pronostiqué », plus de « /38 », plus de liste « n'ont pas joué ».
- P1.4 (texte seul) : hint → « Les pronos perso des autres se dévoilent au coup d'envoi. Les vainqueurs choisis se voient dès que ton prono est validé. »
- Mobile : vérifier que la carte ne s'allonge pas trop (375 px).

### Session B — en-tête et structure de /play
Fichiers : `app/(app)/play/page.tsx/.module.css`, `lib/queries/play.ts` (ajout `competitionName` + numéro de jour), `MatchDayGroup.tsx`, `LiveTicker` (montage seulement).
- P0.1 : sous « Jouer » : « Christmas Cup · 17–25 déc. · 12 matchs · gratuit » (nom depuis la compétition, dates/nombre dérivés des matchs ou de `draw.ts`, une seule source).
- Libellés de jour : « Jour 1 · Match du 17/12 » … « Christmas Day » pour le 25 (uniquement compétition `DAILY_MATCH` Christmas Cup).
- P0.7 : ne plus monter le bandeau « Prochain à pronostiquer » du LiveTicker quand il duplique la 1re carte (garder les scores en direct).
- Bandeau « N prono(s) prêt(s) à valider » : ajouter le lien vers la carte (`#match-<id>`) — amorce de P1.2, sans toucher à « Tout valider ».

### Session C — accueil, navigation, résultats
Fichiers : `components/home/HomeHeader.tsx`, `components/home/PushPrompt.tsx`, `components/nav/TabBar.tsx`, `lib/queries/home.ts` (lecture seule si besoin), `app/(app)/play/results/page.tsx`.
- P0.7 : avant le 1er match réglé de la compétition (tous à 0), remplacer « Rang · pts » par « La Christmas Cup commence dans la nuit du 17 au 18 ».
- P0.7 : texte push sans « téléphone » (« sur cet appareil »).
- P0.7 : badge exact (plafond 99 au lieu de 9) ; texte visible et aria cohérents.
- P0.6 : état vide de /play/results → « Premier match PHI–DAL dans … » + bouton « Faire mon prono » vers `/play#match-<id>`.
- Doublon de bienvenue : vérifier en base (actualités) ; si c'est une donnée, le signaler, ne pas corriger en code.

### Règles communes
- **Une seule branche `feat/ux-christmas-cup-lot1` et une seule PR** (une seule preview Vercel), dans un
  dossier de travail partagé créé depuis `main`. Les 3 sessions y travaillent en même temps, chacune sur ses
  seuls fichiers, sans commit ni changement de branche. Vérification globale, commit et PR à la fin par la
  session de pilotage. L'utilisateur merge. Pas de déploiement.
- Machine à 8 Go : chaque session ne lance que lint/tests ciblés sur ses fichiers, pas de `next build` ni de
  typecheck complet en parallèle (fait une fois à la fin).
- Vocabulaire : « prono », jamais « pari »/« miser » dans les textes visibles.
- Vérif : `npm run lint`, typecheck, tests unitaires des fichiers touchés (`--exclude ".claude/**"`), capture mobile 375 px + desktop de /play. Pas d'e2e/Docker sans accord.
- Critère de fin : checklist « Textes » de l'audit §11 cochée sur /play.

## Lot 2 — pendant la Cup (après merge du Lot 1)
- P1.5 mini-bloc « Christmas Cup · X pts · prochain match dans … » + demande de notif après le 1er prono validé (décision 3).
- P1.2 résumé « 1 validé · 1 brouillon · 10 à faire » et vocabulaire d'état unique (décision 2 : « Tout valider »).
- Leaderboard : simplifier les colonnes tant que tout est à 0 (décision 4).

## Lot 3 — après la Cup
P1.1 parcours premier prono guidé, P1.3 stats actionnables, P1.6 lisibilité/contrastes/couleur seule. P2 : tests mesurés un par un.

## Risques
- Merge le 17/12 en journée : laisser une marge avant 01:00 (1er match). Si une PR n'est pas prête à 20 h, ne pas la merger.
- Le guide interactif (`lib/tour`) cible des `data-tour` sur la carte : ne pas les déplacer.
- `play.ts` est gros et central : Session B n'ajoute que des champs, ne modifie aucun calcul d'état.
