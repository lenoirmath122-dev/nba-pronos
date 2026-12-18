// Banc d'essai du Journal de la nuit — couche FAITS, déterministe (prototype
// du Lot 1a). Pur : prend une nuit de fixtures.json, rend le paquet de faits
// fermé envoyé aux modèles. Aucun modèle ne calcule un point ni un rang.
//
// Points de la nuit : somme par élément (points_awarded des pronos des matchs
// de la nuit + points_awarded des pronos bonus rattachés), jamais
// matches_points + margin_bonus_points (l'écart est déjà dans points_awarded).

const MAX_CITATIONS = 2;

/** Rangs « compétition » : 1, 1, 3. */
export function rankMap(rows) {
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  const out = new Map();
  sorted.forEach((r, i) => {
    const rank = i > 0 && sorted[i - 1].total === r.total ? out.get(sorted[i - 1].player).rank : i + 1;
    out.set(r.player, { rank, total: r.total });
  });
  for (const v of out.values()) v.tied = sorted.filter((r) => r.total === v.total).length > 1;
  return out;
}

const matchLabel = (m) => `${m.home.abbr} ${m.home_score}–${m.away_score} ${m.away.abbr}`;
const winnerOf = (m) => (m.home_score > m.away_score ? m.home : m.away);
const loserOf = (m) => (m.home_score > m.away_score ? m.away : m.home);

/** Écart de seuil d'un prono bonus raté (« au moins 107 points » vs 111) quand il se lit sans ambiguïté. */
function nearMiss(bet) {
  const tie = /(\d+)-(\d+) sur cette période/.exec(bet.preuve ?? "");
  if (tie && tie[1] === tie[2]) return { kind: "egalite_periode", detail: `${tie[1]}-${tie[2]}` };
  const want = /(?:au moins|plus de|\+)\s*(\d+)/i.exec(bet.enonce);
  const got = /(\d+)\s*(?:points|rebonds|passes|interceptions|contres|paniers|tirs)/i.exec(bet.preuve ?? "");
  if (want && got) {
    const diff = Number(want[1]) - Number(got[1]);
    if (diff > 0 && diff <= 2) return { kind: "seuil", detail: `${got[1]} pour ${want[1]} demandés`, manque: diff };
  }
  return null;
}

