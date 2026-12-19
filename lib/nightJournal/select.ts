import type { BonusFact, Categorie, EditionMemory, NightFacts, PlayerNight, Rubrique, Bilan } from "./types";

// Sélection déterministe des rubriques : 5 au plus + le bilan (toujours),
// 2 citations max par joueur, joueurs non mentionnables jamais cités
// (is_test / non ACTIVE déjà retirés en amont, popup_mentions_opt_out ici).
// Pénalité de répétition : chaque catégorie et chaque joueur déjà mis en avant
// dans les 7 dernières éditions (mémoire, plus récente d'abord) fait baisser
// le score d'un candidat, pondéré par la fraîcheur.

export const MAX_RUBRIQUES = 5;
export const MAX_CITATIONS = 2;
export const MEMORY_SIZE = 7;
const CATEGORY_PENALTY = 15;
const PLAYER_PENALTY = 10;

/** Ordre éditorial et score de base. */
const BASE: Record<Categorie, number> = {
  mvp_de_la_nuit: 100,
  coup_de_genie: 80,
  salle_des_brancards: 75,
  le_presque: 70,
  zone_maino: 60,
  le_devin_de_l_ecart: 55,
  le_troupeau: 50,
};

export type NearMiss = { kind: "egalite_periode" | "seuil"; detail: string; manque: number };

/** Prono bonus raté de peu : égalité sur une période, ou seuil manqué de 1-2. */
export function nearMiss(bonus: Pick<BonusFact, "enonce" | "preuve">): NearMiss | null {
  const tie = /(\d+)-(\d+) sur cette période/.exec(bonus.preuve ?? "");
  if (tie && tie[1] === tie[2]) return { kind: "egalite_periode", detail: `${tie[1]}-${tie[2]}`, manque: 0 };
  const want = /(?:au moins|plus de|\+)\s*(\d+)/i.exec(bonus.enonce);
  const got = /(\d+)\s*(?:points|pts|rebonds|passes|interceptions|contres|paniers|tirs)/i.exec(bonus.preuve ?? "");
  if (want && got) {
    const diff = Number(want[1]) - Number(got[1]);
    if (diff > 0 && diff <= 2) return { kind: "seuil", detail: `${got[1]} pour ${want[1]} demandés`, manque: diff };
  }
  return null;
}

type Candidate = { rubrique: Rubrique; base: number };

function candidates(facts: NightFacts): Candidate[] {
  const out: Candidate[] = [];
  const rows = Object.values(facts.joueurs).filter((p) => p.pronos.length || p.bonus.length || p.bonusCompetition.length);
  const named = rows.filter((p) => p.mentionnable);
  const reussis = (p: PlayerNight) => p.bonus.filter((b) => b.statut === "réussi").length;
  const push = (categorie: Categorie, joueurs: string[], faits: Record<string, unknown>) =>
    out.push({ rubrique: { categorie, joueurs, faits }, base: BASE[categorie] });

  // MVP : le plus de points ; égalité = tous les ex aequo mentionnables
  const byPoints = [...rows].sort((a, b) => b.points - a.points || reussis(b) - reussis(a));
  const top = byPoints[0];
  let mvpIds: string[] = [];
  if (top && top.points > 0 && top.mentionnable) {
    mvpIds = byPoints.filter((p) => p.points === top.points && p.mentionnable).map((p) => p.id);
    push("mvp_de_la_nuit", mvpIds, { pointsNuit: top.points, pronos: top.pronos, bonus: top.bonus, rang: top.rang });
  }

  // Coup de génie : plus gros bonus réussi d'un autre joueur (>= 9 points)
  const bets = named.flatMap((p) => p.bonus.map((b) => ({ ...b, id: p.id, pointsNuit: p.points })));
  const genius = bets
    .filter((b) => b.statut === "réussi" && !mvpIds.includes(b.id) && !b.horsMatch)
    .sort((a, b) => b.points - a.points || (a.proba ?? 1) - (b.proba ?? 1))[0];
  const geniusOk = !!genius && genius.points >= 9;
  if (genius && geniusOk) push("coup_de_genie", [genius.id], { bonus: genius, pointsNuit: genius.pointsNuit });

  // Salle des brancards : aucun bon vainqueur, le moins de points
  const brancard = named
    .filter((p) => p.pronos.length > 0 && p.pronos.every((x) => !x.bonVainqueur))
    .sort((a, b) => a.points - b.points || worst(b) - worst(a))[0];
  if (brancard) push("salle_des_brancards", [brancard.id], { pointsNuit: brancard.points, pronos: brancard.pronos, bonus: brancard.bonus });

  // Le presque : bonus raté de peu (égalité de période d'abord), sinon écart à 1
  const near = bets
    .filter((b) => b.statut === "raté" && !b.horsMatch)
    .map((b) => ({ b, miss: nearMiss(b) }))
    .filter((x): x is { b: typeof x.b; miss: NearMiss } => x.miss !== null)
    .sort((x, y) => (x.miss.kind === "egalite_periode" ? 0 : 1) - (y.miss.kind === "egalite_periode" ? 0 : 1) || x.miss.manque - y.miss.manque)[0];
  if (near) {
    push("le_presque", [near.b.id], { bonus: near.b, presque: near.miss, pronos: facts.joueurs[near.b.id].pronos });
  } else {
    const margin1 = named.flatMap((p) =>
      p.pronos
        .filter((x) => x.bonVainqueur && x.ecartPrevu != null && x.ecartReel != null && Math.abs(x.ecartPrevu - x.ecartReel) === 1)
        .map((x) => ({ id: p.id, prono: x })),
    )[0];
    if (margin1) push("le_presque", [margin1.id], { prono: margin1.prono });
  }

  // Zone Maino : le bonus le plus improbable (< 15 %)
  // Un pari ne sert qu'une rubrique : celui du coup de génie est exclu (joueur + énoncé).
  const sameBet = (b: { id: string; enonce: string }) => geniusOk && genius!.id === b.id && genius!.enonce === b.enonce;
  const maino = bets.filter((b) => b.proba !== null && !sameBet(b)).sort((a, b) => a.proba! - b.proba!)[0];
  if (maino && maino.proba! < 0.15) {
    push("zone_maino", [maino.id], {
      bonus: { enonce: maino.enonce, statut: maino.statut, points: maino.points, preuve: maino.preuve },
      chanceEstimee: `moins de ${Math.max(1, Math.ceil(maino.proba! * 100))} sur 100`,
    });
  }

  // Devin de l'écart : écart exact
  const exact = named.filter((p) => p.pronos.some((x) => x.ecartExact));
  if (exact.length) {
    push("le_devin_de_l_ecart", exact.map((p) => p.id), {
      pronos: exact.map((p) => ({ joueur: p.id, pronos: p.pronos.filter((x) => x.ecartExact) })),
    });
  }

  // Le troupeau : collectif, nombres bruts
  if (facts.collectif.matchs.some((m) => m.pronostiqueurs > 0)) {
    push("le_troupeau", [], { repartition: facts.collectif.matchs.map((m) => ({ match: m.score, choix: m.choixVainqueur, sur: m.pronostiqueurs })) });
  }
  return out;
}

