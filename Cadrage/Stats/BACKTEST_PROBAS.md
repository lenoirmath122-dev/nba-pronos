# Test des probabilités sur des matchs jamais vus (28/12/2026)

Produit par `scripts/backtest_probas.py` (environ une minute, lecture seule). À relancer avant toute
modification d'un calcul de probabilité ou d'un modèle.

- **Avant / après** : ancien calcul contre `scripts/lois_stats.py` (demi-point, dispersion, chance de jouer).
- **Brier** : erreur moyenne, plus petite = meilleure. **Écart** : probabilité annoncée moins réussite réelle, en points.
- Joueurs, absences, comptages, paris composés : saison 2026-27, jamais vue. Les coefficients viennent des saisons
  précédentes. Lieu du match et repos inconnus dans l'export utilisé : valeurs neutres, donc résultats un peu pessimistes.
- Équipes et périodes : 2de moitié des 20 % de matchs exclus de l'entraînement ; marges d'erreur mesurées sur la 1re moitié.

## Lecture

- L'erreur baisse sur presque toutes les stats. Le gain principal vient des absences, donc des comptages, duels et combos.
- Seules légères hausses : interceptions (+1,2 %) et pertes de balle (+0,8 %) **totales**. Ces modèles prédisent trop bas
  depuis début 2026 ; l'ancienne erreur de demi-point compensait ce retard par hasard. À revoir au prochain entraînement.
- Points des joueurs : aucun biais général du modèle. Le modèle actuel est conservé, seul le calcul change.
- Comptages à seuil bas (plus de 9 points, plus de 4 rebonds) : encore 6 à 8 points de trop, contre 42 à 48 avant.

## Résultats

Saison testee : 2026-27, 478 matchs, 10332 lignes joueur-match.

### Joueurs, s'ils jouent (seuils proches de leur niveau)

| Cas | Essais | Brier avant | Brier apres | Evolution | Ecart avant | Ecart apres |
|---|---|---|---|---|---|---|
| pts | 25017 | 0.1578 | 0.1540 | -2.4 % | +2.6 | +1.3 |
| reb | 24852 | 0.1524 | 0.1460 | -4.2 % | +5.5 | +1.7 |
| ast | 22614 | 0.1112 | 0.1057 | -5.0 % | +4.2 | +0.4 |
| fga | 20454 | 0.1513 | 0.1467 | -3.0 % | +4.2 | +1.5 |
| fg3a | 26596 | 0.1445 | 0.1375 | -4.9 % | +5.5 | +0.7 |
| min | 25977 | 0.1618 | 0.1599 | -1.1 % | +0.3 | +0.3 |
| plus_minus | 41328 | 0.2016 | 0.2013 | -0.1 % | -1.6 | -2.0 |
| fg3m | 51660 | 0.1137 | 0.1134 | -0.3 % | +0.2 | -0.0 |
| stl | 30996 | 0.1398 | 0.1397 | -0.1 % | +0.2 | -0.1 |
| blk | 30996 | 0.0948 | 0.0946 | -0.1 % | +0.4 | +0.3 |
| oreb | 41328 | 0.1309 | 0.1305 | -0.4 % | +0.3 | -0.1 |
| tov | 41328 | 0.1369 | 0.1369 | -0.0 % | -0.1 | -0.3 |
| pf | 41328 | 0.1502 | 0.1502 | +0.0 % | -1.6 | -1.6 |

### Joueurs, par tranche de probabilite (nouveau calcul)

| Cas | Essais | Brier avant | Brier apres | Evolution | Ecart avant | Ecart apres |
|---|---|---|---|---|---|---|
| proba 0% a 10% | 138979 | 0.0400 | 0.0395 | -1.2 % | -0.7 | -0.5 |
| proba 10% a 25% | 94752 | 0.1394 | 0.1374 | -1.5 % | +0.1 | +0.1 |
| proba 25% a 50% | 99355 | 0.2265 | 0.2239 | -1.2 % | +2.4 | +1.0 |
| proba 50% a 75% | 67207 | 0.2333 | 0.2307 | -1.1 % | +3.1 | -0.5 |
| proba 75% a 90% | 20210 | 0.1455 | 0.1429 | -1.8 % | +3.4 | -0.7 |
| proba 90% a 100% | 3971 | 0.0613 | 0.0607 | -0.9 % | +2.1 | -0.7 |

