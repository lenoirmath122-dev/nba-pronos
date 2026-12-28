"""Lot 3 des probas : demi-point, "moins de N", dispersion, chance de jouer."""
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
pytest.importorskip("scipy")
pytest.importorskip("sklearn")

import supabase_context as sc  # noqa: E402
from lois_stats import borne, chance_de_jouer, ecart_type, proba_comptage, proba_normale  # noqa: E402

HOME, AWAY = 1, 2


# --- demi-point -------------------------------------------------------------
def test_borne_d_un_seuil_entier_ou_demi():
    assert borne(24, "OVER") == 24.5
    assert borne(24, "UNDER") == 23.5
    assert borne(24.5, "OVER") == borne(24.5, "UNDER") == 24.5
    assert borne(-3, "OVER") == -2.5
    assert borne(24, "OVER", entier=False) == 24


@pytest.mark.parametrize("proba", [
    lambda s, c: proba_normale(s, 22.3, 7.1, c),
    lambda s, c: proba_comptage(s, 2.4, c, phi=0.1),
    lambda s, c: proba_comptage(s, 2.4, c),
])
def test_moins_de_n_n_est_pas_le_complement_de_plus_de_n(proba):
    exactement = proba(2.5, "OVER") - proba(3.5, "OVER")
    assert exactement > 0
    assert proba(3, "OVER") + proba(3, "UNDER") == pytest.approx(1 - exactement)
    assert proba(3, "OVER") + proba(4, "UNDER") == pytest.approx(1)


def test_comptage_zero():
    assert proba_comptage(0, 0.5, "UNDER") == 0  # "moins de 0" : impossible
    assert proba_comptage(1, 0.5, "UNDER") == pytest.approx(math.exp(-0.5))


def test_dispersion_grandit_avec_la_moyenne_et_resiste_a_dix_matchs_calmes():
    assert ecart_type("pts", 25, 2.0, 5.0, 6.0, 0.5) > ecart_type("pts", 10, 2.0, 5.0, 6.0, 0.5) > 5
    assert ecart_type("pts", 20, None, None, 6.0, 0.5) == ecart_type("pts", 20, None, 6.0, 6.0, 0.5)


# --- chance de jouer --------------------------------------------------------
def test_titulaire_present_partout():
    assert chance_de_jouer([True] * 15, 34) > 0.9


def test_chance_de_jouer_baisse_avec_la_serie_d_absences():
    probas = [chance_de_jouer([True] * (15 - n) + [False] * n, 32) for n in (0, 1, 3, 8)]
    assert probas == sorted(probas, reverse=True)
    assert probas[0] > 0.9 and probas[-1] < 0.3


def test_recrue_non_penalisee_avant_son_arrivee():
    assert chance_de_jouer([False] * 11 + [True] * 4, 30) == pytest.approx(chance_de_jouer([True] * 4, 30))


def test_joueur_nomme_jamais_sous_le_plancher(monkeypatch):
    monkeypatch.setattr(sc, "_team_presence", lambda *a: (list("abcdefghijklmno"), {7: {"a": 30.0}}))
    assert sc._play_probability(None, 7, HOME, "2026-12-04") == sc.PLANCHER_JOUEUR_NOMME


def test_presence_lue_match_par_match_dans_la_saison():
    rows = [
        {"game_id": "g3", "game_date": "2026-12-03", "season": "2026-27", "player_id": 7, "minutes": "30:00"},
        {"game_id": "g3", "game_date": "2026-12-03", "season": "2026-27", "player_id": 8, "minutes": "20:00"},
        {"game_id": "g2", "game_date": "2026-12-01", "season": "2026-27", "player_id": 8, "minutes": "24:00"},
        {"game_id": "g0", "game_date": "2026-04-10", "season": "2025-26", "player_id": 7, "minutes": "33:00"},
    ]

    class _Q:
        def __getattr__(self, name):
            return lambda *a, **k: self

        def execute(self):
            return type("R", (), {"data": rows})

    games, minutes = sc._team_presence(type("C", (), {"table": lambda self, n: _Q()})(), HOME, "2026-12-04")
    assert games == ["g2", "g3"]
    assert minutes == {7: {"g3": 30.0}, 8: {"g3": 20.0, "g2": 24.0}}


# --- absent = perdu ---------------------------------------------------------
@pytest.fixture
def joueurs(monkeypatch):
    teams = {"A": (1, HOME), "B": (2, AWAY), "Hors": (3, 99)}
    p_play = {1: 0.8, 2: 0.5, 3: 0.9}
    monkeypatch.setattr(sc, "find_player", lambda c, name: (teams[name][0], name))
    monkeypatch.setattr(sc, "_player_current_team_id", lambda c, pid, d=None: {v[0]: v[1] for v in teams.values()}[pid])
    monkeypatch.setattr(sc, "_play_probability", lambda c, pid, tid, d: p_play[pid])
    monkeypatch.setattr(sc, "compute_proba", lambda *a, **k: {"proba": 0.6, "label": "x", "detail": "d"})
    monkeypatch.setattr(sc, "_player_stat_mean_scale", lambda *a, **k: (20.0, 5.0))
    monkeypatch.setattr(sc, "_player_sum_variance", lambda c, pid, stats, scales, d: sum(x * x for x in scales))


