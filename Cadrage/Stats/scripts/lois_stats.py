"""Lois de probabilite partagees par le service et le banc d'essai (28/12/2026, lot 3
du chantier "probas des paris persos").

Trois corrections, toutes mesurees par scripts/backtest_probas.py sur des matchs jamais
vus par les modeles :
1. DEMI-POINT -- une stat entiere approchee par une loi normale : P(X > 24) commence a
   24,5, P(X < 24) finit a 23,5. "Moins de N" n'est donc pas le complement de "plus de N"
   (N pile ne gagne ni l'un ni l'autre).
2. DISPERSION -- l'ecart-type des 10 derniers matchs est trop bruite et trop petit. Variance
   = a + b x moyenne predite + c x variance des 20 derniers matchs (coefficients appris
   sur 2025-26, verifies sur 2026-27). Stats rares : binomiale negative, un peu plus
   etalee que Poisson.
3. CHANCE DE JOUER -- un joueur absent perd son pari, quel que soit le sens. Aucune
   source de blessures dans ce projet : la chance de jouer vient des matchs recents de
   son equipe qu'il a disputes ou manques."""
import math

from scipy.stats import multivariate_normal, nbinom, norm, poisson

# Stats dont la valeur n'est PAS un entier : pas de demi-point.
STATS_CONTINUES = {"min"}

# Variance = a + b x moyenne + c x (ecart-type des 20 derniers matchs)^2.
DISPERSION = {
    "pts": (8.24, 1.944, 0.210),
    "reb": (0.594, 0.882, 0.353),
    "ast": (0.118, 0.990, 0.262),
    "fga": (3.381, 0.794, 0.271),
    "fg3a": (0.625, 0.768, 0.261),
    "min": (26.54, 0.0, 0.414),
    "plus_minus": (72.843, 0.0, 0.491),
}

# Surdispersion des stats comptees rares : variance = m + phi x m^2.
SURDISPERSION = {"fg3m": 0.096, "stl": 0.162, "blk": 0.154, "oreb": 0.122, "tov": 0.029}

# Equipes et matchs : ecart-type des erreurs du modele sur des matchs qu'il n'a PAS appris
# (1re moitie de ces matchs ; verifie sur la 2de). Le "resid_std" enregistre avec chaque
# modele vient des matchs appris : trop petit, et unique pour toutes les periodes.
ECART_TYPE_EQUIPE = {
    "team_pts": 11.49, "team_reb": 6.29, "team_ast": 4.70, "team_fg3m": 3.62, "team_stl": 2.89,
    "team_blk": 2.31, "team_oreb": 3.86, "team_fga": 6.50, "team_tov": 3.68,
    # Lot 4 : composees avec les modeles existants (voir _team_stat_mean_scale).
    "team_fta": 7.08, "team_ftm": 5.93, "team_fg3a": 6.11, "team_fgm": 5.15,
    "total_points": 19.19, "total_reb": 8.87, "total_ast": 6.59, "total_fg3m": 4.98, "total_stl": 4.24,
    "total_blk": 3.31, "total_oreb": 5.45, "total_tov": 5.43, "total_timeouts": 1.83,
}
# Ecarts CUMULES a la fin de la periode (Q2 = H1, Q4 = H2) ; totaux de la periode seule.
ECART_TYPE_PERIODE = {
    "period_total_points": {"Q1": 8.78, "Q2": 9.57, "Q3": 9.51, "Q4": 9.66, "H1": 12.17, "H2": 13.47},
    "period_signed_margin": {"Q1": 8.06, "Q2": 10.45, "Q3": 12.48, "Q4": 13.46, "H1": 10.45, "H2": 13.46},
    # Points d'UNE equipe sur la periode = part de la periode x points du match (lot 4).
    "period_team_points": {"Q1": 6.06, "Q2": 6.54, "Q3": 6.28, "Q4": 6.37, "H1": 8.36, "H2": 8.60},
    "period_margin": {"Q1": 5.15, "Q2": 7.08, "Q3": 8.69, "Q4": 9.56, "H1": 7.08, "H2": 9.56},
}

