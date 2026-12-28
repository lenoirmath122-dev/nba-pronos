"""
Equivalent Supabase (sans etat) de find_player()/find_team()/build_context()
dans scripts/tester_modele.py -- utilise par le service deploye (app.py),
qui ne touche plus nba.db du tout (architecture B, §22-23 projet-data-nba.md).
Reutilise minutes_to_float()/strip_accents() telles quelles (aucune
duplication de cette logique).

Les 3 tables (stats_equipes/stats_joueurs/stats_box_scores) sont peuplees
par backfill_supabase.py (une fois) puis tenues a jour par le rafraichissement
quotidien (pas encore ecrit, voir GAPS_OUVERTS.md).
"""

import math
import re
import sys
from collections import Counter
from datetime import date, timedelta
from itertools import product
from pathlib import Path

import numpy as np
import pandas as pd

SCRIPTS_DIR = Path(__file__).resolve().parent.parent / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from model_cache import load_model  # noqa: E402
from scipy.integrate import quad  # noqa: E402
from scipy.stats import betabinom, binom, norm  # noqa: E402

from tester_modele import (  # noqa: E402
    CLASSIFIER_STATS,
    COMPOSED_STATS,
    MIN_SCALE,
    MODELS_DIR,
    PCT_STATS,
    REGRESSION_STATS,
    minutes_to_float,
    normalize_suffix,
    resolve_stat,
    run_classifier,
    run_pct,
    run_regression,
    strip_accents,
)
from lois_stats import (  # noqa: E402
    BANC_ET_CINQ,
    FENETRE_PRESENCE,
    PLANCHER_JOUEUR_NOMME,
    STATS_CONTINUES,
    SURDISPERSION,
    borne,
    chance_de_jouer,
    ecart_type,
    ecart_type_equipe,
    moyenne_banc_ou_cinq,
    proba_banc_ou_cinq_contre,
    proba_comptage,
    proba_devant_a_chaque_quart,
    proba_normale,
    variance_comptage,
)
from build_features import CORE_MINUTES_SHARE, TEAM_COUNTING_STATS  # noqa: E402
from train_home_win_model import BASE_FEATURE_COLS, FEATURE_COLS  # noqa: E402
from series_probability import simulate_series_with_stat  # noqa: E402


PAGE_SIZE = 1000  # limite par defaut de PostgREST (meme constante que
# service/refresh_daily.py::fetch_all_rows -- dupliquee ici plutot
# qu'importee, refresh_daily.py n'est pas copie dans l'image Cloud Run,
# cf. Dockerfile) -- toute lecture "table entiere" sans .range() se
# tronque silencieusement a 1000 lignes.

# Stats couvertes par "vs_adversaire_{stat}_moy" (build_context() ci-dessous,
# generalise le 02/09/2026, GAPS_OUVERTS.md) -- "pts" (deja present) + les 8
# stats de train_stat_model.py::VS_ADVERSAIRE_STATS. Dupliquee ici plutot
# qu'importee de train_stat_model.py -- meme raison EXACTE que PAGE_SIZE
# ci-dessus, ce script n'est pas copie dans l'image Cloud Run (cf. Dockerfile,
# bug reel du 02/09/2026 avec tuning.py : un import manquant de l'image fait
# planter le service au demarrage).
VS_ADVERSAIRE_STATS = ("pts", "reb", "ast", "fg3m", "stl", "blk", "fga", "fg3a", "oreb", "tov")


def fetch_all_rows(query_builder, key: tuple) -> list:
    """Recupere TOUTES les lignes en paginant avec .range() -- query_builder
    est une fonction (start, end) -> reponse PostgREST, pour composer
    .select()/.eq() avant de paginer.

    key : colonnes de la cle primaire, OBLIGATOIRES dans le .select(). Sans
    ordre total, PostgreSQL peut changer de plan d'une page a l'autre : les
    pages se recouvrent (matchs comptes double, d'autres absents), cause des
    probas instables corrigee le 28/12/2026. Une insertion concurrente peut
    encore decaler les pages : doublon -> on relit une fois, puis on refuse."""
    for attempt in range(2):
        rows: list = []
        start = 0
        while True:
            query = query_builder(start, start + PAGE_SIZE - 1)
            for column in key:
                query = query.order(column)
            page = query.execute().data
            rows.extend(page)
            if len(page) < PAGE_SIZE:
                break
            start += PAGE_SIZE
        if len({tuple(r[c] for c in key) for r in rows}) == len(rows):
            return rows
    raise ValueError(f"Lecture paginee incoherente : lignes en double sur {key}, meme apres une 2e lecture.")


# Bilan des probas du 12/11/2026 : stats_box_scores contient aussi des matchs
# de PRESAISON (game_id "001...", importes a la main pour tester la resolution
# des paris) et potentiellement du All-Star ("003..."), ranges dans la saison
# reguliere. Sans ce filtre, les 10 derniers matchs d'un joueur en debut de
# saison incluaient des matchs a 15 minutes (Zion 20+ : 11 % le 22/10, 44 % le
# 09/11) et le bassin _team_rotation se remplissait de joueurs du camp.
# Les modeles sont entraines sans ces matchs : on les exclut de TOUTES les
# lectures de stats_box_scores du service.
NON_NBA_GAME_ID_PREFIXES = ("001", "003")


def _nba_games_only(query):
    """Exclut presaison et All-Star d'une requete stats_box_scores (apres .select())."""
    for prefix in NON_NBA_GAME_ID_PREFIXES:
        query = query.filter("game_id", "not.like", f"{prefix}*")
    return query


def _before(query, as_of_date):
    """Borne une requete stats_box_scores aux matchs anterieurs a as_of_date
    (date NBA du match vise, heure de New York). None = pas de borne."""
    return query if as_of_date is None else query.lt("game_date", str(as_of_date))


def _name_key(name: str) -> str:
    key = re.sub(r"[.'’]", "", normalize_suffix(strip_accents(name)))
    return " ".join(key.replace("-", " ").split())


def find_player(client, query: str) -> tuple:
    # Bug reel corrige le 22/08/2026 (signale par l'utilisateur -- "Zaccharie
    # Risacher" jamais trouve malgre l'orthographe correcte en base) : sans
    # pagination, stats_joueurs (1052 lignes au 22/08/2026, > 1000) se
    # tronquait silencieusement aux 1000 premieres -- meme bug deja corrige
    # dans refresh_daily.py::known_game_ids, jamais applique ici.
    #
    # "id:2544" : identifiant NBA deja resolu a la soumission (recalcul au coup
    # d'envoi, 28/12/2026) -- aucune recherche par nom.
    if query.startswith("id:"):
        player_id = int(query[3:])
        return player_id, f"player_id={player_id}"
    rows = fetch_all_rows(
        lambda start, end: client.table("stats_joueurs").select("player_id, first_name, family_name").range(start, end),
        key=("player_id",),
    )
    df = pd.DataFrame(rows)
    df["full_name"] = df["first_name"] + " " + df["family_name"]
    # Ponctuation ignoree des deux cotes : "Shannon Jr." etait introuvable,
    # la base ecrit "Shannon Jr" (28/12/2026) ; idem "C.J." / "CJ".
    needle = _name_key(query)
    matches = df[df["full_name"].apply(lambda n: needle in _name_key(n))]
    if matches.empty:
        raise ValueError(f"Aucun joueur trouvé pour \"{query}\" -- verifie l'orthographe.")
    if len(matches) > 1:
        options = "\n".join(f"  {r.player_id}  {r.full_name}" for r in matches.itertuples())
        raise ValueError(f"Plusieurs joueurs correspondent a \"{query}\" -- relance avec joueur_id :\n{options}")
    r = matches.iloc[0]
    return int(r.player_id), r.full_name


def find_team(client, query: str) -> tuple:
    # stats_equipes ne fait que 30 lignes aujourd'hui (largement sous 1000),
    # mais meme pagination que find_player() par coherence/prudence plutot
    # que de laisser un 2e appel non pagine a cote du 1er corrige.
    rows = fetch_all_rows(
        lambda start, end: client.table("stats_equipes").select("team_id, tricode, city, name").range(start, end),
        key=("team_id",),
    )
    df = pd.DataFrame(rows)
    df["full_name"] = df["city"] + " " + df["name"]
    needle = strip_accents(query)
    matches = df[
        df["tricode"].apply(lambda t: needle in strip_accents(t))
        | df["full_name"].apply(lambda n: needle in strip_accents(n))
    ]
    if matches.empty:
        raise ValueError(f"Aucune equipe trouvee pour \"{query}\".")
    if len(matches) > 1:
        options = "\n".join(f"  {r.tricode}  {r.full_name}" for r in matches.itertuples())
        raise ValueError(f"Plusieurs equipes correspondent a \"{query}\" :\n{options}")
    r = matches.iloc[0]
    return int(r.team_id), r.full_name


def build_context(client, player_id: int, opponent_id, is_home: int, rest_days: int, as_of_date=None) -> tuple:
    """Meme contrat que build_context() dans tester_modele.py (memes cles de
    contexte, meme fenetre de 10 derniers matchs REELEMENT connus) -- source
    Supabase (stats_box_scores) au lieu de nba.db local.

    as_of_date : seuls les matchs STRICTEMENT anterieurs comptent (28/12/2026).
    Sans cette borne, un pari recalcule apres le match lisait son propre resultat."""
    rows = (
        _before(_nba_games_only(client.table("stats_box_scores")
        .select("game_date, minutes, pts, reb, ast, fg3m, stl, blk, plus_minus, "
                 "ftm, fta, fgm, fga, fg3a, oreb, tov, pf, ts_pct, usg_pct, games_played_season_avant")), as_of_date)
        .eq("player_id", player_id)
        .order("game_date", desc=True)
        .limit(20)
        .execute()
        .data
    )
    if not rows:
        raise ValueError(f"Aucun match trouve en base pour ce joueur (player_id={player_id}).")
    # 20 matchs pour la dispersion (lois_stats.ecart_type), 10 pour tout le reste.
    recent20 = pd.DataFrame(rows)
    recent20["game_date"] = pd.to_datetime(recent20["game_date"])
    recent20["minutes_f"] = recent20["minutes"].apply(minutes_to_float)
    recent = recent20.head(10).copy()
    last5 = recent.head(5)

    context = {
        "is_home": is_home,
        "rest_days": rest_days,
        "is_back_to_back": int(rest_days == 1),
        "games_played_season_avant": int(recent["games_played_season_avant"].iloc[0]) + 1,
        "ts_pct_moy5": last5["ts_pct"].mean(),
        "usg_pct_moy5": last5["usg_pct"].mean(),
        "matchs_manques_depuis_dernier": 0,
    }
    # "plus_minus" ajoutee au groupe standard le 24/08/2026 (chantier
    # "petits gains groupes", GAPS_OUVERTS.md) -- avant, seul plus_minus_moy5
    # etait calcule a part (feature partagee par d'autres modeles) ;
    # plus_minus_moy10 manquait, necessaire pour le NOUVEAU modele
    # plus_minus.joblib (ses propres features, comme pts/reb/etc).
    for stat, col in (
        ("pts", "pts"), ("reb", "reb"), ("ast", "ast"), ("fg3m", "fg3m"),
        ("stl", "stl"), ("blk", "blk"), ("min", "minutes_f"),
        ("fta", "fta"), ("fga", "fga"), ("fg3a", "fg3a"), ("oreb", "oreb"), ("tov", "tov"), ("pf", "pf"),
        ("plus_minus", "plus_minus"),
    ):
        context[f"{stat}_moy5"] = last5[col].mean()
        context[f"{stat}_moy10"] = recent[col].mean()

    context["ftm_sum10"], context["fta_sum10"] = recent["ftm"].sum(), recent["fta"].sum()
    context["fgm_sum10"], context["fga_sum10"] = recent["fgm"].sum(), recent["fga"].sum()
    context["fg3m_sum10"], context["fg3a_sum10"] = recent["fg3m"].sum(), recent["fg3a"].sum()

    # "vs_adversaire_{stat}_moy" generalise le 02/09/2026 (GAPS_OUVERTS.md,
    # chantier "nouvelles features") -- avant, seule "pts" etait calculee ici
    # (prerequis critique note dans GAPS_OUVERTS.md : sans ce changement, un
    # modele entraine avec cette feature recevrait NaN en production, meme
    # si build_features.py/train_stat_model.py sont a jour). UNE SEULE
    # requete Supabase pour les 9 stats (pas 9 appels separes) -- meme
    # historique complet vs cet adversaire precis, deja recupere par
    # colonne unique avant ce changement.
    if opponent_id is not None:
        vs_adv = (
            _before(_nba_games_only(client.table("stats_box_scores")
            .select(", ".join(VS_ADVERSAIRE_STATS))), as_of_date)
            .eq("player_id", player_id)
            .eq("opponent_team_id", opponent_id)
            .execute()
            .data
        )
        for stat in VS_ADVERSAIRE_STATS:
            values = [r[stat] for r in vs_adv if r[stat] is not None]
            context[f"vs_adversaire_{stat}_moy"] = float(np.mean(values)) if values else np.nan
        context["vs_adversaire_nb_matchs"] = len(vs_adv)
    else:
        for stat in VS_ADVERSAIRE_STATS:
            context[f"vs_adversaire_{stat}_moy"] = np.nan
        context["vs_adversaire_nb_matchs"] = 0

    ecarttypes = {}
    for stat, col in (
        ("pts", "pts"), ("reb", "reb"), ("ast", "ast"), ("fg3m", "fg3m"),
        ("stl", "stl"), ("blk", "blk"), ("min", "minutes_f"),
        ("fga", "fga"), ("fg3a", "fg3a"), ("oreb", "oreb"), ("tov", "tov"), ("pf", "pf"),
        ("plus_minus", "plus_minus"),
    ):
        ecarttypes[stat] = recent[col].std()
        ecarttypes[f"{stat}_20"] = recent20[col].std()

    return context, ecarttypes, recent


def _latest_known_season(seasons_known) -> str:
    """Derniere saison REELEMENT connue en base (celle avec le plus grand
    "annee de debut" parmi seasons_known) -- utilisee comme "saison en
    cours" par defaut au lieu d'une regle purement calendaire (ex.
    current_season_label() de service/refresh_daily.py, PAS importable ici
    -- pas copie dans l'image Cloud Run, cf. Dockerfile).

    Bug reel trouve le 23/08/2026 en testant un vrai pari serie pendant
    l'intersaison : une regle calendaire ("a partir d'aout, on est deja sur
    la saison suivante") deduisait "2026-27" pour un as_of_date au 23/08 --
    une saison qui n'a pas encore commence, 0 match connu, continuite
    d'effectif incalculable (garde-fou de compute_home_win_proba() refusant
    a raison de deviner). La derniere saison CONNUE (avec de vraies donnees)
    est le contexte le plus utile independamment de la date calendaire du
    jour -- correct aussi bien en cours de saison (la derniere connue EST la
    saison en cours, deja synchronisee au jour le jour par refresh_daily.py)
    qu'en pleine intersaison (retombe sur la derniere saison terminee,
    seule option avec de vraies donnees)."""
    def start_year(s):
        return int(s.split("-")[0])

    return max(seasons_known, key=start_year)


def _prior_season(seasons_known, target_season: str):
    """Saison immediatement anterieure a target_season parmi celles connues
    -- comparaison sur l'annee de debut ("2024-25" -> 2024), pas sur l'ordre
    alphabetique (qui coinciderait ici mais serait fragile). None si aucune
    saison anterieure n'est connue (1ere saison de donnees)."""
    def start_year(s):
        return int(s.split("-")[0])

    candidates = [s for s in seasons_known if start_year(s) < start_year(target_season)]
    return max(candidates, key=start_year) if candidates else None


def _team_roster_continuity(client, team_id: int, season: str, seasons_known, as_of_date) -> float:
    """Equivalent Supabase de compute_roster_continuity() (build_features.py),
    reduit a une SEULE equipe et aux 2 seules saisons utiles (prealable +
    cible) -- au lieu de toute la base. Meme regle : "coeur d'effectif" =
    joueurs couvrant CORE_MINUTES_SHARE des minutes de la SAISON PRECEDENTE
    par ordre decroissant ; continuite = part des minutes de la saison EN
    COURS deja jouees par des joueurs qui en faisaient partie. NaN si pas de
    saison anterieure connue ou si l'equipe n'a pas encore joue cette saison
    (memes cas que la version originale)."""
    prior = _prior_season(seasons_known, season)
    if prior is None:
        return np.nan

    rows = fetch_all_rows(
        lambda start, end: _nba_games_only(client.table("stats_box_scores")
        .select("game_id, player_id, minutes, season"))
        .eq("team_id", team_id)
        .in_("season", [prior, season])
        .lt("game_date", str(as_of_date))
        .range(start, end),
        key=("game_id", "player_id"),
    )
    if not rows:
        return np.nan
    df = pd.DataFrame(rows)
    df["minutes_f"] = df["minutes"].apply(minutes_to_float)

    prior_totals = df[df["season"] == prior].groupby("player_id")["minutes_f"].sum().sort_values(ascending=False)
    if prior_totals.empty:
        return np.nan
    total_prior = prior_totals.sum()
    if total_prior <= 0:
        core = set()
    else:
        cum_share = prior_totals.cumsum() / total_prior
        cutoff = int((cum_share < CORE_MINUTES_SHARE).sum()) + 1  # inclut le joueur qui franchit le seuil
        core = set(prior_totals.index[:cutoff])

    current = df[df["season"] == season]
    if current.empty:
        return np.nan
    total_minutes = current["minutes_f"].sum()
    if total_minutes <= 0:
        return np.nan
    core_minutes = current[current["player_id"].isin(core)]["minutes_f"].sum()
    return core_minutes / total_minutes


