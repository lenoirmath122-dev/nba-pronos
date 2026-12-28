"""Lot 4 (28/12/2026) : stats d'equipe composees, points par periode, devant a chaque
quart-temps, banc contre banc."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

pytest.importorskip("scipy")
pytest.importorskip("sklearn")

import lois_stats as lois  # noqa: E402
import supabase_context as sc  # noqa: E402

BOX = {"ftm": 180, "fta": 230, "fgm": 420, "fga": 890, "fg3m": 130, "fg3a": 360}


class FixedModel:
    def __init__(self, value):
        self.value = value

    def predict(self, X):
        return [self.value(X) if callable(self.value) else self.value]


@pytest.fixture
def equipe(monkeypatch):
    """Contextes et modeles factices : 114 points, 13 a 3 points, 23 LF tentes, 36 tirs a 3, 89 tirs."""
    ctx = {c: 1.0 for c in sc._team_stat_base_cols("pts") + sc._team_stat_base_cols("fg3m")}
    ctx.update({f"{s}_pour_sum10": v for s, v in BOX.items()})
    ctx.update({f"{s}_pour_moy{n}": BOX[s] / 10 for s in BOX for n in (5, 10)})
    values = {"team_pts": 114.0, "team_fg3m": 13.0, "team_ft_pct": 23.0, "team_fg3_pct": 36.0, "team_fg_pct": 89.0}
    share = lambda X: 0.5 if X["period_H1"].iloc[0] else 0.25  # noqa: E731

    def bundle(path):
        name = Path(path).stem
        if name == "period_point_share":
            return {"model": FixedModel(share), "feature_cols": ["period_H1"], "resid_std": 0.03}
        if name == "period_signed_margin":
            return {"model": FixedModel(lambda X: 5.0), "feature_cols": ["period_Q1"], "resid_std": 10}
        return {
            "model": FixedModel(values.get(name, 0)), "attempts_model": FixedModel(values.get(name, 0)),
            "attempts_feature_cols": ["own_is_home"], "resid_std": 1.0, "shrinkage_k": 5, "league_avg": 0.78,
        }

    monkeypatch.setattr(sc, "load_model", bundle)
    monkeypatch.setattr(sc, "build_team_context", lambda *a, **k: ctx)
    monkeypatch.setattr(sc, "_build_match_feature_row", lambda *a, **k: sc.pd.DataFrame([{"x": 1.0}]))


def _mean(stat):
    return sc._team_stat_mean_scale(None, stat, 1, 2, True, "2026-12-28")[0]


def _period(kind, seuil=None, comparison="OVER", period=None, team=1):
    return sc._compute_period_proba_once(None, kind, period, team, 3 - team, 1, 2, None, seuil, comparison, "2026-12-28")["proba"]


def test_composed_team_stats(equipe):
    assert _mean("fta") == 23.0
    assert _mean("fg3a") == 36.0
    assert _mean("ftm") == pytest.approx(23 * 0.78, abs=0.2)
    assert _mean("fgm") == pytest.approx((114 - 13 - _mean("ftm")) / 2)


@pytest.mark.parametrize("stat", ["fta", "ftm", "fg3a", "fgm"])
def test_composed_stats_have_a_measured_scale(equipe, stat):
    assert sc._team_stat_mean_scale(None, stat, 1, 2, True, None)[1] == lois.ECART_TYPE_EQUIPE[f"team_{stat}"]


def test_more_than_40_baskets(equipe):
    """« Les Lakers mettent plus de 40 paniers »."""
    p = sc._compute_team_stat_proba_once(None, "fgm", 1, 2, True, 40, "OVER", None)["proba"]
    assert 0.5 < p < 0.75


def test_two_point_percentage(equipe):
    p = sc._team_pct_params(None, "fg2", 1, 2, True, None)
    assert p["n_hat"] == 53
    assert p["alpha"] / (p["alpha"] + p["beta"]) == pytest.approx((545.3 + 290) / 1530)
    assert 0.2 < sc._compute_team_pct_proba_once(None, "fg2", 1, 2, True, 0.55, "OVER", None)["proba"] < 0.6


def test_team_points_in_period(equipe):
    """« SAS marque plus de 50 pts a la mi-temps », « plus de 30 pts dans le dernier quart »."""
    assert _period("TEAM_POINTS", 50, period="H1") == pytest.approx(lois.proba_normale(50, 57, 8.36))
    assert _period("TEAM_POINTS", 30, period="Q4") == pytest.approx(lois.proba_normale(30, 28.5, 6.37))


def test_team_points_in_each_quarter(equipe):
    """« Warriors marque minimum 27 pts par quart temps » : les quatre a la fois."""
    each = _period("TEAM_POINTS_EACH_QUARTER", 26)
    one = _period("TEAM_POINTS", 26, period="Q1")
    assert 0.05 < each < one
    under = _period("TEAM_POINTS_EACH_QUARTER", 27, "UNDER")
    assert each + under < 1


def test_leads_each_quarter(equipe):
    home, away = _period("LEADS_EACH_QUARTER"), _period("LEADS_EACH_QUARTER", team=2)
    assert home > 0.35 > away
    assert _period("LEADS_EACH_QUARTER") == home


def test_leads_each_quarter_even_teams():
    """Deux equipes egales : bien plus que 1/16 (ecarts lies), et moins qu'un quart de chance sur deux."""
    p = lois.proba_devant_a_chaque_quart([0, 0, 0, 0])
    assert 0.15 < p < 0.3


