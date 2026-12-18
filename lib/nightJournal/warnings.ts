import type { NightFacts, NightInput, NightWarning } from "./types";

// Avertissements du Journal : `bloquant` empêche la publication automatique
// (l'édition reste en brouillon pour l'admin) ; non bloquant = simple mention.

export function computeWarnings(input: NightInput, facts: NightFacts): NightWarning[] {
  const out: NightWarning[] = [];
  const label = (id: string) => facts.joueurs[id]?.label ?? id;

  // Contrôle croisé : variation du classement vs somme par élément
  const before = new Map(input.standingsBefore.map((r) => [r.playerId, r.total]));
  const after = new Map(input.standingsAfter.map((r) => [r.playerId, r.total]));
  for (const p of Object.values(facts.joueurs)) {
    const delta = (after.get(p.id) ?? 0) - (before.get(p.id) ?? 0);
    if (delta !== p.points) out.push({ code: "ecart_total", bloquant: true, detail: `${p.label} : ${p.points} par élément, ${delta} par classement` });
  }

  for (const m of input.matches) {
    if (m.status !== "FINISHED") out.push({ code: "match_non_termine", bloquant: true, detail: `${m.home.abbr}–${m.away.abbr} : ${m.status}` });
  }

  const matchIds = new Set(input.matches.map((m) => m.id));
  for (const p of input.predictions) {
    if (p.status === "DRAFT" || !matchIds.has(p.matchId) || !facts.joueurs[p.playerId]) continue;
    if (!p.scored) out.push({ code: "prono_non_calcule", bloquant: true, detail: `${label(p.playerId)} : prono non calculé` });
    if (p.adminCorrected) out.push({ code: "correction_admin", bloquant: false, detail: `${label(p.playerId)} : prono corrigé par l'admin` });
  }

  for (const b of input.bets) {
    if (b.matchId == null || !matchIds.has(b.matchId) || !facts.joueurs[b.playerId]) continue;
    if (b.status === "DRAFT" || b.status === "CANCELLED" || b.status === "REJECTED") continue;
    if (b.status === "VALIDATED") out.push({ code: "bonus_en_attente", bloquant: false, detail: `${label(b.playerId)} : ${b.description}` });
    if (b.adminCorrected) out.push({ code: "correction_admin", bloquant: false, detail: `${label(b.playerId)} : bonus corrigé par l'admin` });
    if (b.subjectInMatch === false) out.push({ code: "bonus_joueur_absent", bloquant: false, detail: `${label(b.playerId)} : ${b.description}` });
  }

  if (!input.nextMatch) out.push({ code: "pas_de_prochain_match", bloquant: false, detail: "aucun prochain match connu" });
  if (input.existingEditionForDate) out.push({ code: "doublon_edition", bloquant: true, detail: `une édition existe déjà pour le ${input.recapDate}` });
  return out;
}

export const isBlocked = (warnings: NightWarning[]): boolean => warnings.some((w) => w.bloquant);