def build_team_context(client, team_id: int, opponent_id: int, as_of_date, season: str | None = None) -> dict:
    """Les 21 features BASE_FEATURE_COLS (train_home_win_model.py) pour
    team_id + 4 features par stat d'equipe (reb/ast/fg3m/stl/blk, {stat}_pour/
    {stat}_contre moy5/10 -- reb ajoutee 23/08/2026 en pilote, ast/fg3m/stl/
    blk generalisees dans la foulee, meme geste -- non utilisees par
    home_win/total_points, presentes ici quand meme : cette fonction reste LA
    seule construction de contexte equipe, tout modele qui en a besoin
    (team_{stat}, total_{stat}) pioche dans le meme dict plutot que d'en
    recalculer un a part), calculees EN DIRECT
    depuis stats_box_scores -- equivalent
    Supabase de build_team_games()/add_team_rolling_features()
    (build_features.py), sans etat precalcule (meme philosophie que
    build_context() ci-dessus pour les joueurs), reduit a UNE SEULE equipe
    par appel.

    2 requetes suffisent pour l'historique propre a l'equipe : team_id=X
    (ses propres points/ratings/pace, ET l'adversaire de chaque match, deja
    stocke ligne par ligne -- sert aussi aux confrontations directes) et
    opponent_team_id=X (les points marques par l'adversaire a chacun de ces
    matchs -- donne les points ENCAISSES par X, sans avoir besoin de
    connaitre l'identite de l'adversaire a l'avance).

    Contrairement a l'entrainement (shift(1) pour ne jamais fuiter le
    resultat du match cible dans ses propres features, necessaire puisque ce
    match EST dans les donnees d'entrainement) : aucun shift ici, tous les
    matchs recuperes sont deja joues, le match a predire n'existe pas encore
    en base.

    as_of_date : date du match a predire (str ISO ou Timestamp) -- sert a
    calculer rest_days par rapport au dernier match REELEMENT connu. season :
    "2024-25" style, deduite de la DERNIERE saison connue en base pour cette
    equipe si omise (voir _latest_known_season -- PAS une regle calendaire
    sur as_of_date, casse pendant l'intersaison reelle).
    """
    # "reb" ajoute en 1er (23/08/2026, paris equipe piece (a) suite --
    # rebonds d'equipe), ast/fg3m/stl/blk generalises dans la foulee, MEME
    # patron que "pts" a chaque fois (memes colonnes deja dans stats_box_scores).
    own_rows = fetch_all_rows(
        lambda start, end: _nba_games_only(client.table("stats_box_scores")
        .select(
            "game_id, player_id, game_date, season, opponent_team_id, "
            f"{', '.join(TEAM_COUNTING_STATS)}, off_rating, def_rating, net_rating, pace"
        ))
        .eq("team_id", team_id)
        .lt("game_date", str(as_of_date))
        .range(start, end),
        key=("game_id", "player_id"),
    )
    if not own_rows:
        raise ValueError(f"Aucun match trouve en base pour cette equipe (team_id={team_id}).")
    own = pd.DataFrame(own_rows)
    if season is None:
        season = _latest_known_season(own["season"].unique())
    # Bug reel trouve le 24/08/2026 (chantier "% tir equipe") : ce .agg()
    # etait code en dur (pts/reb/ast/fg3m/stl/blk/oreb un par un) au lieu
    # d'etre genere depuis TEAM_COUNTING_STATS comme opp_totals juste en
    # dessous -- silencieusement plafonne a 7 stats, cassait meme les
    # endpoints DEJA en prod (/predict-team-stat) des que TEAM_COUNTING_STATS
    # gagnait une 8e entree (fga/fgm/fta/ftm/fg3a). Rendu dynamique pour de bon.
    agg_kwargs = {
        "game_date": ("game_date", "first"),
        "opponent_team_id": ("opponent_team_id", "first"),
        "off_rating": ("off_rating", "mean"),
        "def_rating": ("def_rating", "mean"),
        "net_rating": ("net_rating", "mean"),
        "pace": ("pace", "mean"),
    }
    agg_kwargs.update({f"team_{s}": (s, "sum") for s in TEAM_COUNTING_STATS})
    team_games = own.groupby(["game_id", "season"], as_index=False).agg(**agg_kwargs)
    team_games["game_date"] = pd.to_datetime(team_games["game_date"])

    opp_rows = fetch_all_rows(
        lambda start, end: _nba_games_only(client.table("stats_box_scores")
        .select(f"game_id, player_id, {', '.join(TEAM_COUNTING_STATS)}"))
        .eq("opponent_team_id", team_id)
        .lt("game_date", str(as_of_date))
        .range(start, end),
        key=("game_id", "player_id"),
    )
    opp_totals = pd.DataFrame(opp_rows).groupby("game_id", as_index=False)[TEAM_COUNTING_STATS].sum().rename(
        columns={s: f"opp_{s}" for s in TEAM_COUNTING_STATS}
    )
    team_games = team_games.merge(opp_totals, on="game_id", how="inner")
    team_games["win"] = (team_games["team_pts"] > team_games["opp_pts"]).astype(int)
    team_games["margin"] = team_games["team_pts"] - team_games["opp_pts"]
    team_games = team_games.sort_values("game_date", ascending=False).reset_index(drop=True)

    as_of_date = pd.Timestamp(as_of_date)
    rest_days = (as_of_date - team_games["game_date"].iloc[0]).days

    last5, last10 = team_games.head(5), team_games.head(10)
    context = {
        "rest_days": rest_days,
        "is_back_to_back": int(rest_days == 1),
        "games_played_season_avant": int((team_games["season"] == season).sum()),
    }
    stat_pairs = [("pts_pour", "team_pts"), ("pts_contre", "opp_pts"), ("victoires_pct", "win")]
    for s in TEAM_COUNTING_STATS:
        if s == "pts":
            continue
        stat_pairs += [(f"{s}_pour", f"team_{s}"), (f"{s}_contre", f"opp_{s}")]
    stat_pairs += [
        ("off_rating", "off_rating"), ("def_rating", "def_rating"),
        ("net_rating", "net_rating"), ("pace", "pace"),
    ]
    for stat, col in stat_pairs:
        context[f"{stat}_moy5"] = last5[col].mean()
        context[f"{stat}_moy10"] = last10[col].mean()

    h2h = team_games[team_games["opponent_team_id"] == opponent_id]
    context["confrontations_directes_nb"] = len(h2h)
    context["confrontations_directes_victoires_pct"] = h2h["win"].mean() if len(h2h) else np.nan
    context["confrontations_directes_ecart_moy"] = h2h["margin"].mean() if len(h2h) else np.nan

    seasons_known = sorted(team_games["season"].unique())
    context["continuite_effectif_saison"] = _team_roster_continuity(client, team_id, season, seasons_known, as_of_date)

    # Sommes BRUTES equipe sur les 10 derniers matchs (24/08/2026, chantier
    # "% tir equipe") -- equivalent Supabase des colonnes {col}_pour_sum10
    # (build_features.py), meme motif que build_context() joueur : necessaire
    # au retrecissement bayesien de compute_team_pct_proba(), un ratio deja
    # calcule perdrait le nombre de tentatives sous-jacent.
    for makes_col, attempts_col in (("ftm", "fta"), ("fgm", "fga"), ("fg3m", "fg3a")):
        context[f"{makes_col}_pour_sum10"] = last10[f"team_{makes_col}"].sum()
        context[f"{attempts_col}_pour_sum10"] = last10[f"team_{attempts_col}"].sum()

    return context


def _build_match_feature_row(
    client, home_team_id: int, away_team_id: int, as_of_date, season: str | None, base_cols: list[str] = BASE_FEATURE_COLS
) -> pd.DataFrame:
    """Vecteur home_*/away_* complet -- partage entre TOUS les modeles au
    niveau MATCH (home_win, total_points, total_reb, futurs modeles equipe) :
    une seule construction de contexte, jamais dupliquee par modele.
    base_cols : quelles features de build_team_context() garder (par defaut
    les 21 BASE_FEATURE_COLS, train_home_win_model.py -- total_reb.py passe
    une liste etendue avec les features rebonds en plus, cf. son propre
    fichier). season deduite de as_of_date si omise (independamment pour
    chaque equipe, cf. build_team_context())."""
    home_ctx = build_team_context(client, home_team_id, away_team_id, as_of_date, season=season)
    away_ctx = build_team_context(client, away_team_id, home_team_id, as_of_date, season=season)

    row = {f"home_{c}": home_ctx[c] for c in base_cols}
    row.update({f"away_{c}": away_ctx[c] for c in base_cols})
    feature_cols = [f"home_{c}" for c in base_cols] + [f"away_{c}" for c in base_cols]
    X = pd.DataFrame([row])[feature_cols]

    if X.isna().any(axis=None):
        missing = X.columns[X.isna().iloc[0]].tolist()
        raise ValueError(
            f"Contexte incomplet pour predire ce match (features manquantes : {missing}) -- "
            "probablement une equipe avec trop peu d'historique connu en base (1ere saison de "
            "donnees, ou aucune confrontation/continuite calculable)."
        )
    return X


def compute_home_win_proba(client, home_team_id: int, away_team_id: int, as_of_date, season: str | None = None) -> dict:
    """P(home_team_id gagne CE match, a domicile) -- charge home_win.joblib
    (train_home_win_model.py). season deduite de as_of_date si omise."""
    X = _build_match_feature_row(client, home_team_id, away_team_id, as_of_date, season, base_cols=BASE_FEATURE_COLS)
    bundle = load_model(MODELS_DIR / "home_win.joblib")
    proba = float(bundle["model"].predict_proba(X)[:, 1][0])
    return {"home_team_id": home_team_id, "away_team_id": away_team_id, "p_home_win": proba}


def _compute_overtime_proba_once(client, home_team_id: int, away_team_id: int, as_of_date, season: str | None = None) -> dict:
    """P(CE match va en prolongation) -- chantier "prolongation" (24/08/2026,
    GAPS_OUVERTS.md), calque de compute_home_win_proba() : meme
    _build_match_feature_row()/BASE_FEATURE_COLS, meme classifieur binaire."""
    X = _build_match_feature_row(client, home_team_id, away_team_id, as_of_date, season, base_cols=BASE_FEATURE_COLS)
    bundle = load_model(MODELS_DIR / "overtime.joblib")
    proba = float(bundle["model"].predict_proba(X)[:, 1][0])
    return {"home_team_id": home_team_id, "away_team_id": away_team_id, "proba": proba}


def _compute_total_timeouts_proba_once(
    client, home_team_id: int, away_team_id: int, seuil: float, comparison: str, as_of_date, season: str | None = None,
) -> dict:
    """P(temps morts combines du match [home_timeouts+away_timeouts] > seuil)
    -- etape 5 du plan de reprise post-audit (25/08/2026, GAPS_OUVERTS.md,
    chantier "evenements de match"). Calque EXACT de
    _compute_total_points_proba_once() (regression + residu normal, meme
    BASE_FEATURE_COLS, meme repli MIN_SCALE) -- "aucun temps mort pris par
    les 2 equipes" se traduit en seuil=1, comparison=UNDER cote appelant
    (P(total<1) approxime P(total=0), meme principe deja accepte pour le DNP
    roster-wide, etape 3)."""
    X = _build_match_feature_row(client, home_team_id, away_team_id, as_of_date, season)
    bundle = load_model(MODELS_DIR / "total_timeouts.joblib")
    pred_mean = float(bundle["model"].predict(X)[0])
    scale = ecart_type_equipe("total_timeouts", bundle["resid_std"])
    proba = proba_normale(seuil, pred_mean, scale, comparison)

    return {
        "label": "Temps morts combinés du match",
        "proba": float(proba),
        "detail": f"prediction moyenne = {pred_mean:.1f} (+/- {scale:.1f}, normale)",
        "home_team_id": home_team_id,
        "away_team_id": away_team_id,
    }


def compute_total_timeouts_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_total_timeouts_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE."""
    return _compute_with_consistency_check(lambda: _compute_total_timeouts_proba_once(*args, **kwargs))


def _compute_backcourt_turnover_proba_once(client, home_team_id: int, away_team_id: int, as_of_date, season: str | None = None) -> dict:
    """P(au moins 1 retour en zone [violation de backcourt] durant CE match,
    les 2 equipes confondues) -- etape 5 du plan de reprise post-audit
    (25/08/2026, GAPS_OUVERTS.md). Calque EXACT de compute_overtime_proba()
    (classifieur binaire, meme BASE_FEATURE_COLS)."""
    X = _build_match_feature_row(client, home_team_id, away_team_id, as_of_date, season, base_cols=BASE_FEATURE_COLS)
    bundle = load_model(MODELS_DIR / "had_backcourt_turnover.joblib")
    proba = float(bundle["model"].predict_proba(X)[:, 1][0])
    return {"home_team_id": home_team_id, "away_team_id": away_team_id, "proba": proba}


def compute_backcourt_turnover_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_backcourt_turnover_proba_once() d'une verification
    de coherence -- voir CONSISTENCY_CHECK_NOTE."""
    return _compute_with_consistency_check(lambda: _compute_backcourt_turnover_proba_once(*args, **kwargs))


def _compute_buzzer_beater_proba_once(client, home_team_id: int, away_team_id: int, as_of_date, season: str | None = None) -> dict:
    """P(au moins 1 panier marque a <=0.3s du buzzer, n'importe quelle
    periode, les 2 equipes confondues) -- etape 6 du plan de reprise
    post-audit (25/08/2026, GAPS_OUVERTS.md, chantier "evenements
    granulaires"). Calque EXACT de _compute_backcourt_turnover_proba_once()
    (classifieur binaire, meme BASE_FEATURE_COLS) -- cible construite dans
    build_targets.py::_match_buzzer_beater_from_pbp() (seuil 0.3s calibre
    empiriquement sur les CSV locaux avant d'entrainer)."""
    X = _build_match_feature_row(client, home_team_id, away_team_id, as_of_date, season, base_cols=BASE_FEATURE_COLS)
    bundle = load_model(MODELS_DIR / "had_buzzer_beater.joblib")
    proba = float(bundle["model"].predict_proba(X)[:, 1][0])
    return {"home_team_id": home_team_id, "away_team_id": away_team_id, "proba": proba}


def compute_buzzer_beater_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_buzzer_beater_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE."""
    return _compute_with_consistency_check(lambda: _compute_buzzer_beater_proba_once(*args, **kwargs))


def _compute_technical_fouls_count_proba_once(
    client, scope: str, count_threshold: int, count_relation: str,
    home_team_id: int, away_team_id: int, as_of_date, season: str | None = None,
) -> dict:
    """Fautes techniques EQUIPE/MATCH, comptage EXACT (etape 5 du plan de
    reprise post-audit, 25/08/2026, GAPS_OUVERTS.md) -- "Orlando recoit
    exactement 2 fautes techniques"/"il y aura exactement 2 fautes
    techniques dans le match". Classifieur MULTI-CLASSE (0/1/2/3[+] equipe
    via team_technical_fouls.joblib -- own/opp, meme features EXACTES que
    QUARTERS_WON_COUNT ; 0/1/2/3/4[+] match via match_technical_fouls.joblib
    -- home/away symetrique, memes features que total_points), MEME patron
    EXACT que QUARTERS_WON_COUNT (_compute_period_proba_once) pour
    l'interrogation de la distribution multi-classe -- interrogee via 4
    relations (AT_LEAST/MORE_THAN/FEWER_THAN/EXACTLY) plutot que
    exact_count+OVER/UNDER (meme raison que ROSTER_COUNT, etape 3 :
    inclusif/exclusif compte vraiment sur une distribution discrete exacte,
    pas une approximation continue a epargner)."""
    if count_relation not in ("AT_LEAST", "MORE_THAN", "FEWER_THAN", "EXACTLY"):
        raise ValueError(f"count_relation inconnue : {count_relation}")

    if scope == "match":
        bundle = load_model(MODELS_DIR / "match_technical_fouls.joblib")
        X = _build_match_feature_row(client, home_team_id, away_team_id, as_of_date, season)[bundle["feature_cols"]]
    elif scope in ("domicile", "exterieur"):
        team_id = home_team_id if scope == "domicile" else away_team_id
        opponent_id = away_team_id if scope == "domicile" else home_team_id
        bundle = load_model(MODELS_DIR / "team_technical_fouls.joblib")
        row = _own_opp_row(client, team_id, opponent_id, as_of_date, season)
        X = pd.DataFrame([row])[bundle["feature_cols"]]
    else:
        raise ValueError(f"scope inconnu : {scope}")

    proba_by_class = dict(zip(bundle["model"].classes_, bundle["model"].predict_proba(X)[0]))

    if count_relation == "EXACTLY":
        proba = float(proba_by_class.get(float(count_threshold), 0.0))
    elif count_relation == "AT_LEAST":
        proba = float(sum(p for k, p in proba_by_class.items() if k >= count_threshold))
    elif count_relation == "MORE_THAN":
        proba = float(sum(p for k, p in proba_by_class.items() if k > count_threshold))
    else:
        proba = float(sum(p for k, p in proba_by_class.items() if k < count_threshold))

    return {
        "label": "Fautes techniques",
        "proba": proba,
        "detail": f"distribution multi-classe ({scope}) : {{{', '.join(f'{int(k)}: {v:.1%}' for k, v in sorted(proba_by_class.items()))}}}",
    }


def compute_technical_fouls_count_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_technical_fouls_count_proba_once() d'une
    verification de coherence -- voir CONSISTENCY_CHECK_NOTE."""
    return _compute_with_consistency_check(lambda: _compute_technical_fouls_count_proba_once(*args, **kwargs))


def compute_overtime_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_overtime_proba_once() d'une verification de
    coherence (CONSISTENCY_CHECK_NOTE) -- l'hypothese initiale "l'instabilite
    ne touche que les modeles regression+norm.cdf, pas les classifieurs purs
    comme home_win" s'est averee FAUSSE en testant : reproduite ici meme
    (1 appel sur 9 lors de la verification manuelle, proba 0.083 au lieu de
    0.052 sur le meme cas, meme ordre de grandeur que le taux "1/10-15"
    deja documente pour les autres modeles)."""
    return _compute_with_consistency_check(lambda: _compute_overtime_proba_once(*args, **kwargs))


def _compute_total_points_proba_once(
    client, home_team_id: int, away_team_id: int, seuil: float, comparison: str, as_of_date, season: str | None = None
) -> dict:
    """P(points combines du match [home_score+away_score] > seuil) -- pièce
    (a) du chantier paris equipe (GAPS_OUVERTS.md, cadre le 23/08/2026),
    1er modele EQUIPE (pas JOUEUR). Charge total_points.joblib
    (train_total_points_model.py) -- regression + residu normal, MEME
    principe que run_regression() (tester_modele.py) pour les stats joueur,
    mais sans dispersion par equipe (aucun equivalent de {stat}_ecarttype10
    calcule pour les equipes a ce jour) -- repli direct sur l'ecart-type
    global du residu (meme plancher MIN_SCALE que train_stat_model.py).

    comparison : "OVER" ou "UNDER" -- inversion simple (1-proba) SURE ici
    (contrairement a compute_series_stat_proba()) : ceci est une prediction
    a l'echelle d'UN SEUL match, pas une agregation sur une serie -- OVER et
    UNDER sont bien complementaires pour un match unique."""
    X = _build_match_feature_row(client, home_team_id, away_team_id, as_of_date, season)
    bundle = load_model(MODELS_DIR / "total_points.joblib")
    pred_mean = float(bundle["model"].predict(X)[0])
    scale = ecart_type_equipe("total_points", bundle["resid_std"])
    proba = proba_normale(seuil, pred_mean, scale, comparison)

    return {
        "label": "Points combinés du match",
        "proba": float(proba),
        "detail": f"prediction moyenne = {pred_mean:.1f} (+/- {scale:.1f}, normale)",
        "home_team_id": home_team_id,
        "away_team_id": away_team_id,
    }


def compute_total_points_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_total_points_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE (plus bas dans ce fichier) pour
    le POURQUOI (instabilite rare reproduite ici aussi, meme avec un seul
    modele -- l'hypothese initiale "seulement en combinant 2 modeles"
    s'est averee incomplete)."""
    return _compute_with_consistency_check(lambda: _compute_total_points_proba_once(*args, **kwargs))


TEAM_STAT_LABELS_FR = {
    "pts": "Points", "reb": "Rebonds", "ast": "Passes décisives", "fg3m": "3-points réussis",
    "stl": "Interceptions", "blk": "Contres", "oreb": "Rebonds offensifs", "tov": "Pertes de balle",
    "fga": "Tirs tentés", "fgm": "Paniers réussis", "ftm": "Lancers francs réussis",
    "fta": "Lancers francs tentés", "fg3a": "Tirs à 3 points tentés",
}
# Accord genre/nombre different de TEAM_STAT_LABELS_FR (ast/stl feminins
# pluriels -> "combinées", pas "combinés") : dict a part plutot que deduire
# l'accord depuis le libelle brut.
TEAM_STAT_TOTAL_LABELS_FR = {
    "reb": "Rebonds combinés du match",
    "ast": "Passes décisives combinées du match",
    "fg3m": "3-points réussis combinés du match",
    "stl": "Interceptions combinées du match",
    "blk": "Contres combinés du match",
    "oreb": "Rebonds offensifs combinés du match",
    "tov": "Pertes de balle combinées du match",
}


def _team_stat_base_cols(stat: str) -> list[str]:
    """21 BASE_FEATURE_COLS + les 4 features {stat}_pour/{stat}_contre
    (build_team_context(), ajoutees moy5/moy10 depuis stats_box_scores) --
    MEME formule EXACTE que celle utilisee par train_total_team_stats_model.py/
    train_team_stats_model.py (pieces (a) suite, GAPS_OUVERTS.md,
    23/08/2026) : une seule definition de "quelles features comptent pour
    une stat d'equipe", jamais divergente entre entrainement et inference.
    Dedup (cas "pts", 23/08/2026) : pts_pour/contre_moy5/10 sont DEJA dans
    BASE_FEATURE_COLS (utilisees par home_win/total_points depuis le debut)
    -- les rajouter dupliquerait les colonnes."""
    extra = [f"{stat}_pour_moy5", f"{stat}_pour_moy10", f"{stat}_contre_moy5", f"{stat}_contre_moy10"]
    return BASE_FEATURE_COLS + [c for c in extra if c not in BASE_FEATURE_COLS]


def _compute_total_team_stat_proba_once(
    client, stat: str, home_team_id: int, away_team_id: int, seuil: float, comparison: str, as_of_date,
    season: str | None = None,
) -> dict:
    """P(stat combinee du match > seuil) -- forme "combinee" (symetrique,
    domicile/exterieur) d'un pari equipe (piece (a) suite, GAPS_OUVERTS.md,
    23/08/2026) -- GENERALISE a reb/ast/fg3m/stl/blk (stat = code, charge
    total_{stat}.joblib). MEME structure EXACTE que compute_total_points_proba()
    (inversion OVER/UNDER sure ici -- prediction a l'echelle d'UN match)."""
    X = _build_match_feature_row(client, home_team_id, away_team_id, as_of_date, season, base_cols=_team_stat_base_cols(stat))
    bundle = load_model(MODELS_DIR / f"total_{stat}.joblib")
    pred_mean = float(bundle["model"].predict(X)[0])
    scale = ecart_type_equipe(f"total_{stat}", bundle["resid_std"])
    proba = proba_normale(seuil, pred_mean, scale, comparison)

    return {
        "label": TEAM_STAT_TOTAL_LABELS_FR.get(stat, f"{TEAM_STAT_LABELS_FR.get(stat, stat)} combinés du match"),
        "proba": float(proba),
        "detail": f"prediction moyenne = {pred_mean:.1f} (+/- {scale:.1f}, normale)",
        "home_team_id": home_team_id,
        "away_team_id": away_team_id,
    }