### Le joueur joue-t-il ? (20 minutes ou plus en moyenne)

| Cas | Essais | Brier avant | Brier apres | Evolution | Ecart avant | Ecart apres |
|---|---|---|---|---|---|---|
| avant : absence ignoree | 6210 | 0.1473 | 0.0797 | -45.9 % | +14.7 | -1.7 |

### Paris joueurs, absents comptes perdants (20 minutes ou plus)

| Cas | Essais | Brier avant | Brier apres | Evolution | Ecart avant | Ecart apres |
|---|---|---|---|---|---|---|
| pts plus de 14 | 5795 | 0.2048 | 0.1743 | -14.9 % | +9.5 | +0.5 |
| pts moins de 14 | 5795 | 0.2133 | 0.1894 | -11.2 % | +9.1 | -2.5 |
| pts plus de 19 | 5035 | 0.1603 | 0.1425 | -11.1 % | +6.3 | +0.1 |
| pts moins de 19 | 5035 | 0.2105 | 0.1785 | -15.2 % | +11.5 | -1.7 |
| pts plus de 24 | 2717 | 0.1526 | 0.1406 | -7.9 % | +5.5 | +0.5 |
| pts moins de 24 | 2717 | 0.2517 | 0.1871 | -25.7 % | +16.3 | +0.4 |
| reb plus de 7 | 5176 | 0.1280 | 0.1147 | -10.4 % | +6.3 | -0.0 |
| reb moins de 7 | 5176 | 0.2270 | 0.1752 | -22.8 % | +15.0 | -2.6 |
| ast plus de 5 | 6157 | 0.1116 | 0.0960 | -14.0 % | +6.4 | -0.0 |
| ast moins de 5 | 6157 | 0.2053 | 0.1570 | -23.5 % | +14.8 | -2.7 |

### Comptages : « au moins K joueurs a plus de N » (K autour de la moyenne reelle)

| Cas | Essais | Brier avant | Brier apres | Evolution | Ecart avant | Ecart apres |
|---|---|---|---|---|---|---|
| pts plus de 9 | 1744 | 0.3997 | 0.1895 | -52.6 % | +42.2 | +6.3 |
| pts plus de 14 | 1744 | 0.2585 | 0.1742 | -32.6 % | +26.1 | -1.4 |
| pts plus de 19 | 1744 | 0.1826 | 0.1545 | -15.4 % | +14.2 | -3.0 |
| reb plus de 4 | 1744 | 0.4534 | 0.1917 | -57.7 % | +48.5 | +7.7 |
| reb plus de 7 | 1744 | 0.2221 | 0.1693 | -23.8 % | +20.4 | -2.7 |
| reb plus de 9 | 1744 | 0.1471 | 0.1380 | -6.2 % | +8.7 | -5.2 |
| ast plus de 2 | 1744 | 0.4241 | 0.1993 | -53.0 % | +43.4 | +3.0 |
| ast plus de 4 | 1744 | 0.3036 | 0.1604 | -47.2 % | +34.6 | +3.0 |
| ast plus de 6 | 1744 | 0.1597 | 0.1300 | -18.6 % | +14.0 | -3.1 |

### Paris composes (points)

| Cas | Essais | Brier avant | Brier apres | Evolution | Ecart avant | Ecart apres |
|---|---|---|---|---|---|---|
| duel : A marque plus que B | 1290 | 0.2396 | 0.1863 | -22.3 % | +17.3 | +0.8 |
| combo : 2 coequipiers a 15 points ou plus | 860 | 0.3055 | 0.2028 | -33.6 % | +26.1 | +0.6 |
| meilleur marqueur du match | 9294 | 0.0385 | 0.0373 | -3.0 % | -0.0 | -0.0 |

### Equipes, totaux et periodes (seconde moitie des matchs non appris)

