"""Banc d'essai des probabilites : rejoue des matchs passes avec les seules donnees connues
avant chaque match, sur des matchs qu'aucun modele n'a appris (28/12/2026, lot 3).

Compare l'ANCIEN calcul au NOUVEAU (lois_stats.py) : Brier (plus petit = meilleur) et ecart
moyen predit - reel, en points de pourcentage. Resultats commentes : BACKTEST_PROBAS.md.

  python backtest_probas.py --db data/nba.db --models models [--recent box_scores.pkl]

--recent : export de stats_box_scores (DataFrame pickle) pour la saison en cours, absente de
nba.db. Sans lui, la saison 2025-26 sert de test ; or les coefficients de dispersion y ont
ete appris : seul le test sur la saison suivante est une vraie verification.
Compter environ 3 minutes. Lecture seule, rien n'est ecrit en base."""
import argparse
import sqlite3
import warnings

import joblib
import numpy as np
import pandas as pd
from scipy.stats import nbinom, norm, poisson

import lois_stats as L

warnings.filterwarnings("ignore")
MODELES = {"pts": "points"}
SEUILS = {
    "pts": (10, 15, 20, 25, 30), "reb": (4, 6, 8, 10, 12), "ast": (3, 5, 7, 9), "fga": (8, 12, 15, 18),
    "fg3a": (3, 5, 7, 9), "min": (20, 25, 30, 35), "plus_minus": (-5, 0, 5, 10), "fg3m": (0, 1, 2, 3, 4),
    "stl": (0, 1, 2), "blk": (0, 1, 2), "oreb": (0, 1, 2, 3), "tov": (0, 1, 2, 3), "pf": (1, 2, 3, 4),
}
# Seuls les seuils plausibles pour le joueur comptent (personne ne parie sur 30 points d'un remplacant).
PORTEE = {"pts": 10, "reb": 4, "ast": 4, "fga": 6, "fg3a": 4, "min": 10}
STATS = list(SEUILS)
COLS = ["pts", "reb", "ast", "fg3m", "stl", "blk", "plus_minus", "ftm", "fta", "fgm", "fga", "fg3a", "oreb", "tov", "pf"]
PERIODES = ["Q1", "Q2", "Q3", "Q4", "H1", "H2"]


def minutes(m) -> float:
    if not m:
        return 0.0
    a = str(m).split(":")
    return float(a[0]) + (float(a[1]) / 60 if len(a) > 1 else 0)


def charger(db, recent):
    h = pd.read_sql(
        f"select b.game_id,b.player_id,b.team_id,m.game_date,m.season,m.home_team_id,m.away_team_id,b.minutes,"
        f"{','.join('b.' + c for c in COLS)},a.ts_pct,a.usg_pct from box_scores b join matchs m using(game_id) "
        f"left join box_scores_advanced a on a.game_id=b.game_id and a.player_id=b.player_id", db)
    h["opponent_team_id"] = np.where(h.team_id == h.home_team_id, h.away_team_id, h.home_team_id)
    h["is_home"] = (h.team_id == h.home_team_id).astype(float)
    if recent:
        p = pd.read_pickle(recent)
        p = p[~p.game_id.isin(set(h.game_id))].copy()
        p["is_home"] = 0.5
        h = pd.concat([h, p[[c for c in h.columns if c in p.columns]]], ignore_index=True)
    d = h[~h.game_id.str[:3].isin(["001", "003"])].copy()  # ni pre-saison ni All-Star
    d["game_date"] = pd.to_datetime(d.game_date.str[:10])
    d["min"] = d.minutes.map(minutes)
    num = COLS + ["ts_pct", "usg_pct", "min"]
    d[num] = d[num].astype(float)
    return d.sort_values(["player_id", "game_date", "game_id"]).reset_index(drop=True)