def compute_total_team_stat_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_total_team_stat_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE."""
    return _compute_with_consistency_check(lambda: _compute_total_team_stat_proba_once(*args, **kwargs))


def _predict_team_model(stat: str, own_ctx: dict, opp_ctx: dict, is_home: bool) -> tuple[float, dict]:
    """Moyenne predite par team_{stat}.joblib (et son contenu) a partir de contextes deja lus."""
    own_base_cols = _team_stat_base_cols(stat)
    row = {"own_is_home": int(is_home)}
    row.update({f"own_{c}": own_ctx[c] for c in own_base_cols})
    row.update({f"opp_{c}": opp_ctx[c] for c in own_base_cols})
    feature_cols = ["own_is_home"] + [f"own_{c}" for c in own_base_cols] + [f"opp_{c}" for c in own_base_cols]
    X = pd.DataFrame([row])[feature_cols]

    if X.isna().any(axis=None):
        missing = X.columns[X.isna().iloc[0]].tolist()
        raise ValueError(
            f"Contexte incomplet pour predire ce match (features manquantes : {missing}) -- "
            "probablement une equipe avec trop peu d'historique connu en base (1ere saison de "
            "donnees, ou aucune confrontation/continuite calculable)."
        )

    bundle = load_model(MODELS_DIR / f"team_{stat}.joblib")
    return float(bundle["model"].predict(X)[0]), bundle


# Stats d'equipe SANS modele dedie, composees avec les modeles existants (lot 4, point 13).
# Un modele neuf ne gagne que 1 a 4 % (BACKTEST_PROBAS.md) : pas d'entrainement.
TEAM_COMPOSED_STATS = ("fta", "ftm", "fg3a", "fgm")
# Le taux de reussite d'une equipe varie peu d'un match a l'autre : fort retrait vers la ligue.
TEAM_RATE_SHRINKAGE = 1000


def _team_composed_mean(stat: str, own_ctx: dict, opp_ctx: dict, is_home: bool) -> float:
    if stat == "fg3a":
        return _team_pct_params_from("fg3", own_ctx, opp_ctx, is_home)["attempts"]
    ft = _team_pct_params_from("ft", own_ctx, opp_ctx, is_home)
    if stat == "fta":
        return ft["attempts"]
    k = TEAM_RATE_SHRINKAGE
    rate = (k * ft["league_avg"] + own_ctx["ftm_pour_sum10"]) / (k + own_ctx["fta_pour_sum10"])
    ftm = ft["attempts"] * rate
    if stat == "ftm":
        return ftm
    # points = 2 x paniers + 3-points reussis + lancers francs reussis
    pts, _ = _predict_team_model("pts", own_ctx, opp_ctx, is_home)
    fg3m, _ = _predict_team_model("fg3m", own_ctx, opp_ctx, is_home)
    return (pts - fg3m - ftm) / 2


def _team_stat_mean_scale(
    client, stat: str, team_id: int, opponent_id: int, is_home: bool, as_of_date, season: str | None = None,
) -> tuple[float, float]:
    """(pred_mean, scale) pour team_id sur CE match, perspective own/opp --
    coeur de _compute_team_stat_proba_once() extrait sans l'etape finale
    norm.cdf(seuil,...) (24/08/2026, chantier duel/comparaison,
    GAPS_OUVERTS.md) : reutilise par _compute_team_stat_proba_once()
    ci-dessous ET par _resolve_comparison_operand() (calcul de duel,
    n'a pas de seuil fixe -- besoin de la moyenne/dispersion brute pour
    combiner 2 predictions AVANT de comparer)."""
    own_ctx = build_team_context(client, team_id, opponent_id, as_of_date, season=season)
    opp_ctx = build_team_context(client, opponent_id, team_id, as_of_date, season=season)
    if stat in TEAM_COMPOSED_STATS:
        mean = _team_composed_mean(stat, own_ctx, opp_ctx, is_home)
        return mean, ecart_type_equipe(f"team_{stat}", MIN_SCALE)
    pred_mean, bundle = _predict_team_model(stat, own_ctx, opp_ctx, is_home)
    return pred_mean, ecart_type_equipe(f"team_{stat}", bundle["resid_std"])


def _compute_team_stat_proba_once(
    client, stat: str, team_id: int, opponent_id: int, is_home: bool, seuil: float, comparison: str, as_of_date,
    season: str | None = None,
) -> dict:
    """P(stat de team_id sur CE match > seuil) -- forme "equipe precise"
    d'un pari equipe (piece (a) suite, GAPS_OUVERTS.md, 23/08/2026) :
    perspective "own"/"opp" (PAS domicile/exterieur) -- GENERALISE a
    reb/ast/fg3m/stl/blk (stat = code, charge team_{stat}.joblib). Predit
    "combien de {stat} va prendre CETTE equipe", reutilisable qu'elle
    recoive ou se deplace, contrairement aux modeles symetriques match
    entier. is_home : contexte REEL du match vise (feature explicite
    own_is_home, pas un axe fige) -- a fournir par l'appelant, connu depuis
    matches.home_team_id/away_team_id (meme source que pour
    resolveSeriesHomeCourtTeam()/resolveMatchTeams(), cote TypeScript).
    comparison : inversion (1-proba) SURE ici -- prediction a l'echelle
    d'UN match pour UNE equipe, pas une agregation sur une serie."""
    pred_mean, scale = _team_stat_mean_scale(client, stat, team_id, opponent_id, is_home, as_of_date, season=season)
    proba = proba_normale(seuil, pred_mean, scale, comparison)

    return {
        "label": f"{TEAM_STAT_LABELS_FR.get(stat, stat)} de l'équipe",
        "proba": float(proba),
        "detail": f"prediction moyenne = {pred_mean:.1f} (+/- {scale:.1f}, normale)",
        "team_id": team_id,
        "opponent_id": opponent_id,
    }


def compute_team_stat_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_team_stat_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE."""
    return _compute_with_consistency_check(lambda: _compute_team_stat_proba_once(*args, **kwargs))


TEAM_PCT_LABELS_FR = {"ft": "Lancers francs", "fg": "Tirs au panier", "fg3": "3-points", "fg2": "2-points"}
# "fg2" (lot 4) n'a pas de colonnes : 2-points = tous les tirs moins les 3-points.
TEAM_PCT_MAKES_ATTEMPTS = {
    "ft": ("ftm", "fta"), "fg": ("fgm", "fga"), "fg3": ("fg3m", "fg3a"), "fg2": ("fg2m", "fg2a"),
}
LEAGUE_FG2_PCT = 0.5453


def _team_pct_params(
    client, stat: str, team_id: int, opponent_id: int, is_home: bool, as_of_date, season: str | None = None,
) -> dict:
    """Tentatives predites et loi du taux de reussite d'une equipe sur ce match."""
    if stat not in TEAM_PCT_MAKES_ATTEMPTS:
        raise ValueError(f"stat de pourcentage equipe inconnue : {stat}")
    own_ctx = build_team_context(client, team_id, opponent_id, as_of_date, season=season)
    opp_ctx = build_team_context(client, opponent_id, team_id, as_of_date, season=season)
    return _team_pct_params_from(stat, own_ctx, opp_ctx, is_home)


def _team_pct_params_from(stat: str, own_ctx: dict, opp_ctx: dict, is_home: bool) -> dict:
    if stat == "fg2":
        attempts = (
            _team_pct_params_from("fg", own_ctx, opp_ctx, is_home)["attempts"]
            - _team_pct_params_from("fg3", own_ctx, opp_ctx, is_home)["attempts"]
        )
        makes = own_ctx["fgm_pour_sum10"] - own_ctx["fg3m_pour_sum10"]
        misses = own_ctx["fga_pour_sum10"] - own_ctx["fg3a_pour_sum10"] - makes
        return {
            "attempts": attempts,
            "n_hat": max(round(attempts), 1),
            "alpha": TEAM_RATE_SHRINKAGE * LEAGUE_FG2_PCT + makes,
            "beta": TEAM_RATE_SHRINKAGE * (1 - LEAGUE_FG2_PCT) + misses,
            "league_avg": LEAGUE_FG2_PCT,
            "beta_binomial": False,
        }

    bundle = load_model(MODELS_DIR / f"team_{stat}_pct.joblib")
    makes_col, attempts_col = TEAM_PCT_MAKES_ATTEMPTS[stat]

    row = {"own_is_home": int(is_home)}
    row.update({f"own_{c}": own_ctx[c] for c in BASE_FEATURE_COLS})
    row.update({f"opp_{c}": opp_ctx[c] for c in BASE_FEATURE_COLS})
    row[f"{attempts_col}_pour_moy5"] = own_ctx[f"{attempts_col}_pour_moy5"]
    row[f"{attempts_col}_pour_moy10"] = own_ctx[f"{attempts_col}_pour_moy10"]
    X = pd.DataFrame([row])[bundle["attempts_feature_cols"]]
    if X.isna().any(axis=None):
        missing = X.columns[X.isna().iloc[0]].tolist()
        raise ValueError(f"Contexte incomplet pour cette equipe (colonnes manquantes : {missing}).")

    k = bundle["shrinkage_k"]
    league_avg = bundle["league_avg"]
    makes_sum = own_ctx[f"{makes_col}_pour_sum10"]
    attempts_sum = own_ctx[f"{attempts_col}_pour_sum10"]
    attempts = float(bundle["attempts_model"].predict(X)[0])
    return {
        "attempts": attempts,
        "n_hat": max(round(attempts), 1),
        "alpha": k * league_avg + makes_sum,
        "beta": k * (1 - league_avg) + (attempts_sum - makes_sum),
        "league_avg": league_avg,
        "beta_binomial": bundle.get("distribution") == "beta_binomial",
    }


def _team_pct_mean_scale(*args, **kwargs) -> tuple[float, float]:
    """(taux moyen, ecart-type) d'un % d'equipe : memes lois que
    _compute_team_pct_proba_once(), pour comparer deux equipes."""
    p = _team_pct_params(*args, **kwargs)
    n, a, b = p["n_hat"], p["alpha"], p["beta"]
    mean = a / (a + b)
    variance = mean * (1 - mean) / n
    if p["beta_binomial"]:
        variance *= (a + b + n) / (a + b + 1)
    return mean, math.sqrt(variance)


def _compute_team_pct_proba_once(
    client, stat: str, team_id: int, opponent_id: int, is_home: bool, seuil: float, comparison: str, as_of_date,
    season: str | None = None,
) -> dict:
    """P(pourcentage de tir [ft/fg/fg3] de team_id sur CE match > seuil) --
    chantier "% tir equipe" (24/08/2026, GAPS_OUVERTS.md). MEME formule
    EXACTE que run_pct() (tester_modele.py, cote joueur, importee ci-dessus
    mais PAS directement reutilisable ici) -- reecrite car le vecteur de
    features equipe combine own_ctx/opp_ctx prefixes (comme
    _team_stat_mean_scale() plus haut), une forme que run_pct() ne connait
    pas (contexte joueur = un seul dict plat)."""
    params = _team_pct_params(client, stat, team_id, opponent_id, is_home, as_of_date, season=season)
    n_hat, alpha_post, beta_post, league_avg = params["n_hat"], params["alpha"], params["beta"], params["league_avg"]
    min_makes = math.floor(seuil * n_hat) + 1
    p_hat = alpha_post / (alpha_post + beta_post)
    detail = f"tentatives predites = {n_hat} | taux estime = {p_hat:.1%} (ligue: {league_avg:.1%})"
    if params["beta_binomial"]:
        proba_over = 1 - betabinom.cdf(min_makes - 1, n_hat, alpha_post, beta_post)
        detail += " [Beta-Binomial, incertitude sur le taux gardee]"
    else:
        proba_over = 1 - binom.cdf(min_makes - 1, n_hat, p_hat)

    # comparison : inversion (1-proba) SURE ici -- meme raison que
    # _compute_team_stat_proba_once (prediction a l'echelle d'UN match pour
    # UNE equipe, pas une agregation sur une serie).
    proba = proba_over if comparison == "OVER" else 1 - proba_over

    return {
        "label": f"{TEAM_PCT_LABELS_FR.get(stat, stat)} de l'équipe",
        "proba": float(proba),
        "detail": detail,
        "team_id": team_id,
        "opponent_id": opponent_id,
    }


def compute_team_pct_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_team_pct_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE (instabilite deja reproduite sur
    un classifieur pur, overtime -- appliquee par defaut ici aussi, pas
    supposee absente)."""
    return _compute_with_consistency_check(lambda: _compute_team_pct_proba_once(*args, **kwargs))


PERIOD_CODES = ("Q1", "Q2", "Q3", "Q4", "H1", "H2")


def _add_period_one_hot(row: dict, period: str) -> dict:
    for p in PERIOD_CODES:
        row[f"period_{p}"] = 1 if p == period else 0
    return row


def _own_opp_row(client, team_id: int, opponent_id: int, as_of_date, season: str | None) -> dict:
    own_ctx = build_team_context(client, team_id, opponent_id, as_of_date, season=season)
    opp_ctx = build_team_context(client, opponent_id, team_id, as_of_date, season=season)
    row = {f"own_{c}": own_ctx[c] for c in BASE_FEATURE_COLS}
    row.update({f"opp_{c}": opp_ctx[c] for c in BASE_FEATURE_COLS})
    return row


def _compute_period_proba_once(
    client, outcome_kind: str, period: str | None, team_id: int | None, opponent_id: int | None,
    home_team_id: int, away_team_id: int, exact_count: bool | None, seuil: float | None, comparison: str | None,
    as_of_date, season: str | None = None,
) -> dict:
    """Chantier "pari periode" equipe (24/08/2026, GAPS_OUVERTS.md) -- 6
    outcome_kind, un modele .joblib dedie par famille (train_period_model.py) :
    QUARTERS_WON_COUNT/LEADS_HALF_RESULT = classifieurs multi-classes (pas de
    notion de periode unique, LEADS_HALF_RESULT = cible JOINTE entrainee
    DIRECTEMENT, pas composee via independance). QUARTER_WINNER/HALF_WINNER =
    classifieur binaire pooled par periode (one-hot). POINT_SHARE_PCT =
    regression + norm.cdf, pooled par periode. MARGIN/TOTAL_POINTS =
    regression + norm.cdf, perspective DOMICILE/EXTERIEUR symetrique (pas
    own/opp -- aucune equipe visee), pooled par periode."""
    if outcome_kind == "QUARTERS_WON_COUNT":
        if team_id is None or opponent_id is None or seuil is None:
            raise ValueError("team_id/opponent_id/seuil obligatoires pour QUARTERS_WON_COUNT.")
        bundle = load_model(MODELS_DIR / "period_quarters_won_count.joblib")
        row = _own_opp_row(client, team_id, opponent_id, as_of_date, season)
        X = pd.DataFrame([row])[bundle["feature_cols"]]
        proba_by_class = dict(zip(bundle["model"].classes_, bundle["model"].predict_proba(X)[0]))
        if exact_count:
            proba = float(proba_by_class.get(float(seuil), 0.0))
        elif comparison == "UNDER":
            proba = float(sum(p for k, p in proba_by_class.items() if k < seuil))
        else:
            proba = float(sum(p for k, p in proba_by_class.items() if k > seuil))
        return {
            "label": "Nombre de quarts-temps remportés",
            "proba": proba,
            "detail": f"distribution multi-classe : {{{', '.join(f'{int(k)}: {v:.1%}' for k, v in sorted(proba_by_class.items()))}}}",
        }

    if outcome_kind == "LEADS_HALF_RESULT":
        if team_id is None or opponent_id is None or comparison is None:
            raise ValueError("team_id/opponent_id/comparison obligatoires pour LEADS_HALF_RESULT.")
        bundle = load_model(MODELS_DIR / "period_leads_half_result.joblib")
        row = _own_opp_row(client, team_id, opponent_id, as_of_date, season)
        X = pd.DataFrame([row])[bundle["feature_cols"]]
        proba_by_class = dict(zip(bundle["model"].classes_, bundle["model"].predict_proba(X)[0]))
        target_class = "LOSES" if comparison == "UNDER" else "WINS"
        proba = float(proba_by_class.get(target_class, 0.0))
        return {
            "label": "Mène à la mi-temps puis " + ("perd" if comparison == "UNDER" else "gagne"),
            "proba": proba,
            "detail": f"distribution 3 classes : {{{', '.join(f'{k}: {v:.1%}' for k, v in proba_by_class.items())}}}",
        }

    if outcome_kind in ("QUARTER_WINNER", "HALF_WINNER"):
        if team_id is None or opponent_id is None or period is None:
            raise ValueError("team_id/opponent_id/period obligatoires pour QUARTER_WINNER/HALF_WINNER.")
        bundle = load_model(MODELS_DIR / "period_quarter_winner.joblib")
        row = _add_period_one_hot(_own_opp_row(client, team_id, opponent_id, as_of_date, season), period)
        X = pd.DataFrame([row])[bundle["feature_cols"]]
        proba = float(bundle["model"].predict_proba(X)[0][1])
        return {"label": f"Remporte {period}", "proba": proba, "detail": "classifieur binaire"}

    if outcome_kind == "POINT_SHARE_PCT":
        if team_id is None or opponent_id is None or period is None or seuil is None or comparison is None:
            raise ValueError("team_id/opponent_id/period/seuil/comparison obligatoires pour POINT_SHARE_PCT.")
        bundle = load_model(MODELS_DIR / "period_point_share.joblib")
        row = _add_period_one_hot(_own_opp_row(client, team_id, opponent_id, as_of_date, season), period)
        X = pd.DataFrame([row])[bundle["feature_cols"]]
        pred_mean = float(bundle["model"].predict(X)[0])
        scale = max(bundle["resid_std"], 0.01)
        proba = proba_normale(seuil, pred_mean, scale, comparison, entier=False)
        return {
            "label": "Part des points totaux marqués sur cette période",
            "proba": float(proba),
            "detail": f"prédiction moyenne = {pred_mean:.1%} (+/- {scale:.1%}, normale)",
        }

    if outcome_kind in ("TEAM_POINTS", "TEAM_POINTS_EACH_QUARTER"):
        each = outcome_kind == "TEAM_POINTS_EACH_QUARTER"
        if team_id is None or opponent_id is None or seuil is None or comparison is None or (period is None and not each):
            raise ValueError(f"team_id/opponent_id/period/seuil/comparison obligatoires pour {outcome_kind}.")
        # Points de l'equipe sur la periode = part de la periode x points de l'equipe sur le match.
        own_ctx = build_team_context(client, team_id, opponent_id, as_of_date, season=season)
        opp_ctx = build_team_context(client, opponent_id, team_id, as_of_date, season=season)
        total, _ = _predict_team_model("pts", own_ctx, opp_ctx, team_id == home_team_id)
        bundle = load_model(MODELS_DIR / "period_point_share.joblib")
        row = {f"own_{c}": own_ctx[c] for c in BASE_FEATURE_COLS}
        row.update({f"opp_{c}": opp_ctx[c] for c in BASE_FEATURE_COLS})
        proba, means = 1.0, []
        # Quarts independants entre eux : lien mesure negligeable (BACKTEST_PROBAS.md).
        for p in ("Q1", "Q2", "Q3", "Q4") if each else (period,):
            X = pd.DataFrame([_add_period_one_hot(dict(row), p)])[bundle["feature_cols"]]
            mean = total * float(bundle["model"].predict(X)[0])
            means.append(mean)
            proba *= proba_normale(seuil, mean, ecart_type_equipe("period_team_points", MIN_SCALE, p), comparison)
        return {
            "label": "Points de l'équipe dans chaque quart-temps" if each else "Points de l'équipe sur la période",
            "proba": float(proba),
            "detail": f"moyenne prédite = {' / '.join(f'{m:.1f}' for m in means)} (normale)",
        }

    if outcome_kind == "LEADS_EACH_QUARTER":
        if team_id is None:
            raise ValueError("team_id obligatoire pour LEADS_EACH_QUARTER.")
        bundle = load_model(MODELS_DIR / "period_signed_margin.joblib")
        base_row = _build_match_feature_row(client, home_team_id, away_team_id, as_of_date, season).iloc[0].to_dict()
        sign = 1 if team_id == home_team_id else -1
        margins = [
            sign * float(bundle["model"].predict(pd.DataFrame([_add_period_one_hot(dict(base_row), p)])[bundle["feature_cols"]])[0])
            for p in ("Q1", "Q2", "Q3", "Q4")
        ]
        return {
            "label": "Devant à la fin de chaque quart-temps",
            "proba": proba_devant_a_chaque_quart(margins),
            "detail": f"écarts cumulés prédits = {' / '.join(f'{m:+.1f}' for m in margins)} (loi normale jointe)",
        }

    if outcome_kind == "TEAM_MARGIN":
        if team_id is None or period is None or seuil is None or comparison is None:
            raise ValueError("team_id/period/seuil/comparison obligatoires pour TEAM_MARGIN.")
        bundle = load_model(MODELS_DIR / "period_signed_margin.joblib")
        base_row = _build_match_feature_row(client, home_team_id, away_team_id, as_of_date, season).iloc[0].to_dict()
        row = _add_period_one_hot(base_row, period)
        X = pd.DataFrame([row])[bundle["feature_cols"]]
        # Le modele predit (domicile - exterieur) ; on se place du point de vue de l'equipe visee.
        pred_mean = float(bundle["model"].predict(X)[0])
        if team_id != home_team_id:
            pred_mean = -pred_mean
        scale = ecart_type_equipe("period_signed_margin", bundle["resid_std"], period)
        proba = proba_normale(seuil, pred_mean, scale, comparison)
        return {
            "label": "Écart cumulé signé",
            "proba": float(proba),
            "detail": f"écart moyen prédit = {pred_mean:+.1f} (+/- {scale:.1f}, normale)",
        }

    if outcome_kind in ("MARGIN", "TOTAL_POINTS"):
        if period is None or seuil is None or comparison is None:
            raise ValueError("period/seuil/comparison obligatoires pour MARGIN/TOTAL_POINTS.")
        model_name = "period_margin" if outcome_kind == "MARGIN" else "period_total_points"
        bundle = load_model(MODELS_DIR / f"{model_name}.joblib")
        base_row = _build_match_feature_row(client, home_team_id, away_team_id, as_of_date, season).iloc[0].to_dict()
        row = _add_period_one_hot(base_row, period)
        X = pd.DataFrame([row])[bundle["feature_cols"]]
        pred_mean = float(bundle["model"].predict(X)[0])
        scale = ecart_type_equipe(model_name, bundle["resid_std"], period)
        proba = proba_normale(seuil, pred_mean, scale, comparison)
        return {
            "label": "Écart cumulé" if outcome_kind == "MARGIN" else "Total combiné sur la période",
            "proba": float(proba),
            "detail": f"prédiction moyenne = {pred_mean:.1f} (+/- {scale:.1f}, normale)",
        }

    raise ValueError(f"outcome_kind inconnu : {outcome_kind}")


def compute_period_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_period_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE (instabilite deja reproduite sur
    des classifieurs ET des regressions .joblib) -- appliquee par defaut ici
    aussi, pas supposee absente."""
    return _compute_with_consistency_check(lambda: _compute_period_proba_once(*args, **kwargs))