| Cas | Essais | Brier avant | Brier apres | Evolution | Ecart avant | Ecart apres |
|---|---|---|---|---|---|---|
| team_pts  | 9324 | 0.1676 | 0.1663 | -0.8 % | +1.1 | -0.1 |
| team_reb  | 9324 | 0.1729 | 0.1714 | -0.9 % | +3.7 | +1.4 |
| team_ast  | 9324 | 0.1671 | 0.1658 | -0.8 % | +3.2 | +0.2 |
| team_fg3m  | 9324 | 0.1700 | 0.1675 | -1.4 % | +4.7 | +0.7 |
| team_stl  | 9324 | 0.1791 | 0.1778 | -0.7 % | +2.5 | -2.5 |
| team_blk  | 7992 | 0.1857 | 0.1782 | -4.0 % | +8.2 | +1.9 |
| team_oreb  | 9324 | 0.1787 | 0.1772 | -0.9 % | +3.4 | -0.5 |
| team_fga  | 9324 | 0.1676 | 0.1662 | -0.8 % | +3.7 | +1.4 |
| team_tov  | 9324 | 0.1794 | 0.1779 | -0.9 % | +3.3 | -0.8 |
| total_points  | 4662 | 0.1707 | 0.1706 | -0.1 % | +0.3 | -0.5 |
| total_reb  | 4662 | 0.1808 | 0.1800 | -0.4 % | +3.0 | +1.2 |
| total_ast  | 4662 | 0.1654 | 0.1637 | -1.0 % | +1.5 | -0.7 |
| total_fg3m  | 4662 | 0.1713 | 0.1696 | -1.0 % | +3.7 | +0.9 |
| total_stl  | 4662 | 0.1799 | 0.1820 | +1.2 % | -2.6 | -5.7 |
| total_blk  | 3996 | 0.1745 | 0.1708 | -2.1 % | +5.0 | +0.8 |
| total_oreb  | 4662 | 0.1783 | 0.1779 | -0.2 % | +1.4 | -1.2 |
| total_tov  | 4662 | 0.1773 | 0.1787 | +0.8 % | -2.7 | -5.0 |
| total_timeouts  | 3996 | 0.1764 | 0.1592 | -9.8 % | +13.4 | +5.9 |
| period_total_points Q1 | 4662 | 0.1763 | 0.1761 | -0.1 % | -0.3 | -2.2 |
| period_total_points Q2 | 4662 | 0.1807 | 0.1799 | -0.4 % | +2.3 | +0.6 |
| period_total_points Q3 | 4662 | 0.1779 | 0.1783 | +0.2 % | -0.7 | -2.4 |
| period_total_points Q4 | 4662 | 0.1819 | 0.1812 | -0.3 % | +2.5 | +0.9 |
| period_total_points H1 | 4662 | 0.1774 | 0.1758 | -0.9 % | -0.5 | -1.7 |
| period_total_points H2 | 4662 | 0.1780 | 0.1762 | -1.0 % | -0.4 | -1.4 |
| period_signed_margin Q1 | 4662 | 0.1792 | 0.1787 | -0.3 % | +3.7 | +2.2 |
| period_signed_margin Q2 | 4662 | 0.1710 | 0.1700 | -0.6 % | +2.6 | +1.3 |
| period_signed_margin Q3 | 4662 | 0.1671 | 0.1647 | -1.4 % | +0.5 | -0.3 |
| period_signed_margin Q4 | 4662 | 0.1717 | 0.1671 | -2.7 % | -0.2 | -0.9 |
| period_signed_margin H1 | 4662 | 0.1711 | 0.1700 | -0.6 % | +2.6 | +1.3 |
| period_signed_margin H2 | 4662 | 0.1717 | 0.1670 | -2.7 % | -0.2 | -0.9 |
| period_margin Q1 | 4662 | 0.1967 | 0.1931 | -1.8 % | +5.0 | +3.3 |
| period_margin Q2 | 4662 | 0.1908 | 0.1895 | -0.7 % | +3.5 | +1.8 |
| period_margin Q3 | 4662 | 0.1863 | 0.1843 | -1.1 % | +2.7 | +0.8 |
| period_margin Q4 | 4662 | 0.1880 | 0.1873 | -0.4 % | -1.5 | -3.2 |
| period_margin H1 | 4662 | 0.1908 | 0.1895 | -0.7 % | +3.5 | +1.7 |
| period_margin H2 | 4662 | 0.1881 | 0.1874 | -0.4 % | -1.5 | -3.3 |