def contexte(d):
    """Moyennes connues AVANT le match (shift(1)), comme build_context() du service."""
    g = d.groupby("player_id")
    for s in COLS + ["ts_pct", "usg_pct", "min"]:
        r = g[s].shift(1).groupby(d.player_id)
        d[s + "_moy5"] = r.rolling(5, min_periods=1).mean().values
        d[s + "_moy10"] = r.rolling(10, min_periods=1).mean().values
        d[s + "_sum10"] = r.rolling(10, min_periods=1).sum().values
        d[s + "_sd10"] = r.rolling(10, min_periods=2).std().values
        d[s + "_sd20"] = r.rolling(20, min_periods=2).std().values
    d["n_hist"] = g.cumcount()
    d["games_played_season_avant"] = d.groupby(["player_id", "season"]).cumcount()
    va = d.groupby(["player_id", "opponent_team_id"])
    for s in COLS:
        x = va[s].shift(1).groupby([d.player_id, d.opponent_team_id]).expanding().mean()
        d[f"vs_adversaire_{s}_moy"] = x.reset_index([0, 1], drop=True)
    d["vs_adversaire_nb_matchs"] = va.cumcount()
    d["rest_days"], d["is_back_to_back"], d["matchs_manques_depuis_dernier"] = 2, 0, 0
    return d


def predire(t, modeles):
    for s in STATS:
        b = joblib.load(f"{modeles}/{MODELES.get(s, s)}.joblib")
        t["mu_" + s] = b["model"].predict(t[b["feature_cols"]])
        t["rs_" + s] = b["resid_std"]
        t.attrs[s] = b["distribution"]
    return t


def ancien(t, s, n):
    """Ancien calcul : pas de demi-point, ecart-type des 10 derniers matchs, Poisson."""
    if t.attrs.get(s) == "poisson":
        return poisson.sf(n, t["mu_" + s].clip(lower=.01))
    return norm.sf(n, t["mu_" + s], t[s + "_sd10"].fillna(t["rs_" + s]).clip(lower=.5))


def echelle(t, s):
    a, b, c = L.DISPERSION[s]
    return np.sqrt(a + b * t["mu_" + s].clip(lower=0) + c * t[s + "_sd20"].fillna(t["rs_" + s]) ** 2).clip(lower=.5)


def nouveau(t, s, n):
    if t.attrs.get(s) == "poisson":
        m, phi = t["mu_" + s].clip(lower=.01), L.SURDISPERSION.get(s, 0)
        return nbinom.sf(n, 1 / phi, 1 / (1 + phi * m)) if phi else poisson.sf(n, m)
    return norm.sf(n if s in L.STATS_CONTINUES else n + .5, t["mu_" + s], echelle(t, s))


def ligne(nom, y, av, ap):
    y, av, ap = (np.asarray(v, float) for v in (y, av, ap))
    b0, b1 = ((av - y) ** 2).mean(), ((ap - y) ** 2).mean()
    print(f"| {nom} | {len(y)} | {b0:.4f} | {b1:.4f} | {(b1 / b0 - 1) * 100:+.1f} % | "
          f"{(av - y).mean() * 100:+.1f} | {(ap - y).mean() * 100:+.1f} |")


def titre(t):
    print(f"\n### {t}\n\n| Cas | Essais | Brier avant | Brier apres | Evolution | Ecart avant | Ecart apres |\n|---|---|---|---|---|---|---|")


def tranches(y, av, ap):
    y, av, ap = np.concatenate(y), np.concatenate(av), np.concatenate(ap)
    for a, b in ((0, .1), (.1, .25), (.25, .5), (.5, .75), (.75, .9), (.9, 1.01)):
        k = (ap >= a) & (ap < b)
        ligne(f"proba {a:.0%} a {min(b, 1):.0%}", y[k], av[k], ap[k])


def joueurs(t):
    titre("Joueurs, s'ils jouent (seuils proches de leur niveau)")
    tout = ([], [], [])
    for s, ns in SEUILS.items():
        y, av, ap = [], [], []
        for n in ns:
            k = (t["mu_" + s] - n).abs() <= PORTEE.get(s, 99)
            x = t[k]
            y.append((x[s] > n).values), av.append(np.asarray(ancien(x, s, n))), ap.append(np.asarray(nouveau(x, s, n)))
        ligne(s, *(np.concatenate(v) for v in (y, av, ap)))
        for liste, v in zip(tout, (y, av, ap)):
            liste.extend(v)
    titre("Joueurs, par tranche de probabilite (nouveau calcul)")
    tranches(*tout)