# Part de la stat pleine partie attribuee a chaque periode -- convention v1
# UNIFORME (aucune donnee empirique de repartition par joueur/periode encore
# disponible : le backfill stats_box_scores_by_period tourne en tache de fond
# au moment ou ceci est ecrit, 24/08/2026, GAPS_OUVERTS.md). A remplacer par
# un vrai modele entraine (train_player_period_model.py) une fois le backfill
# termine -- cette fonction restera l'implementation tant que ce modele
# n'existe pas.
_PLAYER_PERIOD_CODES = ("Q1", "Q2", "Q3", "Q4", "H1", "H2")

# plus_minus jamais recupere par periode (backfill_period_box_scores.py/
# refresh_daily.py::STATS_BOX_SCORE_PERIOD_COLUMNS ne le contiennent pas --
# donnee non fiable/absente cote API pour un decoupage par quart-temps) --
# seule exclusion par rapport a REGRESSION_STATS, meme raisonnement que
# dd/td/ft/fg/fg3 deja hors perimetre du chantier duel.
_PLAYER_PERIOD_STATS = tuple(s for s in REGRESSION_STATS if s != "plus_minus")


def _compute_player_period_proba_once(
    client, player_id: int, stat: str, period: str, home_team_id: int, away_team_id: int,
    seuil, comparison: str | None, rest_days: int = 2, as_of_date=None,
) -> dict:
    """Pari joueur+periode (24/08/2026, GAPS_OUVERTS.md) -- ex. "3 contres
    en 1ere mi-temps pour Wembanyama". v2 (26/08/2026) : vrai modele entraine
    sur stats_box_scores_by_period (train_player_period_model.py, backfill
    termine le 24/08/2026, 6602/6602 matchs) -- remplace l'approximation v1
    (part fixe 25%/50% de la moyenne pleine partie). MEME pooling que le
    pari periode EQUIPE (train_period_model.py) : un seul modele par stat,
    generalise sur les 6 periodes via un one-hot period_Q1..period_H2 ajoute
    au contexte pre-match deja calcule par build_context() (memes features
    EXACTES que le modele pleine partie -- seul le one-hot change). Restreint
    a _PLAYER_PERIOD_STATS (REGRESSION_STATS moins plus_minus, jamais
    recupere par periode) -- rejette avec ValueError, capte cote TS par
    markNotCalculable(), jamais une reponse fausse.

    home_team_id/away_team_id : les 2 VRAIES equipes du match vise -- l'appelant
    TS ne resout pas is_home/adversaire lui-meme pour ce type de pari
    (contrairement a bet_subject=PLAYER classique), donc c'est fait ici,
    meme geste que _resolve_weighted_operand() (chantier duel/combo)."""
    if period not in _PLAYER_PERIOD_CODES:
        raise ValueError(f"period inconnue pour un pari joueur+periode : {period}")
    if stat not in _PLAYER_PERIOD_STATS:
        raise ValueError(
            f"stat non supportee pour un pari joueur+periode : {stat} (seules les stats comptees le sont, "
            f"hors plus_minus (jamais dispo par periode) : {sorted(_PLAYER_PERIOD_STATS)})"
        )
    if seuil is None or comparison is None:
        raise ValueError("seuil/comparison obligatoires pour un pari joueur+periode.")

    player_team_id = _player_current_team_id(client, player_id, as_of_date)
    if player_team_id not in (home_team_id, away_team_id):
        raise ValueError(f"le joueur (player_id={player_id}) ne joue pour aucune des 2 equipes de ce match.")
    is_home = 1 if player_team_id == home_team_id else 0
    opponent_id = away_team_id if is_home else home_team_id

    _, _, label = REGRESSION_STATS[stat]
    context, _, _ = build_context(client, player_id, opponent_id, is_home=is_home, rest_days=rest_days, as_of_date=as_of_date)
    for p in _PLAYER_PERIOD_CODES:
        context[f"period_{p}"] = int(p == period)

    bundle = load_model(MODELS_DIR / f"period_{stat}.joblib")
    X = pd.DataFrame([context])[bundle["feature_cols"]]
    pred_mean = float(bundle["model"].predict(X)[0])

    if bundle["distribution"] == "poisson":
        proba = proba_comptage(seuil, pred_mean, comparison)
        scale_detail = "Poisson"
    else:
        scale = max(bundle["resid_std"], MIN_SCALE)
        proba = proba_normale(seuil, pred_mean, scale, comparison, entier=stat not in STATS_CONTINUES)
        scale_detail = f"+/- {scale:.1f}, normale"

    # Un joueur absent perd son pari, dans les deux sens.
    p_joue = _play_probability(client, player_id, player_team_id, as_of_date)
    return {
        "label": label,
        "proba": float(proba * p_joue),
        "detail": f"prediction moyenne (periode {period}) = {pred_mean:.1f} ({scale_detail}) | chance de jouer = {p_joue:.0%}",
    }


