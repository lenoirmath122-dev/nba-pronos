"""Banc d'essai des nouveaux paris (lot 4, 28/12/2026) : chaque calcul du service, compose avec
des modeles DEJA entraines, compare a la frequence historique et a un modele neuf (Ridge).
Matchs jamais appris (20 % les plus recents) : 1re moitie pour les ecarts-types, 2de pour le Brier.

python backtest_lot4.py nba.db dossier_modeles [box_scores.pkl]
box_scores.pkl : export de stats_box_scores AVEC la colonne position (absente de nba.db)."""
import sqlite3
import sys

import joblib
import numpy as np
import pandas as pd
from scipy.stats import norm
from sklearn.impute import SimpleImputer
from sklearn.linear_model import RidgeCV
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

import lois_stats as L

Q = ["Q1", "Q2", "Q3", "Q4"]
P = Q + ["H1", "H2"]


def ligne(nom, y, p, base, neuf=None):
    y, p = np.asarray(y, float), np.asarray(p, float)
    b, c = ((p - y) ** 2).mean(), ((base - y) ** 2).mean()
    n = "-" if neuf is None else f"{((neuf - y) ** 2).mean():.4f}"
    print(f"| {nom} | {y.size} | {b:.4f} | {c:.4f} | {n} | {y.mean():.1%} | {p.mean():.1%} |")


def titre(t):
    print(f"\n### {t}\n\n| Cas | Essais | Brier | Brier frequence historique | Brier modele neuf | Reel | Predit |\n|---|---|---|---|---|---|---|")


def seuils(nom, mu, sd, y, a, neuf=None, entier=True, ns=None):
    """a : masque de la moitie de calage. Plusieurs seuils proches du niveau habituel."""
    mu, y = np.asarray(mu, float), np.asarray(y, float)
    ns = np.quantile(y, [.1, .25, .4, .5, .6, .75, .9]).round() if ns is None else np.array(ns)
    o = (y[~a, None] > ns).astype(float)
    f = lambda m, s: norm.sf((ns + .5 * entier - m[~a, None]) / s)  # noqa: E731
    ligne(nom, o, f(mu, sd), np.broadcast_to((y[a, None] > ns).mean(0), o.shape),
          None if neuf is None else f(neuf, (y - neuf)[a].std()))