def presences(d, saisons):
    """Une ligne par (match d'equipe, joueur vu dans ses 15 derniers matchs), absents compris."""
    out = []
    for (tid, _), x in d[(d["min"] > 0) & d.season.isin(saisons)].groupby(["team_id", "season"]):
        gm = x[["game_id", "game_date"]].drop_duplicates().sort_values(["game_date", "game_id"]).game_id.tolist()
        p = x.pivot_table(index="game_id", columns="player_id", values="min").reindex(gm)
        joue, mins = p.notna().values, p.fillna(0).values
        for i in range(3, len(gm)):
            w, m = joue[max(0, i - 15):i], mins[max(0, i - 15):i]
            for j in np.where(w.any(0))[0]:
                moy = m[:, j][w[:, j]].mean()
                out.append((gm[i], tid, p.columns[j], joue[i, j], w[:, j].mean(), moy, L.chance_de_jouer(w[:, j].tolist(), moy)))
    return pd.DataFrame(out, columns=["game_id", "team_id", "player_id", "joue", "part", "minutes", "pj"])


def avec_absences(t, r):
    """Joint predictions et presences ; un absent garde sa derniere prediction connue."""
    mc = [c for c in t if c.startswith(("mu_", "rs_")) or c.endswith(("_sd10", "_sd20"))]
    e = r.merge(t[["game_id", "player_id", *COLS, *mc]], on=["game_id", "player_id"], how="left")
    e = e.merge(t[["game_id", "game_date"]].drop_duplicates(), on="game_id").sort_values(["player_id", "game_date"])
    e[mc] = e.groupby("player_id")[mc].ffill()
    e = e[e.mu_pts.notna()].copy()
    e[COLS] = e[COLS].fillna(0)
    e.attrs = t.attrs
    e["rang"] = e.groupby(["game_id", "team_id"]).part.rank(ascending=False, method="first")
    return e[e.rang <= 15]


def absences(e):
    titre("Le joueur joue-t-il ? (20 minutes ou plus en moyenne)")
    x = e[e.minutes >= 20]
    ligne("avant : absence ignoree", x.joue, np.ones(len(x)), x.pj)
    titre("Paris joueurs, absents comptes perdants (20 minutes ou plus)")
    for s, n in (("pts", 14), ("pts", 19), ("pts", 24), ("reb", 7), ("ast", 5)):
        k = x[(x["mu_" + s] - n).abs() <= PORTEE[s]]
        ligne(f"{s} plus de {n}", k.joue & (k[s] > n), ancien(k, s, n), k.pj * nouveau(k, s, n))
        moins = norm.cdf(n - .5, k["mu_" + s], echelle(k, s))
        ligne(f"{s} moins de {n}", k.joue & (k[s] < n), 1 - ancien(k, s, n), k.pj * moins)


def pmf(ps):
    o = np.array([1.0])
    for p in ps:
        o = np.convolve(o, [1 - p, p])
    return o


