"""Lectures paginees stables et bornees a la date du match (28/12/2026).

Defaut d'origine : sans .order(), PostgreSQL peut servir chaque page dans un
ordre different. Les pages se recouvrent : des matchs comptes double, d'autres
absents, donc une proba differente a chaque appel."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

pytest.importorskip("scipy")
pytest.importorskip("sklearn")

import supabase_context as sc  # noqa: E402

DATE = "2026-12-25"


class _UnstableQuery:
    """Sans ordre TOTAL, chaque requete voit les lignes dans un ordre different."""

    def __init__(self, client, rows):
        self.client, self.rows, self.orders, self.bounds, self.window, self.cap = client, rows, [], [], None, None

    def select(self, *a, **k): return self
    def eq(self, col, v): self.rows = [r for r in self.rows if r[col] == v]; return self
    def in_(self, col, vs): self.rows = [r for r in self.rows if r[col] in vs]; return self
    def neq(self, col, v): self.rows = [r for r in self.rows if r[col] != v]; return self
    def filter(self, *a, **k): return self
    def limit(self, n): self.cap = n; return self
    def range(self, a, b): self.window = (a, b); return self

    def lt(self, col, v):
        self.bounds.append((col, v))
        self.rows = [r for r in self.rows if r[col] < v]
        return self

    def order(self, col, desc=False):
        self.orders.append((col, desc))
        return self

    def execute(self):
        self.client.queries.append(self)
        shift = (self.client.calls * 337) % max(len(self.rows), 1)
        self.client.calls += 1
        rows = self.rows[shift:] + self.rows[:shift]
        for col, desc in reversed(self.orders):
            rows = sorted(rows, key=lambda r: r[col], reverse=desc)
        if self.window:
            rows = rows[self.window[0]: self.window[1] + 1]
        if self.cap:
            rows = rows[: self.cap]
        return type("R", (), {"data": rows})()


class _Client:
    def __init__(self, rows): self.rows, self.calls, self.queries = rows, 0, []
    def table(self, name): return _UnstableQuery(self, list(self.rows))


def _rows(n_games=130, per_team=10):
    rows = []
    for g in range(n_games):
        for team, opp in ((1, 2), (2, 1)):
            for p in range(per_team):
                row = {c: (g * 7 + p * 3 + team) % 11 for c in (*sc.TEAM_COUNTING_STATS, "pf", "tov", "technical_fouls")}
                row.update(
                    game_id=f"00226{g:05d}", player_id=team * 100 + p, team_id=team, opponent_team_id=opp,
                    game_date=f"2026-{8 + g // 28:02d}-{1 + g % 28:02d}", season="2026-27", minutes="24:00", position="",
                    off_rating=110.0 + g % 5, def_rating=109.0, net_rating=1.0, pace=99.0, plus_minus=0, ts_pct=0.5,
                    usg_pct=0.2, games_played_season_avant=g,
                )
                rows.append(row)
    return rows


def test_pages_qui_se_recouvrent_meme_contexte_que_la_verite(monkeypatch):
    rows = _rows()
    assert len([r for r in rows if r["team_id"] == 1]) > sc.PAGE_SIZE
    unstable = sc.build_team_context(_Client(rows), 1, 2, DATE)
    monkeypatch.setattr(sc, "PAGE_SIZE", 10**6)  # une seule page : aucun recouvrement possible
    truth = sc.build_team_context(_Client(rows), 1, 2, DATE)
    assert unstable == pytest.approx(truth, nan_ok=True)


def test_doublon_persistant_refuse():
    client = _Client([{"game_id": "a", "player_id": 1}] * 2)
    with pytest.raises(ValueError, match="double"):
        sc.fetch_all_rows(lambda a, b: client.table("x").select("*").range(a, b), key=("game_id", "player_id"))
    assert client.calls == 2  # relu une fois avant de refuser


def test_aucune_lecture_au_dela_de_la_date_du_match():
    rows = _rows()
    future = [{**r, "game_id": r["game_id"].replace("00226", "00227"), "game_date": DATE, "pts": 90} for r in rows[:40]]
    for call in (
        lambda c: sc.build_team_context(c, 1, 2, DATE),
        lambda c: sc.build_context(c, 101, 2, is_home=1, rest_days=2, as_of_date=DATE)[0],
        lambda c: sc._player_current_team_id(c, 101, DATE),
        lambda c: sc._team_rotation(c, 1, DATE),
    ):
        avec, sans = _Client(rows + future), _Client(rows)
        a, b = call(avec), call(sans)
        assert a == (pytest.approx(b, nan_ok=True) if isinstance(b, dict) else b)
        assert all(("game_date", DATE) in q.bounds for q in avec.queries)


def test_joueur_par_identifiant_sans_recherche():
    client = _Client([])
    assert sc.find_player(client, "id:2544")[0] == 2544
    assert client.calls == 0