def test_leads_each_quarter_requires_team():
    with pytest.raises(ValueError):
        sc._compute_period_proba_once(None, "LEADS_EACH_QUARTER", None, None, None, 1, 2, None, None, None, None)


def _bench(monkeypatch, home, away):
    monkeypatch.setattr(sc, "_recent_split_totals", lambda c, stat, tid, d, bench: home if tid == 1 else away)


def _versus(kind, k, team=1, comparison="OVER"):
    return sc._compute_roster_split_proba_once(None, kind, "pts", team, 3 - team, 1, k, comparison, None)["proba"]


def test_bench_versus_bench(monkeypatch):
    """« Le banc des Suns marque plus que le banc du Jazz » : les deux sens + l'egalite = 1."""
    _bench(monkeypatch, [45.0] * 10, [30.0] * 10)
    p, q = _versus("BENCH_VS", 1), _versus("BENCH_VS", 1, team=2)
    assert p > 0.65 > q
    assert 0.95 < p + q < 1
    assert _versus("BENCH_VS", 1, comparison="UNDER") == pytest.approx(q)


def test_starters_twice_as_much(monkeypatch):
    """« Le 5 majeur des Knicks marque plus de 2 fois plus que celui des Pistons »."""
    _bench(monkeypatch, [80.0] * 10, [78.0] * 10)
    assert _versus("STARTERS_VS", 2) < 0.03 < _versus("STARTERS_VS", 1.5) < _versus("STARTERS_VS", 1)


def test_no_history_falls_back_to_league():
    assert lois.moyenne_banc_ou_cinq("pts", True, []) == lois.BANC_ET_CINQ["pts"][0]
    assert lois.moyenne_banc_ou_cinq("pts", True, [60.0]) < 45


def test_recent_split_totals_keeps_last_season(monkeypatch):
    rows = [
        {"game_id": "b", "game_date": "2026-11-02", "season": "2026-27", "player_id": 1, "position": "G", "pts": 20},
        {"game_id": "b", "game_date": "2026-11-02", "season": "2026-27", "player_id": 2, "position": "", "pts": 7},
        {"game_id": "b", "game_date": "2026-11-02", "season": "2026-27", "player_id": 3, "position": None, "pts": 4},
        {"game_id": "a", "game_date": "2026-04-02", "season": "2025-26", "player_id": 1, "position": "G", "pts": 99},
    ]

    class Query:
        def __getattr__(self, name):
            return lambda *a, **k: self

        data = rows

    monkeypatch.setattr(sc, "_nba_games_only", lambda q: q)
    assert sc._recent_split_totals(Query(), "pts", 1, "2026-12-28", True) == [11.0]
    assert sc._recent_split_totals(Query(), "pts", 1, "2026-12-28", False) == [20.0]