export function buildFacts(night) {
  const mentionable = new Set(night.players.filter((p) => !p.excluded && !p.no_mention).map((p) => p.code));
  const active = night.players.filter((p) => !p.excluded).map((p) => p.code);
  const matchByRef = new Map(night.matches.map((m) => [m.ref, m]));

  // Points et détail par joueur
  const per = new Map(active.map((code) => [code, { code, points: 0, pronos: [], bonus: [] }]));
  for (const p of night.predictions) {
    const row = per.get(p.player);
    if (!row) continue;
    const m = matchByRef.get(p.match);
    row.points += p.points_awarded ?? 0;
    row.pronos.push({
      match: matchLabel(m),
      choix: p.predicted_winner,
      ecart_prevu: p.predicted_margin,
      ecart_reel: Math.abs(m.home_score - m.away_score),
      bon_vainqueur: p.is_winner_correct,
      ecart_exact: p.margin_diff === 0,
      points_vainqueur: p.winner_points ?? 0,
      points_ecart: p.margin_bonus_points ?? 0,
      points_total: p.points_awarded ?? 0,
      calcule: p.scored,
    });
  }
  for (const b of night.bets) {
    const row = per.get(b.player);
    if (!row) continue;
    row.points += b.points_awarded ?? 0;
    row.bonus.push({
      enonce: b.description,
      statut: { WON: "réussi", LOST: "raté", VALIDATED: "en attente", CANCELLED: "annulé", REJECTED: "refusé" }[b.status] ?? b.status,
      points: b.points_awarded ?? 0,
      preuve: b.resolution_reason ?? null,
    });
  }

  // Classement avant / après, contrôle croisé snapshot vs somme par élément
  const before = rankMap(night.standings_before.filter((r) => per.has(r.player)));
  const after = rankMap(night.standings_after.filter((r) => per.has(r.player)));
  const firstRanking = night.standings_before.every((r) => r.total === 0);
  const warnings = [];
  for (const [code, row] of per) {
    const delta = (after.get(code)?.total ?? 0) - (before.get(code)?.total ?? 0);
    if (delta !== row.points) warnings.push({ code: "ecart_total", bloquant: true, detail: `${code} : ${row.points} par élément, ${delta} par classement` });
  }
  for (const b of night.bets) if (b.status === "VALIDATED") warnings.push({ code: "bonus_en_attente", bloquant: false, detail: `${b.player} : ${b.description}` });

  const leader = [...after.entries()].sort((a, b) => a[1].rank - b[1].rank)[0];
  for (const row of per.values()) {
    const a = after.get(row.code);
    const b = before.get(row.code);
    row.rang = a ? { rang: a.rank, ex_aequo: a.tied, total: a.total } : null;
    row.rang_avant = firstRanking || !b ? null : b.rank;
    row.premier_classement = firstRanking;
    if (a) {
      const ahead = [...after.values()].filter((v) => v.total > a.total).sort((x, y) => x.total - y.total)[0];
      row.retard_sur_devant = ahead ? ahead.total - a.total : 0;
      row.retard_sur_leader = leader ? leader[1].total - a.total : 0;
    }
    const won = row.pronos.filter((p) => p.bon_vainqueur).length;
    row.bons_vainqueurs = `${won}/${row.pronos.length}`;
    row.scenario = !row.pronos.length && !row.bonus.length ? "aucun_prono"
      : !row.pronos.length ? "bonus_seul"
      : row.points === 0 ? "zero_point"
      : won === 0 && row.bonus.some((x) => x.statut === "réussi") ? "sauve_par_le_bonus"
      : row.pronos.some((p) => p.ecart_exact) ? "ecart_exact"
      : won === row.pronos.length && row.bonus.every((x) => x.statut === "réussi") && row.bonus.length ? "sans_faute"
      : won === row.pronos.length ? "bon_vainqueur" : "nuit_mitigee";
  }

  // Collectif
  const players = [...per.values()].filter((r) => r.pronos.length || r.bonus.length);
  const collectif = {
    matchs: night.matches.map((m) => ({
      score: matchLabel(m),
      vainqueur: winnerOf(m).name,
      perdant: loserOf(m).name,
      ecart: Math.abs(m.home_score - m.away_score),
      prolongation: m.went_to_ot,
      quarts: m.quarter_scores
        ? m.quarter_scores.homeTeam.map((h, i) => `${h}-${m.quarter_scores.awayTeam[i]}`).join(", ") + ` (${m.home.abbr}-${m.away.abbr})`
        : null,
      choix_vainqueur: Object.entries(
        night.predictions.filter((p) => p.match === m.ref && per.has(p.player)).reduce((acc, p) => ((acc[p.predicted_winner] = (acc[p.predicted_winner] ?? 0) + 1), acc), {}),
      ).map(([abbr, n]) => `${n} sur ${night.predictions.filter((p) => p.match === m.ref && per.has(p.player)).length} pour ${abbr}`),
    })),
    participants: players.length,
    pronos_valides: night.predictions.filter((p) => per.has(p.player)).length,
    bonus_tranches: night.bets.filter((b) => ["WON", "LOST"].includes(b.status) && per.has(b.player)).length,
    bonus_reussis: night.bets.filter((b) => b.status === "WON" && per.has(b.player)).length,
    bonus_en_attente: night.bets.filter((b) => b.status === "VALIDATED" && per.has(b.player)).length,
    prochain_match: night.next_match
      ? `${night.next_match.away.name} @ ${night.next_match.home.name}, ${new Date(night.next_match.scheduled_at).toLocaleString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}`
      : null,
  };

  // Sélection déterministe des rubriques (5 + bilan au plus), 2 citations max par joueur
  const cited = new Map();
  const canCite = (code) => mentionable.has(code) && (cited.get(code) ?? 0) < MAX_CITATIONS;
  const cite = (code) => cited.set(code, (cited.get(code) ?? 0) + 1);
  const rubriques = [];
  const byPoints = [...players].sort((a, b) => b.points - a.points || b.bonus.filter((x) => x.statut === "réussi").length - a.bonus.filter((x) => x.statut === "réussi").length);

  const top = byPoints[0];
  if (top && top.points > 0 && canCite(top.code)) {
    const tied = byPoints.filter((p) => p.points === top.points).map((p) => p.code);
    rubriques.push({ categorie: "mvp_de_la_nuit", joueurs: tied.filter(canCite), faits: { points_nuit: top.points, pronos: top.pronos, bonus: top.bonus, rang: top.rang } });
    tied.filter(canCite).forEach(cite);
  }
  const allBets = players.flatMap((p) => p.bonus.map((b, i) => ({ ...b, code: p.code, proba: night.bets.find((x) => x.player === p.code && x.description === b.enonce)?.proba ?? null })));
  const genius = allBets.filter((b) => b.statut === "réussi" && canCite(b.code) && !rubriques[0]?.joueurs.includes(b.code)).sort((a, b) => b.points - a.points || (a.proba ?? 1) - (b.proba ?? 1))[0];
  if (genius && genius.points >= 9) {
    rubriques.push({ categorie: "coup_de_genie", joueurs: [genius.code], faits: { bonus: genius, points_nuit: per.get(genius.code).points } });
    cite(genius.code);
  }
  const brancard = players
    .filter((p) => canCite(p.code) && p.pronos.length && p.pronos.every((x) => !x.bon_vainqueur))
    .sort((a, b) => a.points - b.points || Math.max(...b.pronos.map((x) => x.ecart_prevu + x.ecart_reel)) - Math.max(...a.pronos.map((x) => x.ecart_prevu + x.ecart_reel)))[0];
  if (brancard) {
    rubriques.push({ categorie: "salle_des_brancards", joueurs: [brancard.code], faits: { points_nuit: brancard.points, pronos: brancard.pronos, bonus: brancard.bonus } });
    cite(brancard.code);
  }
  const almost = allBets.filter((b) => b.statut === "raté" && canCite(b.code)).map((b) => ({ ...b, presque: nearMiss(b) })).filter((b) => b.presque)[0]
    ?? null;
  const almostMargin = players.flatMap((p) => p.pronos.filter((x) => x.bon_vainqueur && Math.abs(x.ecart_prevu - x.ecart_reel) === 1).map((x) => ({ code: p.code, prono: x }))).find((x) => canCite(x.code));
  if (almost) {
    rubriques.push({ categorie: "le_presque", joueurs: [almost.code], faits: { bonus: almost, pronos: per.get(almost.code).pronos } });
    cite(almost.code);
  } else if (almostMargin) {
    rubriques.push({ categorie: "le_presque", joueurs: [almostMargin.code], faits: { prono: almostMargin.prono } });
    cite(almostMargin.code);
  }
  const maino = allBets.filter((b) => canCite(b.code) && b.proba !== null).sort((a, b) => a.proba - b.proba)[0];
  if (maino && maino.proba < 0.15) {
    rubriques.push({ categorie: "zone_maino", joueurs: [maino.code], faits: { bonus: { enonce: maino.enonce, statut: maino.statut, points: maino.points, preuve: maino.preuve }, chance_estimee: `moins de ${Math.max(1, Math.ceil(maino.proba * 100))} sur 100` } });
    cite(maino.code);
  }
  // Collectif : troupeau (répartition des choix), toujours en nombres bruts
  rubriques.push({ categorie: "le_troupeau", joueurs: [], faits: { repartition: collectif.matchs.map((m) => ({ match: m.score, choix: m.choix_vainqueur })) } });
  const exact = players.filter((p) => p.pronos.some((x) => x.ecart_exact) && canCite(p.code));
  if (exact.length && rubriques.length < 6) {
    rubriques.push({ categorie: "le_devin_de_l_ecart", joueurs: exact.map((p) => p.code), faits: { pronos: exact.map((p) => ({ joueur: p.code, pronos: p.pronos.filter((x) => x.ecart_exact) })) } });
    exact.forEach((p) => cite(p.code));
  }

  const podium = byPoints.slice(0, 3).map((p) => ({ joueur: mentionable.has(p.code) ? p.code : "un joueur discret", points: p.points }));
  return {
    nuit: night.night_id,
    competition: night.competition.label,
    theme: night.competition.theme,
    date_parution: night.recap_date,
    collectif,
    rubriques: rubriques.slice(0, 6),
    bilan: { podium, bonus: `${collectif.bonus_reussis} sur ${collectif.bonus_tranches}`, prochain_match: collectif.prochain_match },
    joueurs: Object.fromEntries([...per].map(([k, v]) => [k, v])),
    mentionnables: [...mentionable],
    avertissements: warnings,
  };
}

/** Joueurs pour un lot « Ma nuit » : un par scénario d'abord, puis complété. */
export function pickPersonalBatch(facts, size = 8) {
  const rows = Object.values(facts.joueurs);
  const seen = new Set();
  const chosen = [];
  for (const r of rows) if (!seen.has(r.scenario)) { seen.add(r.scenario); chosen.push(r); }
  for (const r of rows) if (chosen.length < size && !chosen.includes(r)) chosen.push(r);
  return chosen.slice(0, size);
}