## Lot 4 : nouveaux paris (28/12/2026)

Script : `scripts/backtest_lot4.py`, matchs absents de l'entrainement. « Brier frequence
historique » = repondre toujours la frequence observee avant ces matchs : le calcul livre doit faire mieux.

### Stats d'equipe (point 13)

| Cas | Essais | Brier | Brier frequence historique | Brier modele neuf | Reel | Predit |
|---|---|---|---|---|---|---|
| lancers francs tentes | 7462 | 0.1735 | 0.1807 | 0.1673 | 48.9% | 46.1% |
| lancers francs reussis | 7462 | 0.1785 | 0.1846 | 0.1719 | 48.2% | 46.2% |
| tirs a 3 points tentes | 7462 | 0.1536 | 0.1869 | 0.1489 | 47.1% | 47.2% |
| paniers reussis | 7462 | 0.1684 | 0.1878 | 0.1662 | 45.7% | 47.2% |
| % a 2 points | 4264 | 0.1793 | 0.1807 | - | 60.2% | 59.9% |

### Points d'une equipe sur une periode (point 14)

| Cas | Essais | Brier | Brier frequence historique | Brier modele neuf | Reel | Predit |
|---|---|---|---|---|---|---|
| Q1 | 9212 | 0.1797 | 0.1861 | - | 46.0% | 44.8% |
| Q2 | 9212 | 0.1779 | 0.1825 | - | 47.2% | 48.2% |
| Q3 | 9212 | 0.1776 | 0.1842 | - | 47.7% | 46.1% |
| Q4 | 9212 | 0.1749 | 0.1785 | - | 45.3% | 45.9% |
| H1 | 9212 | 0.1775 | 0.1887 | - | 45.9% | 46.0% |
| H2 | 9212 | 0.1751 | 0.1851 | - | 47.6% | 46.5% |
| plus de 22 dans CHAQUE quart | 2610 | 0.2357 | 0.2500 | - | 49.4% | 47.6% |
| plus de 24 dans CHAQUE quart | 2610 | 0.2033 | 0.2160 | - | 31.6% | 30.5% |
| plus de 26 dans CHAQUE quart | 2610 | 0.1244 | 0.1319 | - | 15.6% | 16.5% |
| plus de 29 dans CHAQUE quart | 2610 | 0.0323 | 0.0333 | - | 3.4% | 4.4% |

### Devant a la fin de chaque quart-temps (point 16)

| Cas | Essais | Brier | Brier frequence historique | Brier modele neuf | Reel | Predit |
|---|---|---|---|---|---|---|
| loi jointe (service) | 2610 | 0.1616 | 0.1847 | - | 24.4% | 23.4% |
| quarts independants (rejete) | 2610 | 0.1889 | 0.1847 | - | 24.4% | 8.9% |

### Banc contre banc, 5 majeur contre 5 majeur (point 15)

