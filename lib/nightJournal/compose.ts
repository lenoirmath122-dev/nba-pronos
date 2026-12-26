// Journal de la nuit — assemblage du contenu (contrat content.ts) à partir du
// paquet de faits et des textes (IA, gabarits ou retouches). Pur, sans base.
// Utilisé par la génération (Lot 1c) et par la fixture d'affichage (Lot 2).

import { makeToken } from "@/lib/weeklyPopup/tokens";
import { buildNightJournalFacts } from "./index";
import { leagueTemplate, personalTemplate, rubriqueTemplate } from "./templates";
import type { NightInput, NightJournalFacts } from "./types";
import {
  CATEGORIE_LABELS,
  type AllPronosMatch,
  type JournalEditionContent,
  type LeagueArticle,
  type PersonalEdition,
  type PersonalEditorial,
  type PrimaryAction,
  type ThemeKey,
  isThemeKey,
} from "./content";

/** Remplace les libellés des joueurs par des jetons {{u:id}} (les plus longs d'abord). */
export function tokenizeLabels(text: string, facts: NightJournalFacts): string {
  const players = Object.values(facts.joueurs).sort((a, b) => b.label.length - a.label.length);
  let out = text;
  for (const p of players) if (p.label) out = out.split(p.label).join(makeToken(p.id));
  return out;
}

/** Article collectif tout en gabarits (repli ou fixture). */
export function templateLeagueArticle(facts: NightJournalFacts): LeagueArticle {
  const head = leagueTemplate(facts, facts.rubriques);
  const t = (s: string) => tokenizeLabels(s, facts);
  return {
    titre: t(head.titre),
    chapeau: t(head.chapeau),
    intro: t(head.intro),
    motDeMathieu: null,
    sections: facts.rubriques.map((r) => {
      const x = rubriqueTemplate(r, facts);
      return {
        id: r.id ?? r.categorie,
        categorie: r.categorie,
        surtitre: r.surtitre ?? CATEGORIE_LABELS[r.categorie],
        titre: t(x.chapeau),
        texte: t(x.intro),
        chute: t(x.chute),
        featuredUserIds: r.joueurs,
        hidden: false,
        locked: false,
        source: "template" as const,
      };
    }),
    bilan: {
      texte: t(head.chute),
      podium: facts.bilan.podium.map((p) => ({ userId: p.joueur, points: p.points })),
      bonus: { reussis: facts.collectif.bonusReussis, tranches: facts.collectif.bonusTranches },
    },
    lockedFields: [],
    source: "template",
  };
}

export function templatePersonalEditorial(facts: NightJournalFacts, userId: string): PersonalEditorial {
  const p = facts.joueurs[userId];
  const x = personalTemplate(p, facts);
  const t = (s: string) => tokenizeLabels(s, facts);
  return { titre: t(x.titre), chapeau: t(x.chapeau), intro: t(x.intro), chute: t(x.chute), source: "template" };
}

export function personalEdition(facts: NightJournalFacts, userId: string, editorial: PersonalEditorial): PersonalEdition {
  const p = facts.joueurs[userId];
  const featured = new Set(facts.rubriques.flatMap((r) => r.joueurs));
  return {
    userId,
    scenario: p.scenario,
    editorial,
    chiffres: {
      pointsNuit: p.points,
      rang: p.rang,
      evolution: p.evolution,
      premierClassement: p.premierClassement,
      bonsVainqueurs: p.bonsVainqueurs,
      retardSurDevant: p.retardSurDevant,
      retardSurLeader: p.retardSurLeader,
    },
    detail: {
      pronos: p.pronos,
      bonus: p.bonus.map((b) => ({ enonce: b.enonce, statut: b.statut, points: b.points, preuve: b.preuve })),
      bonusCompetition: p.bonusCompetition,
    },
    citeDansLaLigue: featured.has(userId),
  };
}

/** Liste exhaustive des pronos de la nuit : sans brouillon, sans compte test ou inactif. */
export function allPronos(input: NightInput, facts: NightJournalFacts): AllPronosMatch[] {
  const visible = new Set(Object.keys(facts.joueurs));
  const statut = (s: string) => (s === "WON" ? "réussi" : s === "LOST" ? "raté" : "en attente") as AllPronosMatch["bonus"][number]["statut"];
  return facts.collectif.matchs.map((m) => ({
    matchId: m.id,
    score: m.score,
    pronos: input.predictions
      .filter((p) => p.matchId === m.id && p.status !== "DRAFT" && visible.has(p.playerId))
      .map((p) => ({ userId: p.playerId, choix: p.predictedWinner, ecartPrevu: p.predictedMargin, bonVainqueur: p.isWinnerCorrect, points: p.pointsAwarded ?? 0 })),
    bonus: input.bets
      .filter((b) => b.matchId === m.id && ["WON", "LOST", "VALIDATED"].includes(b.status) && visible.has(b.playerId))
      .map((b) => ({ userId: b.playerId, enonce: b.description, statut: statut(b.status), points: b.pointsAwarded ?? 0 })),
  }));
}

/** « Christmas Cup · vendredi 18 décembre ». */
export function editionLabel(competitionLabel: string, recapDate: string): string {
  const day = new Date(`${recapDate}T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" });
  return `${competitionLabel} · ${day}`;
}

export function composeContent(args: {
  input: NightInput;
  facts: NightJournalFacts;
  competitionId: string;
  article: LeagueArticle;
  primaryAction: PrimaryAction | null;
}): JournalEditionContent {
  const { input, facts } = args;
  const theme: ThemeKey = isThemeKey(facts.competition.theme) ? facts.competition.theme : "default";
  return {
    schemaVersion: 1,
    recapDate: facts.dateParution,
    competition: { id: args.competitionId, label: facts.competition.label },
    themeKey: theme,
    editionLabel: editionLabel(facts.competition.label, facts.dateParution),
    resultats: facts.collectif.matchs.map((m) => ({ matchId: m.id, score: m.score })),
    league: args.article,
    allPronos: allPronos(input, facts),
    primaryAction: args.primaryAction,
    provisional: facts.collectif.bonusEnAttente > 0 || facts.avertissements.some((w) => w.code === "prono_non_calcule"),
  };
}

/** Édition complète en gabarits (repli total, et base des fixtures). */
export function templateEdition(input: NightInput, competitionId: string, primaryAction: PrimaryAction | null = null) {
  const facts = buildNightJournalFacts(input);
  const content = composeContent({ input, facts, competitionId, article: templateLeagueArticle(facts), primaryAction });
  const personals = Object.keys(facts.joueurs).map((id) => personalEdition(facts, id, templatePersonalEditorial(facts, id)));
  return { facts, content, personals };
}