# Lien entre les ecarts CUMULES a la fin des 4 quarts : une equipe devant apres Q1 l'est plus
# souvent ensuite. Les traiter comme independants donne 8,5 % de "devant 4 fois" au lieu de 24,8 %.
CORRELATION_ECARTS_CUMULES = [
    [1.0, 0.571, 0.417, 0.307],
    [0.571, 1.0, 0.749, 0.599],
    [0.417, 0.749, 1.0, 0.796],
    [0.307, 0.599, 0.796, 1.0],
]

# Banc et 5 majeur d'une equipe (2025-26 et 2026-27) : (moyenne, ecart-type de l'erreur) du
# banc, puis du 5 majeur, puis correlation entre les deux equipes du match.
BANC_ET_CINQ = {
    "pts": (36.6, 12.33, 78.4, 14.44, 0.13),
    "reb": (16.1, 5.42, 27.7, 6.32, 0.0),
    "ast": (8.5, 3.66, 17.9, 4.54, 0.0),
    "fg3m": (4.9, 2.56, 8.4, 3.22, 0.0),
    "stl": (3.3, 2.15, 5.2, 2.41, 0.0),
    "blk": (1.9, 1.48, 3.0, 1.93, 0.0),
    "oreb": (4.6, 2.70, 6.7, 3.13, 0.0),
    "tov": (4.6, 2.51, 9.2, 3.17, 0.08),
    "fga": (29.7, 7.84, 59.2, 8.72, 0.19),
    "fg3a": (13.9, 4.69, 23.2, 5.40, 0.05),
    "fgm": (13.4, 4.68, 28.3, 5.53, 0.10),
    "ftm": (4.9, 3.53, 13.4, 5.35, 0.10),
    "fta": (6.5, 4.36, 17.0, 6.28, 0.12),
}
# Poids des 10 derniers matchs face a la moyenne de la ligue.
POIDS_RECENT_BANC = 0.7
# Trop aleatoires : les derniers matchs font moins bien que la frequence historique.
BANC_SANS_HISTORIQUE = {"blk", "tov"}

# Regression logistique apprise sur 2021-22 a 2024-25 (joueurs vus dans les 15 derniers matchs de l'equipe).
_JOUE = {"constante": -2.403, "present_dernier": 0.941, "serie_absences": -0.964, "part": 1.820, "minutes": 0.596}
FENETRE_PRESENCE = 15
# Un pari qui nomme un joueur absent depuis longtemps annonce en general son retour : sur
# les paris reels, environ 4 sur 10 de ces joueurs ont joue, contre 1 sur 10 dans l'historique.
PLANCHER_JOUEUR_NOMME = 0.30


def borne(seuil: float, comparison: str, entier: bool = True) -> float:
    """Borne continue d'un seuil STRICT. Un seuil deja en demi reste inchange."""
    if not entier:
        return float(seuil)
    return math.floor(seuil) + 0.5 if comparison != "UNDER" else math.ceil(seuil) - 0.5


def proba_normale(seuil: float, moyenne: float, ecart: float, comparison: str = "OVER", entier: bool = True) -> float:
    b = borne(seuil, comparison, entier)
    return float(norm.cdf(b, loc=moyenne, scale=ecart) if comparison == "UNDER" else norm.sf(b, loc=moyenne, scale=ecart))


def proba_comptage(seuil: float, moyenne: float, comparison: str = "OVER", phi: float = 0.0) -> float:
    m = max(moyenne, 0.01)
    loi = nbinom(1 / phi, 1 / (1 + phi * m)) if phi > 1e-6 else poisson(m)
    return float(loi.cdf(math.ceil(seuil) - 1) if comparison == "UNDER" else loi.sf(math.floor(seuil)))


def variance_comptage(moyenne: float, phi: float = 0.0) -> float:
    m = max(moyenne, 0.0)
    return m + phi * m * m