def groupes(e, n_matchs=900):
    ids = np.random.default_rng(0).permutation(e.game_id.unique())[:n_matchs]
    e = e[e.game_id.isin(ids)]
    titre("Comptages : « au moins K joueurs a plus de N » (K autour de la moyenne reelle)")
    par_match = [g for _, g in e.groupby("game_id")]
    for s, ns in (("pts", (9, 14, 19)), ("reb", (4, 7, 9)), ("ast", (2, 4, 6))):
        for n in ns:
            reel = np.array([int((g[s] > n).sum()) for g in par_match])
            av = [pmf(ancien(g, s, n)) for g in par_match]
            ap = [pmf(g.pj * nouveau(g, s, n)) for g in par_match]
            ks = [k for k in range(round(reel.mean()) - 1, round(reel.mean()) + 3) if k > 0]
            ligne(f"{s} plus de {n}", *(np.concatenate(v) for v in (
                [reel >= k for k in ks], [[p[k:].sum() for p in av] for k in ks], [[p[k:].sum() for p in ap] for k in ks])))

    duel, combo, top = ([], [], []), ([], [], []), ([], [], [])
    grille = np.arange(0, 71)
    for g in par_match:
        eq = [x.sort_values("mu_pts", ascending=False).head(3) for _, x in g.groupby("team_id")]
        if len(eq) != 2:
            continue
        for i in range(3):
            if len(eq[0]) <= i or len(eq[1]) <= i:
                continue
            a, b = eq[0].iloc[i], eq[1].iloc[i]
            ab = pd.DataFrame([a, b])
            ab.attrs = e.attrs
            v0 = ab.pts_sd10.astype(float).fillna(ab.rs_pts.astype(float)).clip(lower=.5)
            v1 = echelle(ab.astype({c: float for c in ("mu_pts", "pts_sd20", "rs_pts")}), "pts")
            d = a.mu_pts - b.mu_pts
            duel[0].append(a.joue and b.joue and a.pts > b.pts)
            duel[1].append(norm.sf(0, d, np.hypot(*v0)))
            duel[2].append(a.pj * b.pj * norm.sf(.5, d, np.hypot(*v1)))
        for x in eq:  # les 2 meilleurs marqueurs d'une equipe a 15 points ou plus
            x = x.head(2)
            combo[0].append(bool((x.joue & (x.pts > 14)).all()))
            combo[1].append(np.prod(ancien(x, "pts", 14)))
            combo[2].append(np.prod(x.pj * nouveau(x, "pts", 14)))
        g = g[g.minutes >= 12]
        mu, s0, s1 = g.mu_pts.values[:, None], g.pts_sd10.fillna(g.rs_pts).clip(lower=.5).values[:, None], echelle(g, "pts").values[:, None]
        for sd, pj, cible, demi in ((s0, np.ones((len(g), 1)), 1, 0), (s1, g.pj.values[:, None], 2, .5)):
            f = 1 - pj + pj * norm.cdf(grille + demi, mu, sd)
            masse = pj * np.diff(norm.cdf(grille + demi, mu, sd), axis=1, prepend=0)
            autres = np.prod(f, 0) / np.clip(f, 1e-12, None)
            top[cible].extend((masse * autres).sum(1))
        top[0].extend((g.pts == g.pts.max()).values)
    titre("Paris composes (points)")
    ligne("duel : A marque plus que B", *duel)
    ligne("combo : 2 coequipiers a 15 points ou plus", *combo)
    ligne("meilleur marqueur du match", *top)


def equipes(db, modeles):
    titre("Equipes, totaux et periodes (seconde moitie des matchs non appris)")
    eq, ma = pd.read_sql("select * from entrainement_equipe", db), pd.read_sql("select * from entrainement_matchs", db)
    pe = pd.read_sql("select p.*,m.game_date from entrainement_periode_match p join matchs m using(game_id)", db)

    def un(nom, d, cible, periode=None):
        b = joblib.load(f"{modeles}/{nom}.joblib")
        d = d.dropna(subset=[cible]).sort_values("game_date")
        d = d[d.game_date >= d.game_date.iloc[int(len(d) * .8)]]  # memes 20 % que l'entrainement
        d = d[d.game_date >= d.game_date.iloc[len(d) // 2]]
        mu, y = b["model"].predict(d[b["feature_cols"]]), d[cible].values
        sd = L.ecart_type_equipe(nom, b["resid_std"], periode)
        ns = np.unique(np.round(np.quantile(y, [.1, .25, .4, .5, .6, .75, .9])))
        ligne(f"{nom} {periode or ''}", *(np.concatenate(v) for v in (
            [y > n for n in ns], [norm.sf(n, mu, b["resid_std"]) for n in ns], [norm.sf(n + .5, mu, sd) for n in ns])))

    for nom in L.ECART_TYPE_EQUIPE:
        portee, s = nom.split("_", 1)
        un(nom, eq if portee == "team" else ma, f"{s}_reel" if portee == "team" else nom)
    for nom, cible in (("period_total_points", "total_points"), ("period_signed_margin", "signed_margin"), ("period_margin", "margin")):
        for p in PERIODES:
            un(nom, pe[pe.period == p].assign(**{"period_" + q: int(q == p) for q in PERIODES}), cible, p)


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--db", required=True), a.add_argument("--models", required=True), a.add_argument("--recent")
    a = a.parse_args()
    db = sqlite3.connect(f"file:{a.db}?mode=ro", uri=True)
    d = contexte(charger(db, a.recent))
    saison = d.season.max()
    t = predire(d[(d.season == saison) & (d.n_hist >= 3)].copy(), a.models)
    print(f"Saison testee : {saison}, {t.game_id.nunique()} matchs, {len(t)} lignes joueur-match.")
    joueurs(t)
    e = avec_absences(t, presences(d, [saison]))
    absences(e)
    groupes(e)
    equipes(db, a.models)


if __name__ == "__main__":
    main()