| Cas | Essais | Brier | Brier frequence historique | Brier modele neuf | Reel | Predit |
|---|---|---|---|---|---|---|
| pts banc x1 | 834 | 0.2281 | 0.2479 | - | 45.2% | 49.7% |
| pts banc x1.5 | 834 | 0.1470 | 0.1529 | - | 18.8% | 21.0% |
| pts banc x2 | 834 | 0.0707 | 0.0754 | - | 8.2% | 9.4% |
| pts 5 majeur x1 | 834 | 0.2241 | 0.2500 | - | 51.2% | 50.2% |
| pts 5 majeur x1.5 | 834 | 0.0742 | 0.0809 | - | 8.9% | 7.5% |
| pts 5 majeur x2 | 834 | 0.0085 | 0.0083 | - | 0.8% | 1.0% |
| reb banc x1 | 834 | 0.2408 | 0.2478 | - | 45.2% | 47.1% |
| reb 5 majeur x1 | 834 | 0.2188 | 0.2504 | - | 49.4% | 49.4% |
| ast banc x1 | 834 | 0.2245 | 0.2465 | - | 43.9% | 45.8% |
| ast 5 majeur x1 | 834 | 0.2276 | 0.2494 | - | 47.5% | 48.5% |
| fg3m banc x1 | 834 | 0.2379 | 0.2466 | - | 43.9% | 44.9% |
| fg3m 5 majeur x1 | 834 | 0.2331 | 0.2495 | - | 47.8% | 47.4% |
| stl banc x1 | 834 | 0.2383 | 0.2410 | - | 40.5% | 43.2% |
| stl 5 majeur x1 | 834 | 0.2483 | 0.2492 | - | 46.4% | 45.0% |
| blk banc x1 | 834 | 0.2345 | 0.2334 | - | 37.1% | 40.6% |
| blk 5 majeur x1 | 834 | 0.2405 | 0.2411 | - | 39.8% | 42.7% |
| oreb banc x1 | 834 | 0.2431 | 0.2491 | - | 45.1% | 44.8% |
| oreb 5 majeur x1 | 834 | 0.2369 | 0.2502 | - | 47.4% | 46.4% |
| tov banc x1 | 834 | 0.2475 | 0.2482 | - | 45.0% | 44.2% |
| tov 5 majeur x1 | 834 | 0.2476 | 0.2476 | - | 45.1% | 45.4% |
| fga banc x1 | 834 | 0.2243 | 0.2498 | - | 48.1% | 48.7% |
| fga 5 majeur x1 | 834 | 0.2206 | 0.2514 | - | 49.5% | 48.3% |
| fg3a banc x1 | 834 | 0.2333 | 0.2495 | - | 47.8% | 47.6% |
| fg3a 5 majeur x1 | 834 | 0.2115 | 0.2500 | - | 49.6% | 49.9% |
| fgm banc x1 | 834 | 0.2330 | 0.2448 | - | 42.8% | 47.6% |
| fgm 5 majeur x1 | 834 | 0.2268 | 0.2500 | - | 48.4% | 47.9% |
| ftm banc x1 | 834 | 0.2296 | 0.2489 | - | 45.6% | 47.3% |
| ftm 5 majeur x1 | 834 | 0.2388 | 0.2501 | - | 49.9% | 48.6% |
| fta banc x1 | 834 | 0.2384 | 0.2496 | - | 45.9% | 47.9% |
| fta 5 majeur x1 | 834 | 0.2329 | 0.2508 | - | 50.0% | 49.4% |

### Decisions

- **Aucun modele entraine.** Un modele neuf pour les 4 stats d'equipe ne gagnerait que 1 a 4 % de Brier
  sur la composition des modeles existants : pas assez pour 4 modeles de plus a entretenir.
- **Devant a chaque quart-temps** : les scores cumules sont lies ; multiplier 4 chances independantes
  predisait 8,9 % pour 24,4 % reels, methode rejetee.
- **Banc et 5 majeur** : moyenne des 10 derniers matchs ramenee vers celle de la ligue. Contres et pertes de
  balle sont trop aleatoires : moyenne de la ligue seule (`BANC_SANS_HISTORIQUE`).
- **Total pair / impair** : constante 48,8 % / 51,2 % (3 119 matchs), cote site (`TOTAL_EVEN_RATE`).
- Piste : les paris existants « le banc marque plus de N » (BENCH_SUM, STARTERS_SUM) composent encore les
  modeles joueurs ; la moyenne des derniers matchs y ferait sans doute mieux aussi. Non mesure en detail.
- Limite connue : `period_signed_margin` est additif, il predit presque le meme ecart au Q1 qu'en fin de match
  (pente reel / predit : 0,65 au Q1, 1,1 au Q2, 1,6 au Q3, 1,8 au Q4, stable sur les deux moities du test).
  Corriger ces pentes ne change pas « devant a chaque quart-temps » (0,1784 -> 0,1781) ; sur l'ecart d'un seul
  quart-temps le gain serait de 1,8 % (Q1) a 3,2 % (Q4), nul au Q2. Non applique : a reprendre avec un
  modele par periode.