const worst = (p: PlayerNight) => Math.max(0, ...p.pronos.map((x) => (x.ecartPrevu ?? 0) + (x.ecartReel ?? 0)));

/** Score ajusté = base − pénalités de répétition (mémoire, plus récente d'abord). */
export function adjustedScore(c: Candidate, memory: EditionMemory[]): number {
  let penalty = 0;
  memory.slice(0, MEMORY_SIZE).forEach((ed, i) => {
    const weight = (MEMORY_SIZE - i) / MEMORY_SIZE;
    if (ed.categories.includes(c.rubrique.categorie)) penalty += CATEGORY_PENALTY * weight;
    for (const id of c.rubrique.joueurs) if (ed.featured.includes(id)) penalty += PLAYER_PENALTY * weight;
  });
  return c.base - penalty;
}

export function selectRubriques(facts: NightFacts, memory: EditionMemory[] = []): Rubrique[] {
  const ranked = candidates(facts)
    .map((c) => ({ c, score: adjustedScore(c, memory) }))
    .sort((a, b) => b.score - a.score || b.c.base - a.c.base);
  const cited = new Map<string, number>();
  const chosen: Candidate[] = [];
  for (const { c } of ranked) {
    if (chosen.length >= MAX_RUBRIQUES) break;
    if (c.rubrique.joueurs.some((id) => (cited.get(id) ?? 0) >= MAX_CITATIONS)) continue;
    for (const id of c.rubrique.joueurs) cited.set(id, (cited.get(id) ?? 0) + 1);
    chosen.push(c);
  }
  return chosen.sort((a, b) => b.base - a.base).map((c) => c.rubrique);
}

export function buildBilan(facts: NightFacts): Bilan {
  const rows = Object.values(facts.joueurs).filter((p) => p.pronos.length || p.bonus.length || p.bonusCompetition.length);
  const podium = [...rows]
    .sort((a, b) => b.points - a.points)
    .slice(0, 3)
    .map((p) => (p.mentionnable ? { joueur: p.id, label: p.label, points: p.points } : { joueur: null, label: "un joueur discret", points: p.points }));
  return {
    podium,
    bonus: `${facts.collectif.bonusReussis} sur ${facts.collectif.bonusTranches}`,
    prochainMatch: facts.collectif.prochainMatch?.libelle ?? null,
  };
}

/** Mémoire à enregistrer après publication (catégories + joueurs mis en avant). */
export function memoryOf(rubriques: Rubrique[]): EditionMemory {
  return { categories: rubriques.map((r) => r.categorie), featured: [...new Set(rubriques.flatMap((r) => r.joueurs))] };
}