def ecart_type(stat: str, moyenne: float, ecart10, ecart20, repli: float, plancher: float) -> float:
    """ecart20 absent (moins de 2 matchs) : repli = ecart-type global du modele."""
    coefs = DISPERSION.get(stat)
    if coefs is None:
        e = ecart10 if ecart10 is not None and not math.isnan(ecart10) else repli
        return max(float(e), plancher)
    e20 = ecart20 if ecart20 is not None and not math.isnan(ecart20) else repli
    a, b, c = coefs
    return max(math.sqrt(a + b * max(moyenne, 0.0) + c * e20 ** 2), plancher)


def ecart_type_equipe(modele: str, repli: float, period: str | None = None, plancher: float = 0.5) -> float:
    connu = ECART_TYPE_PERIODE.get(modele, {}).get(period) if period else ECART_TYPE_EQUIPE.get(modele)
    return max(float(repli if connu is None else connu), plancher)


def proba_devant_a_chaque_quart(ecarts_predits: list[float]) -> float:
    """Devant (au moins 1 point) a la fin de Q1, Q2, Q3 ET Q4. Graine fixe : l'integrale est
    estimee par tirage, deux appels identiques doivent donner la meme valeur."""
    sd = [ECART_TYPE_PERIODE["period_signed_margin"][q] for q in ("Q1", "Q2", "Q3", "Q4")]
    cov = [[CORRELATION_ECARTS_CUMULES[i][j] * sd[i] * sd[j] for j in range(4)] for i in range(4)]
    p = multivariate_normal(mean=[0.0] * 4, cov=cov, seed=0).cdf([m - 0.5 for m in ecarts_predits])
    return min(max(float(p), 0.0), 1.0)


def moyenne_banc_ou_cinq(stat: str, banc: bool, recents: list[float]) -> float:
    ligue = BANC_ET_CINQ[stat][0 if banc else 2]
    if not recents or stat in BANC_SANS_HISTORIQUE:
        return ligue
    poids = POIDS_RECENT_BANC * min(len(recents) / 5, 1.0)
    return ligue + poids * (sum(recents) / len(recents) - ligue)


def proba_banc_ou_cinq_contre(
    stat: str, banc: bool, moyenne: float, moyenne_adverse: float, multiplicateur: float, comparison: str = "OVER",
) -> float:
    """P(banc de l'equipe > multiplicateur x banc adverse), ou 5 majeur contre 5 majeur."""
    sd, rho = BANC_ET_CINQ[stat][1 if banc else 3], BANC_ET_CINQ[stat][4]
    ecart = sd * math.sqrt(1 + multiplicateur ** 2 - 2 * rho * multiplicateur)
    # « au moins 2 fois plus » arrive en 1,999999 (OVER) ou 2,000001 (UNDER) : l'egalite est gagnee.
    rond = round(multiplicateur)
    entier = abs(multiplicateur - rond) < 1e-4
    seuil = 0 if not entier or multiplicateur == rond else (-1 if comparison == "OVER" else 1)
    return proba_normale(seuil, moyenne - multiplicateur * moyenne_adverse, ecart, comparison, entier=entier)


def chance_de_jouer(presences: list[bool], minutes_moyennes: float) -> float:
    """presences : un booleen par match recent de l'equipe, du plus ANCIEN au plus recent."""
    fenetre = list(presences)[-FENETRE_PRESENCE:]
    serie = 0
    for present in reversed(fenetre):
        if present:
            break
        serie += 1
    # Part calculee depuis sa premiere apparition : une recrue n'est pas "absente" avant son arrivee.
    depuis = fenetre[fenetre.index(True):] if True in fenetre else []
    part = (sum(depuis) + 0.9 * 3) / (len(depuis) + 3)
    z = (
        _JOUE["constante"]
        + _JOUE["present_dernier"] * (serie == 0)
        + _JOUE["serie_absences"] * math.log1p(min(serie, 10))
        + _JOUE["part"] * part
        + _JOUE["minutes"] * math.log(min(max(minutes_moyennes, 3.0), 40.0))
    )
    return 1 / (1 + math.exp(-z))
