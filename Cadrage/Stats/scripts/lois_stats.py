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

from scipy.stats import nbinom, norm, poisson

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
    "total_points": 19.19, "total_reb": 8.87, "total_ast": 6.59, "total_fg3m": 4.98, "total_stl": 4.24,
    "total_blk": 3.31, "total_oreb": 5.45, "total_tov": 5.43, "total_timeouts": 1.83,
}
# Ecarts CUMULES a la fin de la periode (Q2 = H1, Q4 = H2) ; totaux de la periode seule.
ECART_TYPE_PERIODE = {
    "period_total_points": {"Q1": 8.78, "Q2": 9.57, "Q3": 9.51, "Q4": 9.66, "H1": 12.17, "H2": 13.47},
    "period_signed_margin": {"Q1": 8.06, "Q2": 10.45, "Q3": 12.48, "Q4": 13.46, "H1": 10.45, "H2": 13.46},
    "period_margin": {"Q1": 5.15, "Q2": 7.08, "Q3": 8.69, "Q4": 9.56, "H1": 7.08, "H2": 9.56},
}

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