def _cond(player, stat="pts", comparison="OVER", seuil=20):
    return {"kind": "PLAYER", "joueurs": [player], "stats": [stat], "seuil": seuil, "comparison": comparison, "equipe": None}


def _combo(conditions):
    return sc._compute_combo_proba_once(None, conditions, HOME, AWAY, "2026-12-04")["proba"]


@pytest.mark.parametrize("comparison", ["OVER", "UNDER"])
def test_pari_simple_multiplie_par_la_chance_de_jouer(joueurs, comparison):
    r = sc.compute_match_proba(None, 1, "pts", 20, HOME, AWAY, as_of_date="2026-12-04", comparison=comparison)
    assert r["proba"] == pytest.approx(0.8 * 0.6)


def test_adversaire_et_lieu_deduits_du_match(joueurs, monkeypatch):
    vus = []
    monkeypatch.setattr(sc, "compute_proba", lambda *a, **k: vus.append((k["opponent_id"], k["is_home"])) or {"proba": 0.6, "detail": ""})
    for pid in (1, 2, 3):
        sc.compute_match_proba(None, pid, "pts", 20, HOME, AWAY)
    assert vus == [(AWAY, 1), (HOME, 0), (None, 1)]


def test_combo_ne_compte_l_absence_qu_une_fois_par_joueur(joueurs):
    assert _combo([[_cond("A")], [_cond("A", "reb")]]) == pytest.approx(0.8 * 0.6 * 0.6)
    assert _combo([[_cond("A")], [_cond("B")]]) == pytest.approx(0.8 * 0.5 * 0.6 * 0.6)


def test_combo_ou_entre_deux_joueurs(joueurs):
    # Perdu seulement si chacun est absent ou rate : 1 - (1 - 0,8x0,6)(1 - 0,5x0,6)
    assert _combo([[_cond("A"), _cond("B")]]) == pytest.approx(1 - (1 - 0.48) * (1 - 0.30))


@pytest.mark.parametrize("comparison", ["OVER", "UNDER"])
def test_combo_joueur_hors_match_perdu_dans_les_deux_sens(joueurs, comparison):
    assert _combo([[_cond("Hors", comparison=comparison)]]) == 0


def _duel(left, right, relation="GT", threshold=None, multiplier=1):
    side = lambda p, stat="pts": {"kind": "PLAYER", "joueurs": [p], "stat": stat}  # noqa: E731
    return sc._compute_comparison_proba_once(
        None, side(*left), side(*right), relation, multiplier, threshold, HOME, AWAY, "2026-12-04")["proba"]


def test_duel_les_deux_joueurs_doivent_jouer_et_l_egalite_perd(joueurs):
    assert _duel(("A",), ("B",)) == pytest.approx(0.4 * sc.norm.sf(0.5, scale=math.sqrt(50)))


def test_duel_ou_meme_joueur_une_seule_absence(joueurs):
    p = sc.norm.sf(20.5, 20, 5)
    assert _duel(("A", "pts"), ("A", "reb"), "OR", 20) == pytest.approx(0.8 * (2 * p - p * p))
    assert _duel(("A",), ("B",), "OR", 20) == pytest.approx(0.8 * p + 0.5 * p - 0.4 * p * p)


def test_comptage_absent_vaut_zero(joueurs):
    f = lambda comparison, seuil: sc._player_condition_proba(None, 1, "pts", seuil, comparison, AWAY, 1, p_joue=0.7)  # noqa: E731
    assert f("OVER", 10) == pytest.approx(0.42)
    assert f("UNDER", 10) == pytest.approx(0.42 + 0.3)


def test_victoire_inchangee_par_le_demi_point():
    assert sc._margin_bound(0, True) == sc._margin_bound(0, False) == 0
    assert sc._margin_bound(5, True) == 5.5 and sc._margin_bound(5, False) == 4.5
    assert sc._margin_bound(0.5, True) == 0.5


def test_ecart_type_equipe_par_modele_et_par_periode():
    from lois_stats import ecart_type_equipe

    assert ecart_type_equipe("team_pts", 9.86) == 11.49
    # Les points d'une mi-temps varient plus que ceux d'un quart ; ecarts cumules : Q2 = H1, Q4 = H2.
    assert ecart_type_equipe("period_total_points", 9.78, "H1") > ecart_type_equipe("period_total_points", 9.78, "Q1")
    assert ecart_type_equipe("period_margin", 7.97, "Q4") == ecart_type_equipe("period_margin", 7.97, "H2")
    assert ecart_type_equipe("modele_inconnu", 7.0) == 7.0  # repli : valeur du modele
