# Chantier — Journal de la nuit : rédaction des prono bonus (19/12/2026)

## Constat (édition du 19/12, v1, prompt journal-v3)
- Faits envoyés : `enonce` « Doncic marque plus de 40 points », `preuve` « Luka Dončić a marqué 42 points ».
- Texte produit : « @Grosdrigo dépasse les 40 points » / « l'a réussi avec 42 points » : le joueur NBA est
  supprimé, le joueur de la ligue devient sujet de la performance. Idem « Le presque » : Gobert disparu,
  « Il en a pris 10 » semble viser le joueur de la ligue.
- Causes : consignes très restrictives sur les noms (« aucun joueur NBA absent du paquet », « ne nomme aucun
  joueur ») → le modèle ne nomme plus personne ; rien n'explique qu'un prono bonus = pari d'un joueur de la
  ligue sur la perf d'un joueur NBA ; clés `enonce`/`preuve` peu parlantes.
- Doublon : le même pari (Grosdrigo, Doncic 40 pts) sort en `coup_de_genie` ET en `zone_maino`.

## Étapes
1. `lib/nightJournal/writer/prompts.ts` : `PROMPT_VERSION` → `journal-v4`. Ajouter dans COMMUNES une règle
   « PRONO BONUS » : c'est un pari d'un joueur de la ligue sur la performance d'un joueur ou d'une équipe NBA ;
   toujours nommer le joueur NBA (tel qu'écrit dans `resultat_nba`, sinon `pari_du_joueur`) ; le joueur de la
   ligue est celui qui a parié/vu juste/s'est trompé, jamais celui qui marque, prend des rebonds, etc. ;
   pas de pronom ambigu (« il ») quand deux personnes sont en jeu. Préciser que les joueurs NBA cités dans
   le paquet PEUVENT et DOIVENT être nommés (la restriction ne vise que les joueurs absents du paquet).
   Exemples courts bon/mauvais (titre : « Joueur 05 avait vu Dončić à 40 points » vs « Joueur 05 dépasse les 40 points »).
   Même règle dans SYSTEM_PERSO (tutoiement : « ton pari sur Dončić », jamais « tu as marqué »).
2. `lib/nightJournal/writer/anonymize.ts` : dans les paquets envoyés au modèle (ligue ET perso), renommer les
   clés des bonus `enonce` → `pari_du_joueur`, `preuve` → `resultat_nba` (transformation au moment du
   scrub/packet, PAS dans `types.ts`/`facts.ts` : le contenu stocké et l'UI gardent `enonce`/`preuve`).
   Vérifier que `numbersOf` et les contrôles de chiffres fonctionnent toujours.
3. `lib/nightJournal/select.ts` : un même pari ne sert qu'à une rubrique. `zone_maino` exclut le pari déjà
   retenu en `coup_de_genie` (et inversement si l'ordre change) ; comparer par joueur + énoncé (pas d'id de pari
   dans `BonusFact`). Test dans `select.test.ts` reproduisant le cas du 19/12.
4. Tests : `writer.test.ts` (clés renommées dans le paquet, version de prompt), `select.test.ts`.
   `npx vitest run lib/nightJournal --exclude ".claude/**"`, `npx tsc --noEmit`, lint.
5. Essai réel (coût minime, Haiku) : régénérer le texte de la nuit du 19/12 hors base (via
   `writer/essai.manual.test.ts` ou script équivalent, SANS écrire en base ni toucher l'édition publiée) et
   comparer avant/après les rubriques coup_de_genie, le_presque, salle_des_brancards et quelques « Ma nuit ».

## Risques
- Ne PAS régénérer/republier l'édition du 19/12 en prod (elle est PUBLISHED et lue).
- Les contrôles de `checks.ts` : nommer un joueur NBA ne doit déclencher aucun refus (pas de contrôle de noms).
- Chiffres : le nom du joueur NBA ne contient pas de chiffre, OK.

## Critère de fin
PR ouverte (branche dédiée), tests verts, extrait avant/après de l'essai réel dans la description de la PR
où chaque prono bonus nomme le joueur NBA et où le joueur de la ligue est clairement le parieur ; pas de doublon
de pari entre rubriques.