def compute_player_period_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_player_period_proba_once() d'une verification de
    coherence, meme patron que compute_period_proba()."""
    return _compute_with_consistency_check(lambda: _compute_player_period_proba_once(*args, **kwargs))


def _composed_distribution(stat: str, context: dict, recent: pd.DataFrame) -> dict:
    """Loi d'une stat COMPOSEE (Lot 1 S1, 20/10/2026) a partir des modeles
    existants, sans nouveau .joblib :
    - dreb = reb - oreb : difference des 2 moyennes predites, dispersion =
      ecart-type OBSERVE de (reb - oreb) sur les matchs recents (capte la
      correlation reb/oreb, que Var(reb)+Var(oreb) ignorerait) ;
    - fta : attempts_model du bundle ft_pct, dispersion observee ;
    - fgm / ftm : n_hat tentatives * taux estime, meme mecanique que run_pct()
      (Binomiale, ou Beta-Binomiale quand le bundle le dit).
    Retourne {"mean", "scale", "discrete": None | (n_hat, p_hat | (alpha, beta))}."""
    if stat == "dreb":
        means = {}
        for name in ("reb", "oreb"):
            bundle = load_model(MODELS_DIR / f"{name}.joblib")
            means[name] = float(bundle["model"].predict(pd.DataFrame([context])[bundle["feature_cols"]])[0])
        ect = (recent["reb"] - recent["oreb"]).std()
        return {"mean": max(means["reb"] - means["oreb"], 0.0), "scale": max(ect if pd.notna(ect) else 1.0, MIN_SCALE)}

    bundle = load_model(MODELS_DIR / ("ft_pct.joblib" if stat in ("ftm", "fta") else "fg_pct.joblib"))
    n_raw = float(bundle["attempts_model"].predict(pd.DataFrame([context])[bundle["attempts_feature_cols"]])[0])
    if stat == "fta":
        ect = recent["fta"].std()
        return {"mean": max(n_raw, 0.0), "scale": max(ect if pd.notna(ect) else 1.0, MIN_SCALE)}

    n_hat = max(round(n_raw), 1)
    k, league_avg = bundle["shrinkage_k"], bundle["league_avg"]
    makes_sum, attempts_sum = (
        (context["ftm_sum10"], context["fta_sum10"]) if stat == "ftm" else (context["fgm_sum10"], context["fga_sum10"])
    )
    alpha_post = k * league_avg + makes_sum
    beta_post = k * (1 - league_avg) + (attempts_sum - makes_sum)
    p_hat = alpha_post / (alpha_post + beta_post)
    betabin = bundle.get("distribution") == "beta_binomial"
    var = n_hat * p_hat * (1 - p_hat)
    if betabin:
        var *= (alpha_post + beta_post + n_hat) / (alpha_post + beta_post + 1)
    return {
        "mean": n_hat * p_hat, "scale": max(math.sqrt(var), MIN_SCALE),
        "discrete": (n_hat, p_hat, (alpha_post, beta_post) if betabin else None),
    }


def _composed_proba(stat: str, context: dict, recent: pd.DataFrame, seuil, comparison: str = "OVER") -> tuple[float, str]:
    dist = _composed_distribution(stat, context, recent)
    discrete = dist.get("discrete")
    if discrete is not None:
        n_hat, p_hat, beta_params = discrete
        loi = betabinom(n_hat, *beta_params) if beta_params is not None else binom(n_hat, p_hat)
        proba = loi.cdf(math.ceil(seuil) - 1) if comparison == "UNDER" else loi.sf(math.floor(seuil))
        return float(proba), f"tentatives predites = {n_hat} | taux estime = {p_hat:.1%} (stat composee)"
    proba = proba_normale(seuil, dist["mean"], dist["scale"], comparison)
    return float(proba), f"prediction moyenne = {dist['mean']:.2f} (+/- {dist['scale']:.2f}, normale, stat composee)"


def compute_proba(client, player_id: int, stat: str, seuil, opponent_id=None, is_home: int = 1, rest_days: int = 2, as_of_date=None, comparison: str = "OVER") -> dict:
    """Equivalent Supabase de compute_proba() (tester_modele.py) -- meme
    contrat/sortie, seule la source du contexte change (build_context()
    ci-dessus au lieu de la version SQLite).

    Proba SI LE JOUEUR JOUE : l'appelant la multiplie par _play_probability().
    comparison="UNDER" : P(stat < seuil), qui n'est pas 1 - P(stat > seuil) pour
    une stat entiere. Sans effet sur dd/td/tech (pas de seuil)."""
    if stat not in REGRESSION_STATS and stat not in CLASSIFIER_STATS and stat not in PCT_STATS and stat not in COMPOSED_STATS:
        raise ValueError(f"stat inconnue : {stat}")
    if stat in COMPOSED_STATS:
        if seuil is None:
            raise ValueError(f"seuil obligatoire pour la stat {stat}")
        famille, label, raw_col_key = "composed", COMPOSED_STATS[stat], None
    else:
        famille, model_file, label, raw_col_key = resolve_stat(stat)
        if famille != "classifier" and seuil is None:
            raise ValueError(f"seuil obligatoire pour la stat {stat}")

    context, ecarttypes, recent = build_context(client, player_id, opponent_id, is_home=is_home, rest_days=rest_days, as_of_date=as_of_date)
    bundle = None if famille == "composed" else load_model(MODELS_DIR / f"{model_file}.joblib")

    if famille == "composed":
        proba, detail = _composed_proba(stat, context, recent, seuil, comparison)
    elif famille == "regression":
        proba, detail = run_regression(bundle, context, ecarttypes, raw_col_key, seuil, comparison)
    elif famille == "classifier":
        proba, detail = run_classifier(bundle, context)
    else:
        proba, detail = run_pct(bundle, context, seuil)
        if comparison == "UNDER":
            proba = 1 - proba

    return {
        "label": label,
        "proba": proba,
        "detail": detail,
        "contexte_matchs": len(recent),
        "contexte_periode": [recent["game_date"].min().date().isoformat(), recent["game_date"].max().date().isoformat()],
        "vs_adversaire_nb_matchs": context["vs_adversaire_nb_matchs"] if opponent_id is not None else None,
        "vs_adversaire_pts_moy": (
            None if opponent_id is None or pd.isna(context["vs_adversaire_pts_moy"])
            else float(context["vs_adversaire_pts_moy"])
        ),
    }


def compute_match_proba(
    client, player_id: int, stat: str, seuil, home_team_id: int, away_team_id: int,
    rest_days: int = 2, as_of_date=None, comparison: str = "OVER",
) -> dict:
    """Pari joueur sur un MATCH connu : adversaire et lieu reels, puis chance de jouer
    (P(gagne) = P(joue) x P(gagne s'il joue), dans les deux sens). Joueur d'aucune des deux
    equipes d'apres son dernier match (transfert recent) : adversaire inconnu, comme avant."""
    team_id = _player_current_team_id(client, player_id, as_of_date)
    in_match = team_id in (home_team_id, away_team_id)
    is_home = 0 if team_id == away_team_id else 1
    opponent_id = (away_team_id if is_home else home_team_id) if in_match else None
    result = compute_proba(
        client, player_id, stat, seuil, opponent_id=opponent_id, is_home=is_home,
        rest_days=rest_days, as_of_date=as_of_date, comparison=comparison,
    )
    p_joue = _play_probability(client, player_id, team_id, as_of_date)
    return {
        **result,
        "proba": float(result["proba"] * p_joue),
        "chance_de_jouer": p_joue,
        "detail": f"{result['detail']} | chance de jouer = {p_joue:.0%}",
    }


def _player_stat_mean_scale(
    client, player_id: int, stat: str, opponent_id=None, is_home: int = 1, rest_days: int = 2, as_of_date=None,
) -> tuple[float, float]:
    """(pred_mean, scale) pour un joueur, SANS seuil -- coeur de
    compute_proba() (regression uniquement) extrait pour le chantier
    duel/comparaison (24/08/2026, GAPS_OUVERTS.md) : un duel compare 2
    predictions AVANT de connaitre un seuil (P(A>B), pas P(A>seuil)),
    besoin de la moyenne/dispersion brute plutot que d'une proba deja
    calculee contre un seuil fixe.

    Limite volontaire : REGRESSION_STATS uniquement (pts/reb/ast/fg3m/stl/
    blk/min/fga/fg3a/oreb) -- dd/td (CLASSIFIER_STATS, pas de moyenne
    numerique, proba directe) et ft/fg/fg3 (PCT_STATS, mecanisme
    Beta-Binomial different, difference de 2 taux pas modelisee ici) ne
    font pas partie des exemples reels de duel fournis (types_de_paris_
    playoffs_2026.md) -- pas construit avant d'en avoir besoin.

    Poisson (fg3m/stl/blk/oreb) : variance = moyenne, donc scale =
    sqrt(moyenne) -- approximation normale de la difference en aval
    (_compute_comparison_proba_once), pas la vraie loi de Skellam (choix
    assume avec l'utilisateur le 24/08/2026, coherent avec les autres
    simplifications deja acceptees dans ce projet -- UNDER = 1-OVER,
    independance des 2 cotes d'un duel, etc)."""
    if stat in COMPOSED_STATS:
        context, _, recent = build_context(client, player_id, opponent_id, is_home=is_home, rest_days=rest_days, as_of_date=as_of_date)
        dist = _composed_distribution(stat, context, recent)
        return dist["mean"], dist["scale"]
    if stat not in REGRESSION_STATS:
        raise ValueError(
            f"stat non supportee pour un duel : {stat} (seules les stats comptees le sont : "
            f"{sorted(REGRESSION_STATS) + sorted(COMPOSED_STATS)})"
        )
    model_file, raw_col_key, _ = REGRESSION_STATS[stat]
    context, ecarttypes, _ = build_context(client, player_id, opponent_id, is_home=is_home, rest_days=rest_days, as_of_date=as_of_date)
    bundle = load_model(MODELS_DIR / f"{model_file}.joblib")
    X = pd.DataFrame([context])[bundle["feature_cols"]]
    pred_mean = float(bundle["model"].predict(X)[0])

    if bundle["distribution"] == "poisson":
        scale = max(math.sqrt(variance_comptage(pred_mean, SURDISPERSION.get(raw_col_key, 0.0))), MIN_SCALE)
    else:
        # Ecarts-types ranges par stat ("min"), pas par colonne ("minutes_f").
        scale = ecart_type(
            stat, pred_mean, ecarttypes.get(stat), ecarttypes.get(f"{stat}_20"), bundle["resid_std"], MIN_SCALE,
        )
    return pred_mean, scale


def _player_current_team_id(client, player_id: int, as_of_date=None) -> int:
    """Equipe NBA reelle actuelle d'un joueur -- team_id de sa ligne
    stats_box_scores la plus recente. Necessaire pour un duel : deduire
    is_home (feature reelle des modeles joueur, cf. SHARED_COLS dans
    train_stat_model.py) exige de savoir de quel cote du match (domicile/
    exterieur) ce joueur precis se trouve, information que l'appelant ne
    connait pas forcement a l'avance (contrairement a un pari PLAYER
    simple, ou player_team est deja resolu par l'IA)."""
    rows = (
        _before(_nba_games_only(client.table("stats_box_scores")
        .select("team_id, game_date")), as_of_date)
        .eq("player_id", player_id)
        .order("game_date", desc=True)
        .limit(1)
        .execute()
        .data
    )
    if not rows or rows[0].get("team_id") is None:
        raise ValueError(f"Impossible de determiner l'equipe actuelle du joueur (player_id={player_id}).")
    return int(rows[0]["team_id"])


def _team_starters(client, team_id: int, as_of_date, n_recent_games: int = 10) -> list[int]:
    """5 titulaires "typiques" d'une equipe (chantier "5 majeur/banc",
    24/08/2026, GAPS_OUVERTS.md) -- aucune confirmation officielle de
    composition n'est disponible avant le match dans ce projet (pas de
    source temps reel), approxime par la frequence d'apparition en
    position non vide (colonne stats_box_scores.position, "F"/"C"/"G" =
    titulaire, "" = remplaçant -- deja capturee par BoxScoreTraditionalV3,
    juste jamais retenue jusqu'ici) sur les n_recent_games derniers matchs
    de cette equipe avant as_of_date. Les 5 PLUS FREQUENTS, pas les 5 plus
    recents seuls -- resiste a une sortie/blessure ponctuelle d'un match."""
    rows = (
        _nba_games_only(client.table("stats_box_scores")
        .select("player_id, position, game_date"))
        .eq("team_id", team_id)
        .lt("game_date", str(as_of_date))
        .neq("position", "")
        .order("game_date", desc=True)
        .order("player_id")
        .limit(n_recent_games * 5)
        .execute()
        .data
    )
    counts = Counter(r["player_id"] for r in rows if r.get("position"))
    starters = [pid for pid, _ in counts.most_common(5)]
    if len(starters) < 5:
        raise ValueError(f"Moins de 5 titulaires distincts trouves recemment pour l'equipe (team_id={team_id}).")
    return starters


def _player_start_rate(client, player_id: int, team_id: int, as_of_date, n_recent_games: int = 15) -> float:
    """Part de titularisations d'un joueur sur ses n derniers matchs joues
    pour cette equipe avant as_of_date (S8, Lot 1). stats_box_scores ne
    contient que des lignes "a joue" (DNP filtres a l'ingestion) et
    position != "" = titulaire (cf. _team_starters()). Estimation lissee
    (+0,5/+1) puis bornee, pour ne jamais renvoyer 0 ou 1 sur un petit
    echantillon ; moins de 3 matchs = trop peu d'historique (ValueError ->
    calculable=false cote TypeScript)."""
    rows = (
        _nba_games_only(client.table("stats_box_scores")
        .select("position, game_date"))
        .eq("player_id", player_id)
        .eq("team_id", team_id)
        .lt("game_date", str(as_of_date))
        .order("game_date", desc=True)
        .limit(n_recent_games)
        .execute()
        .data
    )
    if len(rows) < 3:
        raise ValueError(f"Trop peu de matchs recents pour estimer la titularisation (player_id={player_id}, {len(rows)} match(s)).")
    starts = sum(1 for r in rows if r.get("position"))
    return min(max((starts + 0.5) / (len(rows) + 1), 0.02), 0.98)


def _team_presence(client, team_id: int, as_of_date) -> tuple[list[str], dict[int, dict[str, float]]]:
    """(matchs recents de l'equipe, du plus ancien au plus recent ; minutes de chaque
    joueur par match dispute). stats_box_scores ne contient que des joueurs ayant joue.
    Meme saison uniquement : l'effectif change l'ete."""
    rows = (
        _nba_games_only(client.table("stats_box_scores").select("game_id, game_date, season, player_id, minutes"))
        .eq("team_id", team_id)
        .lt("game_date", str(as_of_date))
        .order("game_date", desc=True)
        .order("game_id")
        .order("player_id")
        .limit(FENETRE_PRESENCE * 18)
        .execute()
        .data
    )
    games: list[str] = []
    minutes: dict[int, dict[str, float]] = {}
    for r in rows:
        if r["season"] != rows[0]["season"]:
            break
        if r["game_id"] not in games:
            if len(games) == FENETRE_PRESENCE:
                break
            games.append(r["game_id"])
        minutes.setdefault(r["player_id"], {})[r["game_id"]] = minutes_to_float(r["minutes"])
    return games[::-1], minutes


def _presence_to_probability(games: list[str], played: dict[str, float]) -> float:
    average = sum(played.values()) / len(played) if played else 20.0
    return chance_de_jouer([g in played for g in games], average)


def _play_probability(client, player_id: int, team_id: int | None, as_of_date) -> float:
    """Chance que ce joueur, NOMME par le pari, joue ce match (R6 : absent = perdu)."""
    if team_id is None:
        team_id = _player_current_team_id(client, player_id, as_of_date)
    if as_of_date is None:
        as_of_date = date.today() + timedelta(days=1)
    games, minutes = _team_presence(client, team_id, as_of_date)
    return max(_presence_to_probability(games, minutes.get(player_id, {})), PLANCHER_JOUEUR_NOMME)


def _team_rotation(client, team_id: int, as_of_date, n_recent_games: int = 15, top_n: int = 15) -> list[int]:
    """Bassin ELARGI d'une equipe (chantier "comptage roster-wide", etape 3
    du plan de reprise post-audit, 25/08/2026, GAPS_OUVERTS.md) -- generalise
    _team_starters() ci-dessus (5 titulaires seulement) a "tous les joueurs
    qui jouent regulierement", necessaire pour des paris comme "au moins 8
    joueurs marquent 11+ points" ou le nombre de joueurs utilises. AUCUN
    filtre position (contrairement aux titulaires) : classe simplement par
    frequence d'apparition en boxscore sur les n_recent_games derniers
    matchs -- stats_box_scores ne contient QUE des lignes "a joue" (les DNP
    sont filtres a l'ingestion, cf. refresh_daily.py/load_to_sqlite.py), donc
    la frequence d'apparition EST deja un proxy direct du temps de jeu
    habituel. Plafonne a top_n (15, taille type d'un roster actif NBA) --
    au-dela, un joueur apparait trop rarement pour qu'une proba individuelle
    fiable en soit tiree de toute facon.

    Limite volontaire assumee, meme esprit que _team_starters() : aucune
    confirmation officielle de qui sera sur la feuille de match ce soir-la
    (pas de source temps reel dans ce projet) -- un joueur blesse/en
    load-management la veille du calcul mais absent depuis longtemps de ce
    classement (donc PAS dans le bassin) est simplement exclu comme s'il
    n'existait pas, plutot que force a une proba de DNP artificiellement
    haute."""
    rows = (
        _nba_games_only(client.table("stats_box_scores")
        .select("player_id, game_date"))
        .eq("team_id", team_id)
        .lt("game_date", str(as_of_date))
        .order("game_date", desc=True)
        .order("player_id")
        .limit(n_recent_games * 15)
        .execute()
        .data
    )
    counts = Counter(r["player_id"] for r in rows)
    roster = [pid for pid, _ in counts.most_common(top_n)]
    if not roster:
        raise ValueError(f"Aucun joueur recent trouve pour l'equipe (team_id={team_id}).")
    return roster


# Stats sommables dont on sait lire la correlation dans stats_box_scores (S2).
_CORRELATION_COLUMNS = {
    "pts": "pts", "reb": "reb", "ast": "ast", "fg3m": "fg3m", "stl": "stl", "blk": "blk", "fga": "fga",
    "fg3a": "fg3a", "oreb": "oreb", "tov": "tov", "pf": "pf", "ftm": "ftm", "fta": "fta", "fgm": "fgm",
}
CORRELATION_WINDOW = 20
CORRELATION_MIN_GAMES = 8


def _player_sum_variance(client, player_id: int, stats: list[str], scales: list[float], as_of_date=None) -> float:
    """Variance de la SOMME de plusieurs stats d'un meme joueur (S2, Lot 1) :
    sum_i sum_j rho_ij * s_i * s_j. Avant, on prenait sum s_i^2 (independance),
    or pts/reb/ast montent ensemble avec les minutes -> variance sous-estimee,
    probas trop tranchees sur un cumul type PRA. rho_ij = correlation observee
    sur les CORRELATION_WINDOW derniers matchs, reduite vers 0 selon la taille
    de l'echantillon (n / (n + 10)). Une stat inconnue ou moins de
    CORRELATION_MIN_GAMES matchs : independance (comportement precedent)."""
    independent = sum(sc ** 2 for sc in scales)
    if len(stats) < 2 or any(st not in _CORRELATION_COLUMNS for st in stats):
        return independent
    cols = list(dict.fromkeys(_CORRELATION_COLUMNS[st] for st in stats))
    query = _nba_games_only(client.table("stats_box_scores").select(", ".join(cols))).eq("player_id", player_id)
    if as_of_date is not None:
        query = query.lt("game_date", str(as_of_date))
    rows = query.order("game_date", desc=True).limit(CORRELATION_WINDOW).execute().data
    if len(rows) < CORRELATION_MIN_GAMES:
        return independent
    frame = pd.DataFrame(rows)[cols].astype(float)
    corr = frame.corr().fillna(0.0)
    shrink = len(frame) / (len(frame) + 10)
    variance = 0.0
    for i, si in enumerate(stats):
        for j, sj in enumerate(stats):
            if i == j:
                rho = 1.0
            else:
                ci, cj = _CORRELATION_COLUMNS[si], _CORRELATION_COLUMNS[sj]
                rho = 0.0 if ci == cj else float(corr.loc[ci, cj]) * shrink
            variance += rho * scales[i] * scales[j]
    return max(variance, 0.0)


def _resolve_weighted_operand(
    client, kind: str, players: list[str], team_side: str | None, stats: list[str],
    home_team_id: int, away_team_id: int, as_of_date, season: str | None = None,
) -> tuple[float, float, dict]:
    """Somme de moyennes + combinaison des variances (independance ENTRE
    joueurs ; entre stats d'un MEME joueur, correlation observee, cf.
    _player_sum_variance()) sur UN OU PLUSIEURS joueurs ET/OU UNE OU PLUSIEURS stats -- generalise
    _resolve_comparison_operand() (chantier duel, 24/08/2026) au cas
    MULTI-STATS (24/08/2026, chantier combo, GAPS_OUVERTS.md -- ex. PRA :
    "Wembanyama 25+ points, 12+ rebonds ET 8+ passes cumules" = 1 joueur, 3
    stats sommees) en plus du multi-joueurs deja gere (ex. "Castle+Harper
    > 40 points cumules" = 2 joueurs, 1 stat). Meme geste dans les 2 cas :
    additionner les moyennes de chaque (joueur, stat), combiner les
    variances -- pas de distinction de code entre "1 vs plusieurs".

    kind="TEAM" : team_side ("domicile"/"exterieur"), players ignore.
    kind="PLAYER" : players (1+ noms), team_side ignore.

    home_team_id/away_team_id : les 2 VRAIES equipes du match vise (deja
    resolues cote appelant) -- necessaires pour deduire le contexte
    domicile/exterieur de chaque operande (equipe ou joueur)."""
    if kind == "TEAM":
        is_home = team_side == "domicile"
        team_id = home_team_id if is_home else away_team_id
        opponent_id = away_team_id if is_home else home_team_id
        means, variances = [], []
        if len(stats) > 1 and any(s in TEAM_PCT_MAKES_ATTEMPTS for s in stats):
            raise ValueError("un pourcentage ne s'additionne pas a une autre stat.")
        for stat in stats:
            mean_scale = _team_pct_mean_scale if stat in TEAM_PCT_MAKES_ATTEMPTS else _team_stat_mean_scale
            mean, scale = mean_scale(client, stat, team_id, opponent_id, is_home, as_of_date, season=season)
            means.append(mean)
            variances.append(scale ** 2)
        return sum(means), math.sqrt(sum(variances)), {"team_id": team_id}

    means, variances, player_ids, player_team_ids = [], [], [], []
    for name in players:
        player_id, _ = find_player(client, name)
        player_team_id = _player_current_team_id(client, player_id, as_of_date)
        player_ids.append(player_id)
        player_team_ids.append(player_team_id)
        if player_team_id not in (home_team_id, away_team_id):
            # Joueur absent des 2 equipes de ce match (26/08/2026,
            # GAPS_OUVERTS.md, gap not_in_match COMPARISON/COMBO) -- sa
            # contribution reelle est 0 pour TOUTE stat COMPTEE (il ne joue
            # pas ce soir-la), pas une erreur : mean=0/scale=0 s'additionne
            # simplement au reste de l'operande (utile pour une somme
            # multi-joueurs ou un seul est hors match) plutot que de faire
            # echouer tout le pari. Meme principe que not_in_match cote
            # PLAYER simple (structureAndScoreBet.ts, 21/08/2026), mais
            # applique ici via le VRAI roster (find_team/
            # _player_current_team_id) plutot qu'un flag auto-declare par
            # l'IA -- plus fiable, et ne necessite aucun champ de schema
            # supplementaire.
            continue
        is_home = 1 if player_team_id == home_team_id else 0
        opponent_id = away_team_id if is_home else home_team_id
        scales = []
        for stat in stats:
            mean, scale = _player_stat_mean_scale(client, player_id, stat, opponent_id=opponent_id, is_home=is_home, as_of_date=as_of_date)
            means.append(mean)
            scales.append(scale)
        variances.append(_player_sum_variance(client, player_id, stats, scales, as_of_date))
    return sum(means), math.sqrt(sum(variances)), {"player_ids": player_ids, "player_team_ids": player_team_ids}


def _resolve_comparison_operand(
    client, operand: dict, home_team_id: int, away_team_id: int, as_of_date, season: str | None = None,
) -> tuple[float, float, dict]:
    """Un cote d'un duel ("gauche" ou "droite") -- soit une equipe
    (kind=TEAM, {"equipe": "domicile"|"exterieur", "stat": ...}), soit une
    liste d'UN OU PLUSIEURS joueurs de MEME stat sommes (kind=PLAYER,
    {"joueurs": [...], "stat": ...}). Fine enveloppe de
    _resolve_weighted_operand() (cas particulier : UNE seule stat) --
    generalise au multi-stats pour le chantier combo, cf. sa docstring."""
    if operand["kind"] == "TEAM":
        return _resolve_weighted_operand(
            client, "TEAM", [], operand["equipe"], [operand["stat"]], home_team_id, away_team_id, as_of_date, season,
        )
    return _resolve_weighted_operand(
        client, "PLAYER", operand["joueurs"], None, [operand["stat"]], home_team_id, away_team_id, as_of_date, season,
    )


# Le joueur fait partie du total de son equipe : quand il marque plus, elle aussi.
# Correlation observee match par match (nba.db, 5 saisons, joueurs pesant au moins
# 10 % de la stat de leur equipe, ecarts a leur moyenne de saison).
_PLAYER_TEAM_CORRELATION = {"pts": 0.24, "reb": 0.30, "ast": 0.33, "fg3m": 0.36, "stl": 0.35, "blk": 0.41}
_DEFAULT_PLAYER_TEAM_CORRELATION = 0.30


def _difference_min_scale(left: dict, right: dict) -> float:
    """MIN_SCALE vise les stats comptees : sur un pourcentage (0 a 1), il ecraserait tout."""
    return 1e-4 if left["stat"] in TEAM_PCT_MAKES_ATTEMPTS and right["stat"] in TEAM_PCT_MAKES_ATTEMPTS else MIN_SCALE


def _player_team_correlation(left: dict, right: dict, meta_l: dict, meta_r: dict) -> float:
    """Correlation entre un joueur et SA propre equipe sur la meme stat, 0 sinon."""
    if {left["kind"], right["kind"]} != {"PLAYER", "TEAM"} or left["stat"] != right["stat"]:
        return 0.0
    player_meta, team_meta = (meta_l, meta_r) if left["kind"] == "PLAYER" else (meta_r, meta_l)
    if set(player_meta.get("player_team_ids") or []) != {team_meta["team_id"]}:
        return 0.0
    return _PLAYER_TEAM_CORRELATION.get(left["stat"], _DEFAULT_PLAYER_TEAM_CORRELATION)


def _is_whole_stat(stat: str) -> bool:
    return stat not in STATS_CONTINUES and stat not in TEAM_PCT_MAKES_ATTEMPTS


def _operands_presence(client, metas: list[dict], home_team_id: int, away_team_id: int, as_of_date) -> float:
    """Chance que TOUS les joueurs nommes jouent, chacun compte une fois. 0 si l'un d'eux
    n'est dans aucune des deux equipes : la resolution perd ce pari (R6)."""
    teams = {pid: tid for m in metas for pid, tid in zip(m.get("player_ids", []), m.get("player_team_ids", []))}
    if any(tid not in (home_team_id, away_team_id) for tid in teams.values()):
        return 0.0
    return math.prod(_play_probability(client, pid, tid, as_of_date) for pid, tid in teams.items())


def _compute_comparison_proba_once(
    client, left: dict, right: dict, relation: str, multiplier: float, threshold: float | None,
    home_team_id: int, away_team_id: int, as_of_date, season: str | None = None,
) -> dict:
    """Pari DUEL/COMPARAISON (24/08/2026, GAPS_OUVERTS.md) -- P(gauche >
    multiplier * droite) [relation="GT"], P(|gauche - droite| < threshold)
    [relation="DIFF_LT"], ou P(gauche > threshold OU droite > threshold)
    [relation="OR", ajoute le 24/08/2026, chantier "petits gains groupes" --
    cas "Hauser OU Pritchard reussit au moins 3 paniers a 3 points", CHAQUE
    cote compare a un MEME seuil fixe plutot qu'a l'autre cote]. Combine 2
    predictions (moyenne, dispersion) resolues independamment via
    _resolve_comparison_operand() par une approximation NORMALE de la
    difference (gauche - k*droite ~ Normale, moyenne = moyG - k*moyD,
    ecart-type = sqrt(scaleG^2 + (k*scaleD)^2)) -- hypothese d'INDEPENDANCE
    entre les 2 cotes (aucune correlation modelisee, ex. un match a rythme
    eleve qui booste les 2 cotes a la fois) et approximation normale meme
    pour les stats Poisson (assumees avec l'utilisateur le 24/08/2026, cf.
    _player_stat_mean_scale). OR reutilise la MEME hypothese d'independance
    pour combiner les 2 probas individuelles (P(A union B) = P(A)+P(B)-
    P(A)*P(B))."""
    mean_l, scale_l, meta_l = _resolve_comparison_operand(client, left, home_team_id, away_team_id, as_of_date, season)
    mean_r, scale_r, meta_r = _resolve_comparison_operand(client, right, home_team_id, away_team_id, as_of_date, season)

    if relation == "GT":
        diff_mean = mean_l - multiplier * mean_r
        rho = _player_team_correlation(left, right, meta_l, meta_r)
        variance = scale_l ** 2 + (multiplier * scale_r) ** 2 - 2 * rho * multiplier * scale_l * scale_r
        diff_scale = max(math.sqrt(max(variance, 0.0)), _difference_min_scale(left, right))
        # Ecart entier (memes stats comptees, multiplicateur entier) : "plus que" = au moins 1 de plus.
        whole = float(multiplier).is_integer() and _is_whole_stat(left["stat"]) and _is_whole_stat(right["stat"])
        proba = proba_normale(0, diff_mean, diff_scale, "OVER", entier=whole)
    elif relation == "DIFF_LT":
        if threshold is None:
            raise ValueError("threshold obligatoire pour la relation DIFF_LT.")
        diff_mean = mean_l - mean_r
        diff_scale = max(math.sqrt(scale_l ** 2 + scale_r ** 2), _difference_min_scale(left, right))
        bound = borne(threshold, "UNDER", _is_whole_stat(left["stat"]) and _is_whole_stat(right["stat"]))
        proba = float(norm.cdf(bound, loc=diff_mean, scale=diff_scale) - norm.cdf(-bound, loc=diff_mean, scale=diff_scale))
    else:  # "OR"
        if threshold is None:
            raise ValueError("threshold obligatoire pour la relation OR.")
        # Un cote absent est perdu, l'autre peut encore gagner.
        proba_l = proba_normale(threshold, mean_l, max(scale_l, MIN_SCALE), "OVER", _is_whole_stat(left["stat"]))
        proba_r = proba_normale(threshold, mean_r, max(scale_r, MIN_SCALE), "OVER", _is_whole_stat(right["stat"]))
        same_players = set(meta_l.get("player_ids", [])) == set(meta_r.get("player_ids", []))
        if not same_players:
            proba_l *= _operands_presence(client, [meta_l], home_team_id, away_team_id, as_of_date)
            proba_r *= _operands_presence(client, [meta_r], home_team_id, away_team_id, as_of_date)
        proba = proba_l + proba_r - proba_l * proba_r
        if same_players:  # une seule absence fait tomber les deux cotes
            proba *= _operands_presence(client, [meta_l], home_team_id, away_team_id, as_of_date)
    if relation != "OR":
        proba *= _operands_presence(client, [meta_l, meta_r], home_team_id, away_team_id, as_of_date)

    return {
        "proba": float(proba),
        "detail": (
            f"gauche : moyenne={mean_l:.1f} (+/-{scale_l:.1f}) | droite : moyenne={mean_r:.1f} (+/-{scale_r:.1f})"
        ),
        "left_meta": meta_l,
        "right_meta": meta_r,
    }


def compute_comparison_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_comparison_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE."""
    return _compute_with_consistency_check(lambda: _compute_comparison_proba_once(*args, **kwargs))


def _condition_proba(
    client, condition: dict, home_team_id: int, away_team_id: int, as_of_date, season: str | None = None,
) -> tuple[float, dict]:
    """P(1 condition d'un pari COMBO) + metadonnees pour stockage
    (24/08/2026, GAPS_OUVERTS.md, chantier combo). condition :
    {"kind": "PLAYER"|"TEAM", "joueurs": [...], "equipe":
    "domicile"|"exterieur", "stats": [...], "seuil": float|None,
    "comparison": "OVER"|"UNDER"}.

    2 chemins selon le nombre d'entites/stats impliquees :
    - SIMPLE (1 entite, 1 stat) : reutilise TEL QUEL compute_proba()/
      _compute_team_stat_proba_once() -- couverture complete (regression,
      classifier dd/td, pourcentage ft/fg/fg3), aucune restriction, aucun
      nouveau code de calcul.
    - SOMME (plusieurs entites et/ou plusieurs stats, ex. PRA "25pts+
      12reb+8pas" ou cumul multi-joueurs "Castle+Harper>40pts") :
      _resolve_weighted_operand() (moyenne/variance combinees, meme
      mecanisme que le chantier duel) + norm.cdf -- restreint aux stats
      COMPTEES (REGRESSION_STATS cote joueur) : pas de moyenne pour un
      pourcentage/classifieur."""
    kind = condition["kind"]
    stats = condition["stats"]
    seuil = condition.get("seuil")
    comparison = condition["comparison"]
    players = condition.get("joueurs") or []

    # Vainqueur du match (S4, Lot 1, 20/10/2026) : pseudo-stat "win", condition
    # d'EQUIPE seule, sans seuil -- OVER = l'equipe gagne, UNDER = elle perd
    # (pas de nul en NBA). Reutilise home_win.joblib tel quel.
    if kind == "TEAM" and stats == [COMBO_WIN_STAT]:
        p_home = compute_home_win_proba(client, home_team_id, away_team_id, as_of_date, season=season)["p_home_win"]
        is_home = condition["equipe"] == "domicile"
        p_win = p_home if is_home else 1 - p_home
        proba = 1 - p_win if comparison == "UNDER" else p_win
        return float(proba), {"kind": "TEAM", "team_id": home_team_id if is_home else away_team_id, "stats": stats}

    # Titulaire ou remplacant (S8, Lot 1) : pseudo-stat "starter", condition
    # JOUEUR seule (1 joueur), sans seuil -- OVER = titulaire, UNDER =
    # remplacant. Un joueur qui ne joue pas ce match rend la condition fausse
    # (meme convention que la resolution : pas de ligne de box score = faux).
    if kind == "PLAYER" and stats == [COMBO_STARTER_STAT]:
        player_id, _ = find_player(client, players[0])
        player_team_id = _player_current_team_id(client, player_id, as_of_date)
        meta = {"kind": "PLAYER", "player_ids": [player_id], "stats": stats}
        if player_team_id not in (home_team_id, away_team_id):
            return 0.0, meta
        p_start = _player_start_rate(client, player_id, player_team_id, as_of_date)
        meta["player_team_ids"] = [player_team_id]
        return float(1 - p_start if comparison == "UNDER" else p_start), meta

    # Ecart final signe (S3, Lot 1) : pseudo-stat "margin", condition d'EQUIPE
    # seule, avec seuil (peut etre negatif : handicap "+5,5" = OVER -5,5).
    # Ecart de l'equipe = ses points - ceux de l'adversaire, prolongation
    # comprise ; loi recalee sur home_win (cf. _margin_dist).
    if kind == "TEAM" and stats == [COMBO_MARGIN_STAT]:
        mean_m, s_m = _margin_dist(client, home_team_id, away_team_id, as_of_date, season=season)
        proba = _margin_events_proba(mean_m, s_m, [_margin_event(condition)])
        is_home = condition["equipe"] == "domicile"
        return float(proba), {"kind": "TEAM", "team_id": home_team_id if is_home else away_team_id, "stats": stats}

    # Stats de PERIODE d'equipe (S4 fin, 20/10/2026) : "qwon" (quarts-temps
    # remportes) et "win_q1".."win_h2" (remporte la periode). Memes modeles que
    # le pari periode (QUARTERS_WON_COUNT / QUARTER_WINNER / HALF_WINNER). Le
    # lien avec les autres conditions (ex. un % aux tirs sur le match entier)
    # reste en independance -- limite connue, a reprendre avec S2.
    if kind == "TEAM" and len(stats) == 1 and stats[0] in COMBO_PERIOD_STATS:
        is_home = condition["equipe"] == "domicile"
        team_id = home_team_id if is_home else away_team_id
        opponent_id = away_team_id if is_home else home_team_id
        if stats[0] == COMBO_QUARTERS_WON_STAT:
            # Strict comme le reste du combo : seuil deja converti en strict cote TS
            # (« les 4 » = au moins 4 = OVER 3).
            result = _compute_period_proba_once(
                client, "QUARTERS_WON_COUNT", None, team_id, opponent_id, home_team_id, away_team_id,
                False, seuil, comparison, as_of_date, season=season,
            )
            proba = result["proba"]
        else:
            period = stats[0][4:].upper()
            result = _compute_period_proba_once(
                client, "QUARTER_WINNER" if period.startswith("Q") else "HALF_WINNER", period, team_id, opponent_id,
                home_team_id, away_team_id, None, None, None, as_of_date, season=season,
            )
            proba = 1 - result["proba"] if comparison == "UNDER" else result["proba"]
        return float(proba), {"kind": "TEAM", "team_id": team_id, "stats": stats}

    is_simple = (kind == "TEAM" and len(stats) == 1) or (kind == "PLAYER" and len(players) == 1 and len(stats) == 1)

    if is_simple:
        stat = stats[0]
        if kind == "TEAM":
            is_home = condition["equipe"] == "domicile"
            team_id = home_team_id if is_home else away_team_id
            opponent_id = away_team_id if is_home else home_team_id
            compute = _compute_team_pct_proba_once if stat in TEAM_PCT_MAKES_ATTEMPTS else _compute_team_stat_proba_once
            result = compute(
                client, stat, team_id, opponent_id, is_home, seuil, comparison, as_of_date, season=season,
            )
            return result["proba"], {"kind": "TEAM", "team_id": team_id, "stats": stats}

        name = players[0]
        player_id, _ = find_player(client, name)
        player_team_id = _player_current_team_id(client, player_id, as_of_date)
        if player_team_id not in (home_team_id, away_team_id):
            # Joueur absent des 2 equipes de ce match : il ne jouera pas, donc
            # la condition est fausse dans les deux sens, "moins de" compris (R6,
            # meme regle que la resolution).
            proba = 0.0
            return proba, {"kind": "PLAYER", "player_ids": [player_id], "stats": stats}
        is_home = 1 if player_team_id == home_team_id else 0
        opponent_id = away_team_id if is_home else home_team_id
        result = compute_proba(
            client, player_id, stat, seuil, opponent_id=opponent_id, is_home=is_home, as_of_date=as_of_date, comparison=comparison,
        )
        return result["proba"], {"kind": "PLAYER", "player_ids": [player_id], "player_team_ids": [player_team_id], "stats": stats}

    # Cas SOMME -- plusieurs entites et/ou plusieurs stats.
    for s in stats:
        if s not in REGRESSION_STATS:
            raise ValueError(
                f"stat non supportee pour une condition combo a plusieurs entites/stats : {s} "
                f"(seules les stats comptees le sont : {sorted(REGRESSION_STATS)})"
            )
    if seuil is None:
        raise ValueError("seuil obligatoire pour une condition combo somme (pas de forme dd/td multi-entites).")
    team_side = condition.get("equipe") if kind == "TEAM" else None
    mean, scale, meta = _resolve_weighted_operand(
        client, kind, players, team_side, stats, home_team_id, away_team_id, as_of_date, season,
    )
    proba = proba_normale(seuil, mean, max(scale, MIN_SCALE), comparison, entier=not STATS_CONTINUES.intersection(stats))
    if any(t not in (home_team_id, away_team_id) for t in meta.get("player_team_ids", [])):
        proba = 0.0  # un des joueurs ne joue pas ce match : condition fausse (R6)
    # "kind" ajoute ici (pas dans _resolve_weighted_operand()) -- forme de
    # retour uniforme avec la branche SIMPLE ci-dessus, cote appelant
    # (statsService.ts) n'a pas besoin de deviner kind depuis les cles
    # presentes (player_ids vs team_id).
    meta["kind"] = kind
    meta["stats"] = stats
    return proba, meta


def _condition_group_proba(
    client, group: list[dict], home_team_id: int, away_team_id: int, as_of_date, season: str | None = None,
) -> tuple[float, list[dict], list[float]]:
    """P(AU MOINS UNE condition du groupe est vraie) -- etape 7 du plan de
    reprise post-audit (25/08/2026, GAPS_OUVERTS.md, "OU imbrique dans un
    ET"). 1 seule condition dans le groupe : comportement INCHANGE (P =
    P(condition), meme chemin que _condition_proba() seul avant cette
    etape). 2+ conditions : P(union) = 1 - produit(1 - P(condition_i))
    sous INDEPENDANCE -- MEME formule EXACTE que relation="OR" deja
    utilisee pour COMPARISON (P(A∪B) = P(A)+P(B)-P(A)*P(B), generalisee a
    N termes), pas une nouvelle approximation."""
    probas = []
    metas = []
    for condition in group:
        p, meta = _condition_proba(client, condition, home_team_id, away_team_id, as_of_date, season=season)
        probas.append(p)
        metas.append(meta)
    if len(group) == 1:
        return probas[0], metas, probas
    proba_union = 1.0
    for p in probas:
        proba_union *= (1 - p)
    return 1 - proba_union, metas, probas


# Chantier combo, correction de correlation dd/td (etape 7 bis, 25/08/2026,
# GAPS_OUVERTS.md) -- trouve par l'utilisateur en testant l'etape 7 : dd/td
# est DEFINI comme >=2/>=3 des 5 categories ci-dessous >=10 -- un pari qui
# combine dd/td ET un seuil explicite sur UNE de CES MEMES categories pour
# LE MEME joueur (ex. "triple-double AVEC 40+points ET 20+rebonds ou
# passes", ex. reel du corpus qui a motive l'etape 7 elle-meme ; "double-
# double ET marque au moins 12 points", 2e exemple reel trouve en
# recherchant d'autres cas similaires) n'est PAS independant -- le seuil
# supplementaire est souvent QUASI IMPLIQUE par le dd/td (surtout si son
# seuil est <= 10), les multiplier comme des evenements independants
# effondre artificiellement la proba (verifie : Jamal Murray "triple-double
# + 25pts + 8reb-ou-8pas" donnait 0.04% avant ce correctif).
#
# 1ere tentative ABANDONNEE (gardee en memoire pour ne pas la retenter) :
# modeliser les 5 categories comme des variables NORMALES INDEPENDANTES
# ENTRE ELLES et enumerer leurs combinaisons pour recalculer dd/td "depuis
# zero". Teste, PIRE que le bug d'origine : la vraie P(td) EST correlee
# entre categories dans la realite (un gros match eleve plusieurs
# categories a la fois -- minutes/rythme/forme du soir), donc l'independance
# ENTRE categories sous-estime massivement P(td) elle-meme (verifie :
# 0.0015% au lieu des 0.577% du classifieur reellement entraine sur des
# vrais matchs -- pire que le probleme a corriger).
#
# Approche retenue : NE JAMAIS retoucher P(dd/td) elle-meme (classifieur
# deja entraine sur des vrais matchs, deja bien calibre) -- corrige
# uniquement le FACTEUR des conditions supplementaires, via une probabilite
# CONDITIONNELLE a l'interieur de LEUR PROPRE categorie (P(categorie>=seuil)
# / P(categorie>=10), aucune hypothese d'independance ENTRE categories
# necessaire ici, juste une queue de distribution conditionnelle sur UNE
# seule variable) :
# - seuil <= 10 : quasi implique par dd/td des que cette categorie compte
#   parmi celles qui l'ont declenche -- facteur = 1.0 (pas de penalite).
# - seuil > 10  : facteur = P(categorie >= seuil) / P(categorie >= 10).
_DOUBLE_CATEGORIES = ("pts", "reb", "ast", "stl", "blk")


def _find_correlated_player_clusters(conditions: list[list[dict]]) -> dict[str, list[int]]:
    """{nom_joueur: [indices de groupe impliques]} pour chaque joueur ayant
    2+ conditions PLAYER simples (1 joueur, 1 stat -- exclut les conditions
    "somme" a plusieurs joueurs/stats, qui n'ont pas ce probleme de
    tautologie) portant sur dd/td ou une des 5 categories ci-dessus, ET AU
    MOINS UNE d'entre elles etant dd/td (sinon pas de correlation
    particuliere a corriger -- 2 seuils simples sur pts/reb pour le meme
    joueur restent traites independamment, meme simplification acceptee
    partout ailleurs dans ce chantier)."""
    by_player: dict[str, list[int]] = {}
    has_dd_td: dict[str, bool] = {}
    for i, group in enumerate(conditions):
        for c in group:
            if c["kind"] != "PLAYER":
                continue
            players = c.get("joueurs") or []
            stats = c["stats"]
            if len(players) != 1 or len(stats) != 1:
                continue
            stat = stats[0]
            if stat not in _DOUBLE_CATEGORIES and stat not in ("dd", "td"):
                continue
            name = players[0]
            indices = by_player.setdefault(name, [])
            if i not in indices:
                indices.append(i)
            if stat in ("dd", "td"):
                has_dd_td[name] = True
    return {name: idxs for name, idxs in by_player.items() if len(idxs) >= 2 and has_dd_td.get(name)}


def _dd_td_conditional_factor(mean: float, scale: float, threshold: float, comparison: str) -> float | None:
    """Facteur multiplicatif pour UNE condition sur une categorie dd/td
    (etape 7 bis) -- None si non applicable (retombe sur l'independance
    simple pour CETTE condition precise) : comparison="UNDER" n'a pas
    d'exemple reel et sa relation logique avec "categorie>=10" est bien
    moins nette (categorie<seuil<=10 n'est ni implique ni contredit par
    dd/td) -- pas de formule fiable, prudence plutot que deviner."""
    if comparison == "UNDER":
        return None
    if threshold < 10:  # seuil strict : "plus de 9" = 10 ou plus
        return 1.0
    p_threshold = proba_normale(threshold, mean, scale)
    p_ten = proba_normale(9, mean, scale)
    if p_ten <= 0:
        return 0.0
    return float(min(max(p_threshold / p_ten, 0.0), 1.0))


COMBO_WIN_STAT = "win"
COMBO_MARGIN_STAT = "margin"
COMBO_STARTER_STAT = "starter"
COMBO_QUARTERS_WON_STAT = "qwon"
COMBO_PERIOD_STATS = ("qwon", "win_q1", "win_q2", "win_q3", "win_q4", "win_h1", "win_h2")


def _is_win_group(group: list[dict]) -> bool:
    return len(group) == 1 and group[0]["kind"] == "TEAM" and group[0]["stats"] == [COMBO_WIN_STAT]


def _is_margin_group(group: list[dict]) -> bool:
    """Groupe a 1 condition portant sur l'issue du match : vainqueur (win) ou
    ecart final signe (margin, S3)."""
    return len(group) == 1 and group[0]["kind"] == "TEAM" and group[0]["stats"] in ([COMBO_WIN_STAT], [COMBO_MARGIN_STAT])


def _margin_event(cond: dict) -> tuple[float, bool]:
    """Condition win/margin -> evenement sur M = pts_domicile - pts_exterieur :
    (c, True) = "M > c", (c, False) = "M < c". win : c = 0. margin (ecart de
    l'equipe T = M si domicile, -M si exterieur, seuil deja strict) : T > s
    <=> M > s (domicile) ou M < -s (exterieur)."""
    is_home = cond["equipe"] == "domicile"
    over = cond["comparison"] == "OVER"
    c = 0.0 if cond["stats"] == [COMBO_WIN_STAT] else float(cond["seuil"])
    if is_home:
        return c, over
    return -c, not over


def _margin_dist(client, home_team_id: int, away_team_id: int, as_of_date, season: str | None = None) -> tuple[float, float]:
    """(moyenne, ecart-type) de M = pts_domicile - pts_exterieur, normale dont
    l'ecart-type vient des modeles de points d'equipe et la moyenne est
    recalee pour que P(M > 0) = p_home_win (home_win.joblib reste la
    reference de victoire)."""
    _, sh = _team_stat_mean_scale(client, "pts", home_team_id, away_team_id, True, as_of_date, season=season)
    _, sa = _team_stat_mean_scale(client, "pts", away_team_id, home_team_id, False, as_of_date, season=season)
    s_m = math.sqrt(sh ** 2 + sa ** 2)
    p_home = min(max(
        compute_home_win_proba(client, home_team_id, away_team_id, as_of_date, season=season)["p_home_win"], 1e-6
    ), 1 - 1e-6)
    return s_m * float(norm.ppf(p_home)), s_m


def _margin_bound(c: float, greater: bool) -> float:
    """Demi-point sur l'ecart final. Pas de match nul : entre -1 et +1, la borne reste 0,
    pour que P(M > 0) reste exactement la proba de victoire."""
    b = borne(c, "OVER" if greater else "UNDER")
    return 0.0 if abs(b) == 0.5 and float(c).is_integer() else b


def _margin_events_proba(mean: float, s_m: float, events: list[tuple[float, bool]]) -> float:
    """P(tous les evenements sur M), intersection de demi-droites."""
    lo, hi = -math.inf, math.inf
    for c, greater in events:
        c = _margin_bound(c, greater)
        if greater:
            lo = max(lo, c)
        else:
            hi = min(hi, c)
    if lo >= hi:
        return 0.0
    return float(norm.cdf(hi, loc=mean, scale=s_m) - norm.cdf(lo, loc=mean, scale=s_m))


def _is_team_pts_group(group: list[dict]) -> bool:
    return (
        len(group) == 1 and group[0]["kind"] == "TEAM" and group[0]["stats"] == ["pts"]
        and group[0].get("seuil") is not None
    )


def _win_and_team_pts_joint(
    client, win_cond: dict, pts_cond: dict, home_team_id: int, away_team_id: int, as_of_date, season: str | None = None,
) -> float:
    """P(issue du match ET points d'une equipe) sous un modele normal bivarie
    (S4, 20/10/2026 ; etendu a l'ecart final, S3). Le produit des deux probas
    suppose l'independance, fausse : une equipe qui marque beaucoup gagne bien
    plus souvent. Modele : pts_home et pts_away normales independantes
    (moyennes et ecarts des modeles equipe), M = pts_home - pts_away
    d'ecart-type s = sqrt(sh^2+sa^2), recale pour que P(M>0) = p_home_win
    (home_win.joblib, la reference de victoire). Correlation corr(pts_home, M)
    = +sh/s, corr(pts_away, M) = -sa/s. win_cond est une condition win ou
    margin (evenement M > c ou M < c). Seules les points d'equipe sont
    corriges : les autres stats (rebonds, passes, stats joueur) restent
    traitees en independance."""
    from scipy.stats import multivariate_normal

    mu_h, sh = _team_stat_mean_scale(client, "pts", home_team_id, away_team_id, True, as_of_date, season=season)
    mu_a, sa = _team_stat_mean_scale(client, "pts", away_team_id, home_team_id, False, as_of_date, season=season)
    mean_m, s_m = _margin_dist(client, home_team_id, away_team_id, as_of_date, season=season)
    c, greater = _margin_event(win_cond)
    # Z2 = (M - mean_m) / s ; M > c <=> -Z2 < -b ; M < c <=> Z2 < b, b = (c - mean_m) / s
    b = (_margin_bound(c, greater) - mean_m) / s_m
    f2 = -1.0 if greater else 1.0
    c2 = -b if greater else b

    pts_is_home = pts_cond["equipe"] == "domicile"
    mu_x, sx = (mu_h, sh) if pts_is_home else (mu_a, sa)
    rho = (sh if pts_is_home else -sa) / s_m
    a = (borne(pts_cond["seuil"], pts_cond["comparison"]) - mu_x) / sx
    f1 = -1.0 if pts_cond["comparison"] == "OVER" else 1.0  # pts > t <=> -Z1 < -a ; pts < t <=> Z1 < a
    c1 = -a if pts_cond["comparison"] == "OVER" else a

    r = min(max(rho * f1 * f2, -0.999), 0.999)
    joint = multivariate_normal(mean=[0.0, 0.0], cov=[[1.0, r], [r, 1.0]]).cdf([c1, c2])
    return float(min(max(joint, 0.0), 1.0))


def _same_variable_intersections(
    conditions: list[list[dict]], group_probas: list[float], consumed_groups: set[int],
) -> list[float]:
    """Groupes a 1 condition OVER/UNDER sur la MEME variable (type, equipe,
    joueurs, stats) -> une proba d'intersection par variable ; marque les
    groupes concernes comme consommes. Exclut l'issue du match (traitee a
    part, _margin_events_proba), dd/td et les conditions sans seuil. Bornes
    de meme sens : la plus stricte (proba la plus faible) l'emporte."""
    by_variable: dict[tuple, list[int]] = {}
    for i, group in enumerate(conditions):
        if i in consumed_groups or len(group) != 1 or _is_margin_group(group):
            continue
        c = group[0]
        if c.get("seuil") is None or c.get("comparison") not in ("OVER", "UNDER") or c["stats"][0] in ("dd", "td"):
            continue
        key = (c["kind"], c.get("equipe"), tuple(sorted(c.get("joueurs") or [])), tuple(c["stats"]))
        by_variable.setdefault(key, []).append(i)

    result = []
    for indices in by_variable.values():
        if len(indices) < 2:
            continue
        overs = [group_probas[i] for i in indices if conditions[i][0]["comparison"] == "OVER"]
        unders = [group_probas[i] for i in indices if conditions[i][0]["comparison"] == "UNDER"]
        if overs and unders:
            p = max(0.0, min(overs) + min(unders) - 1.0)
        else:
            p = min(overs or unders)
        result.append(p)
        consumed_groups.update(indices)
    return result


def _combo_presence_product(
    client, group_probas: list[float], conditions_meta: list[list[dict]], condition_probas: list[list[float]],
    consumed_groups: set[int], as_of_date,
) -> float:
    """Produit des groupes non deja corriges, chance de jouer comprise. Chaque joueur
    n'est compte qu'UNE fois, meme s'il porte plusieurs conditions : son absence les fait
    toutes tomber ensemble. Un joueur qui n'apparait que dans un "OU" n'est pas
    indispensable : on enumere alors les cas ou il joue et ou il ne joue pas."""
    teams: dict[int, int] = {}
    required: set[int] = set()
    for group in conditions_meta:
        for meta in group:
            for pid, tid in zip(meta.get("player_ids", []), meta.get("player_team_ids", [])):
                teams[pid] = tid
                if len(group) == 1:
                    required.add(pid)
    if any(p == 0.0 for p in group_probas):
        return 0.0
    p_play = {pid: _play_probability(client, pid, tid, as_of_date) for pid, tid in teams.items()}

    proba = 1.0
    for pid in required:
        proba *= p_play[pid]
    optional = [pid for pid in teams if pid not in required]
    linked = {
        i for i, group in enumerate(conditions_meta)
        if i not in consumed_groups and any(pid in optional for meta in group for pid in meta.get("player_ids", []))
    }
    for i, p in enumerate(group_probas):
        if i not in consumed_groups and i not in linked:
            proba *= p
    if not linked:
        return proba

    expected = 0.0
    for state in product((True, False), repeat=len(optional)):
        absent = {pid for pid, plays in zip(optional, state) if not plays}
        weight = math.prod(p_play[pid] if plays else 1 - p_play[pid] for pid, plays in zip(optional, state))
        for i in linked:
            none_true = math.prod(
                1 - p for p, meta in zip(condition_probas[i], conditions_meta[i])
                if not absent.intersection(meta.get("player_ids", []))
            )
            weight *= 1 - none_true
        expected += weight
    return proba * expected


def _compute_combo_proba_once(
    client, conditions: list[list[dict]], home_team_id: int, away_team_id: int, as_of_date, season: str | None = None,
) -> dict:
    """Pari COMBO (24/08/2026, GAPS_OUVERTS.md ; etendu etape 7, 25/08/2026,
    "OU imbrique dans un ET") -- ET de N GROUPES (P(combo) = produit des
    P(groupe_i)), chaque groupe resolu via _condition_group_proba() (1
    condition = comportement inchange depuis le chantier combo d'origine,
    2+ = OU entre elles). INDEPENDANCE entre groupes ET entre conditions
    d'un meme groupe assumee (aucune correlation modelisee -- ex. une
    mauvaise soiree au tir correle naturellement plusieurs stats du meme
    joueur) -- meme simplification que le reste du chantier duel/combo,
    documentee explicitement plutot que cachee. EXCEPTION (etape 7 bis,
    GAPS_OUVERTS.md) : un groupe "dd/td" combine a un/des groupe(s) portant
    un seuil sur une des 5 categories sous-jacentes POUR LE MEME JOUEUR
    n'est PAS independant (dd/td EST DEFINI a partir de ces memes
    categories) -- ces groupes-la sont recalcules via
    _dd_td_conditional_factor() (probabilite CONDITIONNELLE a l'interieur
    de chaque categorie, P(dd/td) elle-meme jamais retouchee -- cf. sa
    docstring pour la 1ere tentative, moins bonne, abandonnee). Restreint
    aux clusters "propres" (le groupe dd/td ne contient QUE cette seule
    condition, aucune condition non reconnue dans les groupes "extra") --
    un cluster qui ne s'y prete pas retombe sur l'independance simple
    (jamais pire qu'avant cette etape). conditions_meta reste calcule
    normalement par groupe (sert au stockage/a la resolution, jamais a la
    proba elle-meme -- la resolution relit les vraies stats du match, elle
    n'a pas besoin de cette correction). Portee volontairement limitee (pas
    de comptage sur tout le roster, cf. ROSTER_COUNT etape 3 -- mecanisme
    different) -- cf. GAPS_OUVERTS.md pour l'exclusion restante et sa
    raison."""
    group_probas = []
    conditions_meta = []
    condition_probas = []
    for group in conditions:
        p, group_meta, probas = _condition_group_proba(client, group, home_team_id, away_team_id, as_of_date, season=season)
        group_probas.append(p)
        conditions_meta.append(group_meta)
        condition_probas.append(probas)

    clusters = _find_correlated_player_clusters(conditions)
    consumed_groups: set[int] = set()
    corrected_probas = []
    for name, group_indices in clusters.items():
        dd_td_group_idx = next((i for i in group_indices if conditions[i][0]["stats"][0] in ("dd", "td") and len(conditions[i]) == 1), None)
        if dd_td_group_idx is None:
            continue  # cluster pas "propre" (dd/td mele a autre chose dans son groupe) -- pas corrige, independance simple conservee

        player_id, _ = find_player(client, name)
        player_team_id = _player_current_team_id(client, player_id, as_of_date)
        if player_team_id not in (home_team_id, away_team_id):
            continue  # hors match : ses conditions valent deja 0 (_condition_proba)
        is_home = 1 if player_team_id == home_team_id else 0
        opponent_id = away_team_id if is_home else home_team_id

        extra_indices = [i for i in group_indices if i != dd_td_group_idx]
        ok = True
        group_factors = []
        for i in extra_indices:
            factors = []
            for c in conditions[i]:
                if c["kind"] != "PLAYER" or len(c.get("joueurs") or []) != 1 or len(c["stats"]) != 1 or c["stats"][0] not in _DOUBLE_CATEGORIES:
                    ok = False  # condition inattendue dans ce groupe (ex. OR entre 2 joueurs differents) -- prudence
                    break
                mean, scale = _player_stat_mean_scale(client, player_id, c["stats"][0], opponent_id=opponent_id, is_home=is_home, as_of_date=as_of_date)
                factor = _dd_td_conditional_factor(mean, scale, c["seuil"], c["comparison"])
                if factor is None:
                    ok = False  # comparison="UNDER", pas de formule fiable (cf. docstring)
                    break
                factors.append(factor)
            if not ok:
                break
            group_or = 1.0
            for f in factors:
                group_or *= (1 - f)
            group_factors.append(1 - group_or)

        if not ok:
            continue  # cluster pas "propre" -- pas corrige, independance simple conservee (jamais pire qu'avant)

        corrected = group_probas[dd_td_group_idx]
        for f in group_factors:
            corrected *= f
        corrected_probas.append(corrected)
        consumed_groups.update(group_indices)

    # Meme variable, plusieurs bornes (tranche "entre 101 et 110", "exactement
    # N" = OVER N-0,5 et UNDER N+0,5) : intersection, pas produit. Les deux
    # probas viennent de la meme loi, donc P(a < X < b) = P(X>a) + P(X<b) - 1.
    corrected_probas.extend(_same_variable_intersections(conditions, group_probas, consumed_groups))

    # Vainqueur x points d'equipe (S4) : un seul couple corrige (le 1er), a
    # condition qu'il y ait UN SEUL groupe vainqueur ; le reste reste en
    # independance.
    win_idx = [i for i, g in enumerate(conditions) if _is_margin_group(g)]
    pts_idx = [i for i, g in enumerate(conditions) if _is_team_pts_group(g)]
    if len(win_idx) >= 2:
        # Plusieurs conditions sur l'issue (ex. "gagne de 1 a 5" = au moins 1
        # ET au plus 5) : intersection exacte sur M, sinon le produit des
        # probas serait faux. Pas de correlation avec les points d'equipe dans
        # ce cas (limite assumee).
        mean_m, s_m = _margin_dist(client, home_team_id, away_team_id, as_of_date, season=season)
        corrected_probas.append(_margin_events_proba(mean_m, s_m, [_margin_event(conditions[i][0]) for i in win_idx]))
        consumed_groups.update(win_idx)
    elif len(win_idx) == 1 and pts_idx:
        joint = _win_and_team_pts_joint(
            client, conditions[win_idx[0]][0], conditions[pts_idx[0]][0], home_team_id, away_team_id, as_of_date, season=season,
        )
        corrected_probas.append(joint)
        consumed_groups.update([win_idx[0], pts_idx[0]])

    proba = _combo_presence_product(client, group_probas, conditions_meta, condition_probas, consumed_groups, as_of_date)
    for cp in corrected_probas:
        proba *= cp

    return {
        "proba": float(proba),
        "detail": f"{len(conditions)} groupes combines ({len(corrected_probas)} cluster(s) corrige(s) pour correlation dd/td ou vainqueur x points)"
        if corrected_probas else f"{len(conditions)} groupes combines (independance assumee)",
        "conditions_meta": conditions_meta,
    }


def compute_combo_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_combo_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE."""
    return _compute_with_consistency_check(lambda: _compute_combo_proba_once(*args, **kwargs))


def _compute_series_stat_proba_once(
    client, player_id: int, stat: str, seuil,
    team_a_id: int, team_b_id: int, player_team_id: int, as_of_date,
    season: str | None = None, comparison: str | None = None, best_of: int = 7,
) -> dict:
    """Pari SERIE (brique (c) du chantier, GAPS_OUVERTS.md) -- semantique
    retenue avec l'utilisateur le 23/08/2026 pour un pari serie ambigu : "au
    moins une fois sur la serie" (proba qu'un evenement se produise sur AU
    MOINS UN des matchs REELEMENT joues). Generique : wrappe n'IMPORTE
    LEQUEL des 12 modeles joueur existants via compute_proba() ci-dessus,
    sans aucune logique specifique a une stat ici -- seule la combinaison
    avec l'issue de la serie (simulate_series_with_stat(), series_
    probability.py) est nouvelle.

    team_a_id = equipe avec l'avantage du terrain sur la serie (mieux
    classee, recoit aux matchs 1/2/5/7 -- meme convention que
    series_probability.py). player_team_id doit valoir team_a_id ou
    team_b_id (l'equipe du joueur vise par le pari).

    comparison : "OVER" (defaut, compute_proba() renvoie deja P(stat >
    seuil)) ou "UNDER". IMPORTANT -- contrairement au cas MATCH (statsService.
    ts::predictOverUnder, qui se contente de 1-proba APRES coup), inverser le
    resultat final ICI serait FAUX : P(au moins un match UNDER) != 1 -
    P(au moins un match OVER) (2 evenements differents, pas complementaires
    a l'echelle de la serie). Il faut inverser la proba PAR MATCH (1-p) puis
    refaire tourner la simulation de serie avec cette proba inversee --
    c'est ce que fait ce bloc, avant l'appel a simulate_series_with_stat().
    Ignore comme predictOverUnder() pour les stats sans seuil (dd/td,
    CLASSIFIER_STATS) : comparison n'a pas de sens pour elles.

    2 appels a compute_home_win_proba() (deja fidele domicile/exterieur, cf.
    build_team_context()) + 2 appels a compute_proba() pour le JOUEUR (une
    fois avec is_home=1, une fois is_home=0, meme adversaire fixe tout au
    long de la serie) -- combines par simulate_series_with_stat(), qui fait
    l'hypothese que resultat du match et stat du joueur sont independants
    (aucune correlation modelisee entre "l'equipe gagne" et "le joueur
    performe" ce soir-la)."""
    if player_team_id not in (team_a_id, team_b_id):
        raise ValueError("player_team_id doit etre team_a_id ou team_b_id.")
    stat_team = "A" if player_team_id == team_a_id else "B"
    opponent_id = team_b_id if stat_team == "A" else team_a_id

    p_a_home = compute_home_win_proba(client, team_a_id, team_b_id, as_of_date, season=season)["p_home_win"]
    p_a_away = 1 - compute_home_win_proba(client, team_b_id, team_a_id, as_of_date, season=season)["p_home_win"]

    stat_home = compute_proba(client, player_id, stat, seuil, opponent_id=opponent_id, is_home=1, as_of_date=as_of_date, comparison=comparison or "OVER")
    stat_away = compute_proba(client, player_id, stat, seuil, opponent_id=opponent_id, is_home=0, as_of_date=as_of_date, comparison=comparison or "OVER")

    # Un match manque ne valide jamais le pari sur ce match, "moins de" compris.
    p_joue = _play_probability(client, player_id, player_team_id, as_of_date)
    p_stat_home, p_stat_away = stat_home["proba"] * p_joue, stat_away["proba"] * p_joue

    series = simulate_series_with_stat(
        p_a_home, p_a_away, p_stat_home, p_stat_away, stat_team, best_of=best_of,
    )

    return {
        "label": stat_home["label"],
        "proba": series["p_stat_at_least_once"],
        "p_a_wins_series": series["p_a_wins_series"],
        "p_b_wins_series": series["p_b_wins_series"],
        "length_distribution": series["length_distribution"],
        "proba_match_domicile": p_stat_home,
        "proba_match_exterieur": p_stat_away,
    }


CONSISTENCY_CHECK_NOTE = """Cause trouvee le 28/12/2026 : l'instabilite observee depuis le 23/08/2026
(memes entrees, probas differentes) ne venait ni des modeles ni de scikit-learn, mais des LECTURES. Une
lecture paginee sans ordre total laisse PostgreSQL servir chaque page dans un ordre different : des lignes
comptees deux fois, d'autres jamais lues, donc des moyennes d'equipe fausses. Mesure sur le meme match (total de
points, seuil 220) : ancien code 5 valeurs differentes en 12 calculs (0,677 a 0,752) ; avec fetch_all_rows(key=...)
50 calculs sur 50 a 0,747. Joueur, superlatif, equipe, banc et serie : 6 sur 6 identiques.

Le double calcul (2 a 3 essais compares a 0,01 pres) est donc retire : il doublait le temps de reponse et pouvait
laisser passer une valeur fausse deux fois de suite. La protection est maintenant a la source : fetch_all_rows()
impose un ordre total et refuse une lecture qui contient un doublon."""


def _compute_with_consistency_check(compute_once) -> dict:
    """Un seul calcul depuis le 28/12/2026 -- voir CONSISTENCY_CHECK_NOTE."""
    return compute_once()


def compute_series_stat_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_series_stat_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE ci-dessus pour le POURQUOI."""
    return _compute_with_consistency_check(lambda: _compute_series_stat_proba_once(*args, **kwargs))


def _recent_split_totals(client, stat: str, team_id: int, as_of_date, bench: bool, n_recent_games: int = 10) -> list[float]:
    """Total du banc (ou du 5 majeur) sur chacun des derniers matchs de la saison en cours."""
    rows = (
        _nba_games_only(client.table("stats_box_scores").select(f"game_id, game_date, season, player_id, position, {stat}"))
        .eq("team_id", team_id)
        .lt("game_date", str(as_of_date))
        .order("game_date", desc=True)
        .order("game_id")
        .order("player_id")
        .limit((n_recent_games + 1) * 18)
        .execute()
        .data
    )
    totals: dict[str, float] = {}
    for r in rows:
        if r["season"] != rows[0]["season"]:
            break
        if r["game_id"] not in totals:
            if len(totals) == n_recent_games:
                break
            totals[r["game_id"]] = 0.0
        if (not (r.get("position") or "").strip()) == bench:
            totals[r["game_id"]] += float(r[stat] or 0)
    return list(totals.values())


def _compute_roster_split_proba_once(
    client, kind: str, stat: str, team_id: int, opponent_id: int, is_home: int,
    threshold: float, comparison: str, as_of_date, season: str | None = None,
) -> dict:
    """Paris "5 majeur"/"banc" (24/08/2026, GAPS_OUVERTS.md, chantier "5
    majeur/banc") -- AUCUN modele dedie entraine : reutilise
    _player_stat_mean_scale() pour les 5 titulaires (approximes via
    _team_starters(), aucune confirmation officielle de composition avant
    le match disponible dans ce projet) et _team_stat_mean_scale() pour le
    total equipe, combines par somme/soustraction sous hypothese
    d'INDEPENDANCE -- meme simplification deja acceptee ailleurs (chantier
    duel/comparaison : "aucune correlation modelisee, ex. un match a
    rythme eleve qui booste les 2 cotes a la fois").

    kind="STARTERS_SUM" : somme des 5 titulaires vs seuil.
    kind="BENCH_SUM" : total equipe MOINS somme des titulaires -- le banc
    n'est jamais nomme joueur par joueur (effectif variable), approxime
    par soustraction plutot que par somme des remplaçants un par un.
    kind="STARTERS_SHARE" : part du total equipe marquee par les
    titulaires -- P(titulaires > seuil * total), meme mecanisme que le
    multiplicateur du chantier duel/comparaison (_compute_comparison_
    proba_once, relation GT)."""
    if kind in ("BENCH_VS", "STARTERS_VS"):
        # Les 10 derniers matchs predisent mieux le banc que les modeles joueurs (BACKTEST_PROBAS.md).
        if stat not in BANC_ET_CINQ:
            raise ValueError(f"stat non supportee pour comparer deux bancs ou deux 5 majeurs : {stat}")
        if threshold <= 0:
            raise ValueError("Le multiplicateur doit etre positif.")
        bench = kind == "BENCH_VS"
        own, opp = (
            moyenne_banc_ou_cinq(stat, bench, _recent_split_totals(client, stat, tid, as_of_date, bench))
            for tid in (team_id, opponent_id)
        )
        return {
            "label": "Banc contre banc" if bench else "5 majeur contre 5 majeur",
            "proba": proba_banc_ou_cinq_contre(stat, bench, own, opp, threshold, comparison),
            "detail": f"moyennes prédites = {own:.1f} contre {opp:.1f} (x{threshold:g}, normale)",
        }

    if stat not in REGRESSION_STATS:
        raise ValueError(
            f"stat non supportee pour un pari 5 majeur/banc : {stat} (seules les stats comptees le sont : "
            f"{sorted(REGRESSION_STATS)})"
        )
    starters = _team_starters(client, team_id, as_of_date)
    means, variances = [], []
    for pid in starters:
        mean, scale = _player_stat_mean_scale(client, pid, stat, opponent_id=opponent_id, is_home=is_home, as_of_date=as_of_date)
        means.append(mean)
        variances.append(scale ** 2)
    starters_mean = sum(means)
    starters_scale = max(math.sqrt(sum(variances)), MIN_SCALE)

    if kind == "STARTERS_SUM":
        proba = proba_normale(threshold, starters_mean, starters_scale, comparison, entier=_is_whole_stat(stat))
        return {
            "label": "Total cumulé des titulaires",
            "proba": float(proba),
            "detail": f"prediction moyenne = {starters_mean:.1f} (+/- {starters_scale:.1f}, normale, {len(starters)} titulaires)",
        }

    team_total_mean, team_total_scale = _team_stat_mean_scale(
        client, stat, team_id, opponent_id, bool(is_home), as_of_date, season=season,
    )

    if kind == "BENCH_SUM":
        bench_mean = team_total_mean - starters_mean
        bench_scale = max(math.sqrt(team_total_scale ** 2 + starters_scale ** 2), MIN_SCALE)
        proba = proba_normale(threshold, bench_mean, bench_scale, comparison, entier=_is_whole_stat(stat))
        return {
            "label": "Total cumulé du banc",
            "proba": float(proba),
            "detail": f"prediction moyenne = {bench_mean:.1f} (+/- {bench_scale:.1f}, normale, total equipe moins titulaires)",
        }

    if kind == "STARTERS_SHARE":
        diff_mean = starters_mean - threshold * team_total_mean
        diff_scale = max(math.sqrt(starters_scale ** 2 + (threshold * team_total_scale) ** 2), MIN_SCALE)
        proba_over = 1 - norm.cdf(0, loc=diff_mean, scale=diff_scale)
        proba = proba_over if comparison == "OVER" else 1 - proba_over
        share = starters_mean / team_total_mean if team_total_mean else float("nan")
        return {
            "label": "Part du total équipe marquée par les titulaires",
            "proba": float(proba),
            "detail": f"titulaires ~{starters_mean:.1f}, équipe ~{team_total_mean:.1f} ({share:.0%})",
        }

    raise ValueError(f"kind inconnu pour un pari 5 majeur/banc : {kind}")


def compute_roster_split_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_roster_split_proba_once() d'une verification de
    coherence, meme patron que les autres compute_*_proba()."""
    return _compute_with_consistency_check(lambda: _compute_roster_split_proba_once(*args, **kwargs))


# ============================================================================
# Chantier "comptage roster-wide" (etape 3 du plan de reprise post-audit,
# 25/08/2026, GAPS_OUVERTS.md) -- "au moins N joueurs remplissent une
# condition individuelle", debloque triple-double n'importe qui, DNP, nombre
# de joueurs utilises, "au moins N joueurs marquent X+".
# ============================================================================

def poisson_binomial_pmf(probs: list[float]) -> list[float]:
    """Distribution EXACTE (pas une approximation normale comme le reste du
    projet -- ici superflu, le calcul direct est trivial) du nombre de succes
    parmi des essais de Bernoulli INDEPENDANTS de probabilites DIFFERENTES
    (loi de Poisson-binomiale, pas Binomiale classique -- chaque joueur a sa
    propre proba). DP standard O(n^2) : un roster de 10-30 joueurs est donc
    instantane. Retourne pmf ou pmf[k] = P(exactement k succes).

    Meme hypothese d'INDEPENDANCE deja acceptee partout ailleurs dans ce
    projet (duel/comparaison/combo) : aucune correlation entre joueurs
    modelisee (ex. si un titulaire explose, l'usage des autres peut baisser -
    pas capture ici, cohérent avec le reste)."""
    pmf = [1.0]
    for p in probs:
        p = min(max(p, 0.0), 1.0)
        new_pmf = [0.0] * (len(pmf) + 1)
        for k, mass in enumerate(pmf):
            if mass == 0.0:
                continue
            new_pmf[k] += mass * (1 - p)
            new_pmf[k + 1] += mass * p
        pmf = new_pmf
    return pmf


def _player_condition_proba(
    client, player_id: int, stat: str, threshold, comparison, opponent_id: int, is_home: int, as_of_date=None, p_joue: float = 1.0,
) -> float:
    """P(1 joueur du bassin remplit la condition), chance de jouer comprise. Dans un
    COMPTAGE, un absent compte comme une ligne a zero (ZERO_BOX_ROW, resolveRosterCountBets.ts) :
    il remplit donc "moins de N" (ex. "8 joueurs ne jouent aucune minute")."""
    result = compute_proba(
        client, player_id, stat, threshold, opponent_id=opponent_id, is_home=is_home, as_of_date=as_of_date, comparison=comparison or "OVER",
    )
    zero = comparison == "UNDER" and threshold is not None and threshold > 0 and stat in REGRESSION_STATS
    return float(p_joue * result["proba"] + (1 - p_joue) * zero)


def _resolve_roster_count_pool(
    client, team_id: int, opponent_id: int, is_home: int, as_of_date, pool: str,
) -> list[tuple[int, int, int, float]]:
    """Bassin de joueurs (player_id, opponent_id, is_home, chance de jouer) pour UNE equipe --
    pool="STARTERS" reutilise _team_starters() (chantier 5 majeur/banc),
    pool="ALL" reutilise _team_rotation() (bassin elargi, ci-dessus)."""
    player_ids = _team_starters(client, team_id, as_of_date) if pool == "STARTERS" else _team_rotation(client, team_id, as_of_date)
    games, minutes = _team_presence(client, team_id, as_of_date)
    return [(pid, opponent_id, is_home, _presence_to_probability(games, minutes.get(pid, {}))) for pid in player_ids]


def _compute_roster_count_proba_once(
    client, scope: str, pool: str, stat: str, stat_threshold, stat_comparison,
    min_players: int, count_relation: str, home_team_id: int, away_team_id: int,
    as_of_date, season: str | None = None,
) -> dict:
    """Pari "au moins N joueurs remplissent une condition" (etape 3 du plan
    de reprise post-audit, 25/08/2026, GAPS_OUVERTS.md) -- 2 etapes :
    (1) resoudre le BASSIN de joueurs consideres (scope="match" = les 2
    equipes combinees, "domicile"/"exterieur" = une seule ; pool="ALL" =
    bassin elargi via _team_rotation(), "STARTERS" = 5 titulaires via
    _team_starters()) ; (2) pour CHAQUE joueur du bassin, calculer sa proba
    individuelle de remplir stat/stat_threshold/stat_comparison
    (_player_condition_proba(), AUCUNE restriction de stat -- toute
    STAT_CODES valide, y compris dd/td/ft/fg/fg3) ; (3) combiner en
    Poisson-binomiale (poisson_binomial_pmf()) et sommer la queue voulue.

    count_relation a 3 valeurs (AT_LEAST/MORE_THAN/FEWER_THAN) plutot que le
    OVER/UNDER habituel du reste du projet : partout ailleurs OVER/UNDER
    s'appliquent a une approximation NORMALE (continue) d'une quantite
    discrete, ou "au moins N" vs "plus de N" ne change quasi rien (mesure
    nulle). Ici la distribution est EXACTE et discrete (Poisson-binomiale,
    aucune approximation) -- l'ambiguite inclusif/exclusif compte reellement
    pour un petit N (ex. "au moins 8 joueurs" != "plus de 8 joueurs"), d'ou
    un enum explicite plutot que de deviner un seuil -1/+1 cote IA."""
    if stat not in REGRESSION_STATS and stat not in CLASSIFIER_STATS and stat not in PCT_STATS:
        raise ValueError(f"stat inconnue pour un comptage roster-wide : {stat}")
    if stat not in CLASSIFIER_STATS and (stat_threshold is None or stat_comparison is None):
        raise ValueError("stat_threshold/stat_comparison obligatoires sauf pour dd/td.")
    if pool not in ("ALL", "STARTERS"):
        raise ValueError(f"pool inconnu : {pool}")
    if scope not in ("match", "domicile", "exterieur"):
        raise ValueError(f"scope inconnu : {scope}")
    if count_relation not in ("AT_LEAST", "MORE_THAN", "FEWER_THAN"):
        raise ValueError(f"count_relation inconnue : {count_relation}")

    entries: list[tuple[int, int, int, float]] = []
    if scope in ("match", "domicile"):
        entries += _resolve_roster_count_pool(client, home_team_id, away_team_id, 1, as_of_date, pool)
    if scope in ("match", "exterieur"):
        entries += _resolve_roster_count_pool(client, away_team_id, home_team_id, 0, as_of_date, pool)

    probs = [
        _player_condition_proba(client, pid, stat, stat_threshold, stat_comparison, opp_id, is_home, as_of_date, p_joue)
        for pid, opp_id, is_home, p_joue in entries
    ]
    pmf = poisson_binomial_pmf(probs)

    if count_relation == "AT_LEAST":
        proba = sum(pmf[min_players:])
    elif count_relation == "MORE_THAN":
        proba = sum(pmf[min_players + 1:])
    else:
        proba = sum(pmf[:min_players])

    return {
        "label": "Nombre de joueurs remplissant la condition",
        "proba": float(proba),
        "detail": (
            f"{len(entries)} joueurs consideres ({pool}, scope={scope}), proba individuelle moyenne "
            f"{(sum(probs) / len(probs)) if probs else 0.0:.1%}, absences comprises, distribution de Poisson-binomiale exacte"
        ),
        "player_ids": [pid for pid, _, _, _ in entries],
    }


def compute_roster_count_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_roster_count_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE. proba_key par defaut ("proba")
    convient tel quel."""
    return _compute_with_consistency_check(lambda: _compute_roster_count_proba_once(*args, **kwargs))


# ============================================================================
# Chantier "meilleur marqueur" / superlatif implicite (etape 4 du plan de
# reprise post-audit, 25/08/2026, GAPS_OUVERTS.md) -- "X marque plus de
# {stat} que TOUT AUTRE joueur du match" : ensemble de comparaison NON BORNE
# (tous les autres joueurs du match), distinct de COMPARISON (toujours
# contre 1 entite nommee ou une somme de N joueurs nommes) et de
# ROSTER_COUNT (compte contre un SEUIL FIXE partage par tous).
# ============================================================================

def _resolve_superlative_other_players(
    client, stat: str, excluded_player_id: int, home_team_id: int, away_team_id: int, as_of_date,
) -> list[tuple[float, float, float]]:
    """(mean, scale, chance de jouer) de TOUS les autres joueurs du match -- bassin ELARGI
    des 2 equipes via _team_rotation() (meme bassin que le chantier
    comptage roster-wide, etape 3), le joueur vise exclu. _player_stat_mean_scale
    (chantier duel) fournit l'approximation normale par joueur."""
    others: list[tuple[float, float, float]] = []
    for team_id, opponent_id, is_home in ((home_team_id, away_team_id, 1), (away_team_id, home_team_id, 0)):
        games, minutes = _team_presence(client, team_id, as_of_date)
        for pid in _team_rotation(client, team_id, as_of_date):
            if pid == excluded_player_id:
                continue
            mean, scale = _player_stat_mean_scale(client, pid, stat, opponent_id=opponent_id, is_home=is_home, as_of_date=as_of_date)
            others.append((mean, scale, _presence_to_probability(games, minutes.get(pid, {}))))
    return others


def _compute_superlative_proba_once(
    client, player_id: int, stat: str, home_team_id: int, away_team_id: int, as_of_date, season: str | None = None,
) -> dict:
    """"X marque plus de {stat} que TOUT AUTRE joueur du match" (etape 4 du
    plan de reprise post-audit, GAPS_OUVERTS.md -- cause racine "superlatif
    implicite" de l'audit). Reutilise _player_stat_mean_scale() (chantier
    duel, approximation normale par joueur) et le bassin _team_rotation()
    des 2 equipes (chantier comptage roster-wide, etape 3) pour definir
    "tout autre joueur".

    Calcul EXACT sous l'hypothese d'INDEPENDANCE mutuelle entre TOUS les
    joueurs (meme simplification deja acceptee partout ailleurs -- duel/
    combo/roster-count) via integration numerique :
        P(X > max(Y_1..Y_n)) = integrale( f_X(x) * produit_i F_{Y_i}(x) dx )
    PAS une approximation supplementaire (ex. produit naif des P(X>Y_i)
    pris independamment les unes des autres, qui ignore que TOUTES les
    comparaisons partagent la MEME valeur realisee de X) -- cette formule
    est la vraie probabilite jointe sous l'hypothese d'independance
    ci-dessus, integree numeriquement (scipy.integrate.quad) plutot
    qu'approximee davantage. Restreint a REGRESSION_STATS (meme limite que
    le chantier duel -- _player_stat_mean_scale n'existe pas pour
    dd/td/ft/fg/fg3)."""
    if stat not in REGRESSION_STATS:
        raise ValueError(
            f"stat non supportee pour un superlatif : {stat} (seules les stats comptees le sont : "
            f"{sorted(REGRESSION_STATS)})"
        )
    player_team_id = _player_current_team_id(client, player_id, as_of_date)
    if player_team_id not in (home_team_id, away_team_id):
        raise ValueError(f"le joueur (player_id={player_id}) ne joue pour aucune des 2 equipes de ce match.")
    is_home = 1 if player_team_id == home_team_id else 0
    opponent_id = away_team_id if is_home else home_team_id
    mean_x, scale_x = _player_stat_mean_scale(client, player_id, stat, opponent_id=opponent_id, is_home=is_home, as_of_date=as_of_date)

    others = _resolve_superlative_other_players(client, stat, player_id, home_team_id, away_team_id, as_of_date)
    if not others:
        raise ValueError("Aucun autre joueur trouve pour ce match -- impossible de calculer un superlatif.")

    half = 0.5 if _is_whole_stat(stat) else 0.0
    p_joue = _play_probability(client, player_id, player_team_id, as_of_date)

    def integrand(x: float) -> float:
        density = norm.pdf(x, loc=mean_x, scale=scale_x)
        if density <= 0.0:
            return 0.0
        prod = 1.0
        for mean_y, scale_y, p_joue_y in others:
            # Un rival absent est battu d'office ; a egalite entiere, le pari est perdu (demi-point).
            prod *= 1 - p_joue_y * norm.sf(x - half, loc=mean_y, scale=scale_y)
            if prod == 0.0:
                return 0.0
        return density * prod

    proba, _ = quad(integrand, -np.inf, np.inf, limit=200)
    proba = float(min(max(proba, 0.0), 1.0)) * p_joue

    _, _, label = REGRESSION_STATS[stat]
    return {
        "label": label,
        "proba": proba,
        "detail": (
            f"moyenne {mean_x:.1f} (+/-{scale_x:.1f}) vs {len(others)} autres joueurs du match -- integrale "
            "numerique exacte sous hypothese d'independance"
        ),
    }


def compute_superlative_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_superlative_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE (les appels a
    _player_stat_mean_scale passent par des modeles .joblib, meme
    instabilite deja documentee)."""
    return _compute_with_consistency_check(lambda: _compute_superlative_proba_once(*args, **kwargs))


# ============================================================================
# Chantier "evenements granulaires" (etape 6 du plan de reprise post-audit,
# 25/08/2026, GAPS_OUVERTS.md) -- "dernier panier du match" (LAST_BASKET) et
# "contre SUR un joueur precis" (BLOCK_ON_PLAYER). Contrairement a l'etape 5,
# AUCUN nouveau modele entraine pour ces 2 mecanismes -- reutilisent
# TELS QUELS les modeles deja en place (blk/fga -- REGRESSION_STATS, fg --
# PCT_STATS) via des combinaisons nouvelles (part attendue de paniers /
# amincissement de Poisson), meme esprit que SUPERLATIVE/ROSTER_COUNT
# (aucun nouveau .joblib, juste une nouvelle facon de combiner l'existant).
# ============================================================================

def _player_expected_fgm(client, player_id: int, opponent_id: int, is_home: int, rest_days: int = 2, as_of_date=None) -> float:
    """Nombre de paniers (tirs au panier reussis, 2 ou 3 points -- PAS les
    lancers francs) ATTENDU pour CE joueur sur CE match -- n_hat (tentatives
    attendues) * p_hat (taux estime), MEME formule EXACTE que run_pct()
    (tester_modele.py, cote joueur) mais sans l'etape finale de comparaison
    a un seuil : le chantier "dernier panier du match" a besoin de la VALEUR
    attendue de fgm, pas d'une proba contre un seuil fixe -- meme raison que
    _player_stat_mean_scale() (chantier duel) extrait compute_proba() pour
    les stats comptees. Duplique plutot que reutilise run_pct() (contexte
    joueur = un seul dict plat, differe du contexte equipe combine own_/opp_
    de _compute_team_pct_proba_once() -- meme situation deja documentee
    la-bas)."""
    bundle = load_model(MODELS_DIR / "fg_pct.joblib")
    context, _, _ = build_context(client, player_id, opponent_id, is_home=is_home, rest_days=rest_days, as_of_date=as_of_date)
    X = pd.DataFrame([context])[bundle["attempts_feature_cols"]]
    n_hat = max(round(float(bundle["attempts_model"].predict(X)[0])), 1)
    k = bundle["shrinkage_k"]
    league_avg = bundle["league_avg"]
    makes_sum, attempts_sum = context["fgm_sum10"], context["fga_sum10"]
    if bundle.get("distribution") == "beta_binomial":
        alpha_post = k * league_avg + makes_sum
        beta_post = k * (1 - league_avg) + (attempts_sum - makes_sum)
        p_hat = alpha_post / (alpha_post + beta_post)
    else:
        p_hat = (makes_sum + k * league_avg) / (attempts_sum + k)
    return n_hat * p_hat


def _compute_last_basket_proba_once(
    client, player_id: int, home_team_id: int, away_team_id: int, as_of_date, season: str | None = None,
) -> dict:
    """"X inscrit le dernier panier du match" (etape 6, GAPS_OUVERTS.md,
    "buzzer beater"). Approximation par PART attendue de paniers (fgm) parmi
    TOUS les joueurs du match, sous hypothese d'echangeabilite (le dernier
    panier est un tirage parmi tous les paniers du match, la part de chaque
    joueur reflete sa part ATTENDUE de fgm) -- le mecanisme le plus faible de
    cette etape, choisi avec l'utilisateur (25/08/2026) dans le meme esprit
    que plus_minus/total_timeouts deja acceptes : proba honnetement faible
    plutot que non calculable, ne capture PAS la vraie dynamique du
    money-time (qui prend les derniers tirs, pas juste "qui tire le plus en
    moyenne"). Bassin ELARGI des 2 equipes via _team_rotation() -- meme
    bassin que ROSTER_COUNT/SUPERLATIVE."""
    player_team_id = _player_current_team_id(client, player_id, as_of_date)
    if player_team_id not in (home_team_id, away_team_id):
        raise ValueError(f"le joueur (player_id={player_id}) ne joue pour aucune des 2 equipes de ce match.")

    expected_fgm: dict[int, float] = {}
    for team_id, opponent_id, is_home in ((home_team_id, away_team_id, 1), (away_team_id, home_team_id, 0)):
        games, minutes = _team_presence(client, team_id, as_of_date)
        for pid in _team_rotation(client, team_id, as_of_date):
            # Paniers attendus absences comprises ; le joueur vise est suppose jouer ici.
            p_joue = 1.0 if pid == player_id else _presence_to_probability(games, minutes.get(pid, {}))
            expected_fgm[pid] = p_joue * _player_expected_fgm(client, pid, opponent_id, is_home, as_of_date=as_of_date)

    # Le joueur vise peut etre absent du bassin ELARGI (top 15 par equipe,
    # _team_rotation) sans etre absent du match -- calcule sa part a part
    # dans ce cas plutot que de le rejeter (meme geste que
    # _resolve_superlative_other_players, qui exclut seulement le joueur
    # vise du bassin des AUTRES, jamais lui-meme).
    if player_id not in expected_fgm:
        is_home = 1 if player_team_id == home_team_id else 0
        opponent_id = away_team_id if is_home else home_team_id
        expected_fgm[player_id] = _player_expected_fgm(client, player_id, opponent_id, is_home, as_of_date=as_of_date)

    total = sum(expected_fgm.values())
    if total <= 0:
        raise ValueError("Impossible d'estimer un total de paniers attendu pour ce match.")
    proba = float(min(max(expected_fgm[player_id] / total, 0.0), 1.0)) * _play_probability(client, player_id, player_team_id, as_of_date)

    return {
        "label": "Dernier panier du match",
        "proba": proba,
        "detail": (
            f"paniers attendus = {expected_fgm[player_id]:.1f} sur un total match estime a {total:.1f} "
            f"({len(expected_fgm)} joueurs du bassin) -- approximation par part attendue, pas le vrai money-time"
        ),
    }


def compute_last_basket_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_last_basket_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE."""
    return _compute_with_consistency_check(lambda: _compute_last_basket_proba_once(*args, **kwargs))


def _compute_block_on_player_proba_once(
    client, blocker_id: int, victim_id: int, home_team_id: int, away_team_id: int, as_of_date, season: str | None = None,
) -> dict:
    """"X realise au moins 1 contre SUR Y" (etape 6, GAPS_OUVERTS.md) --
    amincissement de Poisson (thinning) : lambda_bloqueur (moyenne de
    contres deja modelisee, _player_stat_mean_scale, distribution Poisson)
    * part attendue des tirs de l'equipe adverse pris par le joueur vise
    (fga du joueur / fga attendu de SON equipe, team_fga.joblib deja
    entraine -- chantier "petits gains groupes", 24/08/2026) -- un contre ne
    peut se produire QUE sur un tir de l'equipe adverse, jamais un
    coequipier, d'ou la garde explicite ci-dessous."""
    blocker_team_id = _player_current_team_id(client, blocker_id, as_of_date)
    victim_team_id = _player_current_team_id(client, victim_id, as_of_date)
    if blocker_team_id not in (home_team_id, away_team_id) or victim_team_id not in (home_team_id, away_team_id):
        raise ValueError("le bloqueur et/ou le joueur vise ne jouent pour aucune des 2 equipes de ce match.")
    if blocker_team_id == victim_team_id:
        raise ValueError("le bloqueur et le joueur vise jouent dans la MEME equipe -- un contre ne peut viser qu'un adversaire.")

    blocker_is_home = 1 if blocker_team_id == home_team_id else 0
    blocker_opponent_id = away_team_id if blocker_is_home else home_team_id
    lambda_blocker, _ = _player_stat_mean_scale(client, blocker_id, "blk", opponent_id=blocker_opponent_id, is_home=blocker_is_home, as_of_date=as_of_date)

    victim_is_home = 1 if victim_team_id == home_team_id else 0
    victim_opponent_id = away_team_id if victim_is_home else home_team_id
    victim_fga, _ = _player_stat_mean_scale(client, victim_id, "fga", opponent_id=victim_opponent_id, is_home=victim_is_home, as_of_date=as_of_date)
    team_fga, _ = _team_stat_mean_scale(client, "fga", victim_team_id, victim_opponent_id, victim_is_home, as_of_date, season=season)
    if team_fga <= 0:
        raise ValueError("Impossible d'estimer le volume de tirs de l'equipe visee.")
    share = min(max(victim_fga / team_fga, 0.0), 1.0)

    proba = float(1 - math.exp(-lambda_blocker * share))
    proba *= _play_probability(client, blocker_id, blocker_team_id, as_of_date)
    proba *= _play_probability(client, victim_id, victim_team_id, as_of_date)
    return {
        "label": "Contre sur un joueur précis",
        "proba": proba,
        "detail": (
            f"contres attendus (bloqueur) = {lambda_blocker:.2f} | part des tirs de l'equipe adverse prise par le "
            f"joueur vise = {share:.1%} ({victim_fga:.1f}/{team_fga:.1f} tirs) -- amincissement de Poisson"
        ),
    }


def compute_block_on_player_proba(*args, **kwargs) -> dict:
    """Enveloppe _compute_block_on_player_proba_once() d'une verification de
    coherence -- voir CONSISTENCY_CHECK_NOTE."""
    return _compute_with_consistency_check(lambda: _compute_block_on_player_proba_once(*args, **kwargs))
