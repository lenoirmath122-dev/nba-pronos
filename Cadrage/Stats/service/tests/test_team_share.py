"""Lot 2 (28/12/2026) : part des points d'une equipe, % d'equipe compares, noms ponctues."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

pytest.importorskip("scipy")
pytest.importorskip("sklearn")

import supabase_context as sc  # noqa: E402

PLAYER = {"kind": "PLAYER", "joueurs": ["X"], "stat": "pts"}
TEAM = {"kind": "TEAM", "equipe": "domicile", "stat": "pts"}


def _operands(monkeypatch, player_team=1):
    monkeypatch.setattr(sc, "_play_probability", lambda *a: 1.0)
    values = {
        "PLAYER": (25.0, 8.0, {"player_ids": [7], "player_team_ids": [player_team]}),
        "TEAM": (115.0, 12.0, {"team_id": 1}),
    }
    monkeypatch.setattr(sc, "_resolve_comparison_operand", lambda client, operand, *a: values[operand["kind"]])


def _share(q, left=PLAYER, right=TEAM):
    return sc._compute_comparison_proba_once(None, left, right, "GT", q, None, 1, 2, None)["proba"]


def test_player_is_part_of_his_team(monkeypatch):
    _operands(monkeypatch, player_team=1)
    own = _share(1 / 3)
    _operands(monkeypatch, player_team=2)
    assert own < _share(1 / 3)


def test_share_decreases_with_fraction(monkeypatch):
    _operands(monkeypatch)
    assert _share(0.2) > _share(0.25) > _share(1 / 3)


def test_different_stats_stay_independent(monkeypatch):
    _operands(monkeypatch)
    reb = {**PLAYER, "stat": "reb"}
    assert sc._player_team_correlation(reb, TEAM, {"player_team_ids": [1]}, {"team_id": 1}) == 0.0


def test_team_percentages_can_be_compared(monkeypatch):
    params = {"n_hat": 35, "beta_binomial": True, "league_avg": 0.36}
    taux = {1: {"alpha": 200.0, "beta": 300.0}, 2: {"alpha": 170.0, "beta": 330.0}}
    monkeypatch.setattr(sc, "_team_pct_params", lambda client, stat, team_id, *a, **k: {**params, **taux[team_id]})
    side = lambda equipe: {"kind": "TEAM", "equipe": equipe, "stat": "fg3"}  # noqa: E731
    p = sc._compute_comparison_proba_once(None, side("domicile"), side("exterieur"), "GT", 1, None, 1, 2, None)["proba"]
    q = sc._compute_comparison_proba_once(None, side("exterieur"), side("domicile"), "GT", 1, None, 1, 2, None)["proba"]
    assert 0.6 < p < 0.8
    assert p + q == pytest.approx(1)


@pytest.mark.parametrize("query", ["Shannon Jr.", "Shannon Jr", "terrence shannon junior", "Terrence Shannon Jr."])
def test_find_player_ignores_punctuation(monkeypatch, query):
    rows = [
        {"player_id": 1, "first_name": "Terrence", "family_name": "Shannon Jr"},
        {"player_id": 2, "first_name": "C.J.", "family_name": "McCollum"},
    ]
    monkeypatch.setattr(sc, "fetch_all_rows", lambda *a, **k: rows)
    assert sc.find_player(None, query)[0] == 1
    assert sc.find_player(None, "CJ McCollum")[0] == 2