def equipes(eq, m):
    pct = {s: m(f"team_{s}_pct") for s in ("ft", "fg", "fg3")}
    reg = {s: m(f"team_{s}") for s in ("pts", "fg3m")}
    besoin = {c for b in pct.values() for c in b["attempts_feature_cols"]} | {c for b in reg.values() for c in b["feature_cols"]}
    d = eq.dropna(subset=[c for c in besoin if c in eq] + ["fgm_reel", "fta_reel", "ftm_reel", "fg3a_reel"])
    cut = d.game_date.iloc[int(len(d) * .8)]
    tr, te = d[d.game_date < cut], d[d.game_date >= cut]
    a = (te.game_date < te.game_date.iloc[len(te) // 2]).values
    att = {s: b["attempts_model"].predict(te[b["attempts_feature_cols"]]) for s, b in pct.items()}
    pred = {s: b["model"].predict(te[b["feature_cols"]]) for s, b in reg.items()}
    s10 = lambda c: te[f"{c}_pour_sum10"].values  # noqa: E731
    k = 1000
    ftm = att["ft"] * (k * pct["ft"]["league_avg"] + s10("ftm")) / (k + s10("fta"))
    cols = [c for c in d if c.startswith(("own_", "opp_")) and d[c].dtype != object and not any(x in c for x in ("quarters", "half", "reel"))]
    cols += [c for c in d if c.endswith(("moy5", "moy10", "sum10")) and not c.startswith(("own_", "opp_"))]

    def neuf(cible):
        r = make_pipeline(SimpleImputer(), StandardScaler(), RidgeCV(np.logspace(1, 5, 9)))
        return r.fit(tr[cols], tr[cible]).predict(te[cols])

    titre("Stats d'equipe (point 13)")
    for nom, s, mu in (("lancers francs tentes", "fta", att["ft"]), ("lancers francs reussis", "ftm", ftm),
                       ("tirs a 3 points tentes", "fg3a", att["fg3"]), ("paniers reussis", "fgm", (pred["pts"] - pred["fg3m"] - ftm) / 2)):
        seuils(nom, mu, L.ECART_TYPE_EQUIPE[f"team_{s}"], te[f"{s}_reel"], a, neuf(f"{s}_reel"))
    y = ((te.fgm_reel - te.fg3m_reel) / (te.fga_reel - te.fg3a_reel)).values
    mu = (k * .5453 + s10("fgm") - s10("fg3m")) / (k + s10("fga") - s10("fg3a"))
    sd = np.sqrt(mu * (1 - mu) / (att["fg"] - att["fg3"])).mean()
    seuils("% a 2 points", mu, sd, y, a, entier=False, ns=[.45, .5, .55, .6])


def periodes(eq, pe, pm, m):
    part, pts, ecart = m("period_point_share"), m("team_pts"), m("period_signed_margin")
    d = pe.merge(eq[["game_id", "team_id", "game_date", "pts_reel"] + [c for c in pts["feature_cols"] if c not in pe]], on=["game_id", "team_id"])
    d = d[d.game_date >= eq.game_date.iloc[int(len(eq) * .8)]]
    d = d.dropna(subset=[c for c in d if "_saison" not in c or c in part["feature_cols"] + pts["feature_cols"]]).copy()
    pm = pm[pm.game_id.isin(d.game_id)].dropna(subset=[c for c in ecart["feature_cols"] if not c.startswith("period_")]).copy()
    for x in (d, pm):
        for p in P:
            x[f"period_{p}"] = (x.period == p).astype(int)
    vraie_part = next(c for c in d if "share" in c)
    d["y"] = (d[vraie_part] * d.pts_reel).round()
    d["mu"] = part["model"].predict(d[part["feature_cols"]]) * pts["model"].predict(d[pts["feature_cols"]])
    pm["mg"] = ecart["model"].predict(pm[ecart["feature_cols"]])
    d = d.merge(pm[["game_id", "period", "mg", "signed_margin"]], on=["game_id", "period"])
    signe = np.where(d.own_is_home == 1, 1, -1)
    d["mg"], d["ecart"] = d.mg * signe, d.signed_margin * signe
    milieu = np.sort(d.game_date)[len(d) // 2]
    titre("Points d'une equipe sur une periode (point 14)")
    for p in P:
        x = d[d.period == p]
        seuils(p, x.mu, L.ECART_TYPE_PERIODE["period_team_points"][p], x.y, (x.game_date < milieu).values)
    w = lambda c: d.pivot(index=["game_id", "team_id"], columns="period", values=c)[Q].dropna()  # noqa: E731
    y, mu = w("y").values, w("mu").values
    sd = np.array([L.ECART_TYPE_PERIODE["period_team_points"][q] for q in Q])
    for n in (22, 24, 26, 29):
        o = (y > n).all(1)
        ligne(f"plus de {n} dans CHAQUE quart", o, norm.sf((n + .5 - mu) / sd).prod(1), o.mean())
    e, mg = w("ecart").values, w("mg").values
    o = (e > 0).all(1)
    titre("Devant a la fin de chaque quart-temps (point 16)")
    ligne("loi jointe (service)", o, [L.proba_devant_a_chaque_quart(list(r)) for r in mg], o.mean())
    sd = np.array([L.ECART_TYPE_PERIODE["period_signed_margin"][q] for q in Q])
    ligne("quarts independants (rejete)", o, norm.sf((.5 - mg) / sd).prod(1), o.mean())


def bancs(b):
    b = b.assign(titulaire=b.position.fillna("").str.strip().ne(""))
    g = b.groupby(["game_id", "game_date", "season", "team_id", "opponent_team_id", "titulaire"])[list(L.BANC_ET_CINQ)].sum().unstack("titulaire").dropna()
    titre("Banc contre banc, 5 majeur contre 5 majeur (point 15)")
    for s in L.BANC_ET_CINQ:
        x = g[s].rename(columns={False: "banc", True: "cinq"}).reset_index().sort_values("game_date")
        for c in ("banc", "cinq"):
            r = x.groupby(["team_id", "season"])[c].transform(lambda v: v.shift(1).rolling(10, min_periods=5).mean())
            ligue = L.BANC_ET_CINQ[s][0 if c == "banc" else 2]
            x[f"m_{c}"] = ligue + (0 if s in L.BANC_SANS_HISTORIQUE else L.POIDS_RECENT_BANC) * (r - ligue)
        j = x.merge(x, left_on=["game_id", "team_id"], right_on=["game_id", "opponent_team_id"], suffixes=("", "_o")).dropna()
        j = j[j.team_id < j.team_id_o].sort_values("game_date")
        a, t = j[: len(j) // 2], j[len(j) // 2:]
        for c, nom in (("banc", "banc"), ("cinq", "5 majeur")):
            for k in (1, 1.5, 2) if s == "pts" else (1,):
                p = [L.proba_banc_ou_cinq_contre(s, c == "banc", u, v, k) for u, v in zip(t[f"m_{c}"], t[f"m_{c}_o"])]
                ligne(f"{s} {nom} x{k}", t[c] > k * t[f"{c}_o"], p, (a[c] > k * a[f"{c}_o"]).mean())


def main():
    db = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
    lire = lambda t: pd.read_sql(f"select * from {t}", db)  # noqa: E731
    m = lambda n: joblib.load(f"{sys.argv[2]}/{n}.joblib")  # noqa: E731
    eq = lire("entrainement_equipe").dropna(subset=["game_date"]).sort_values("game_date")
    equipes(eq, m)
    periodes(eq, lire("entrainement_periode_equipe"), lire("entrainement_periode_match"), m)
    if len(sys.argv) > 3:
        bancs(pd.read_pickle(sys.argv[3]))


if __name__ == "__main__":
    main()
