// Journal de la nuit — vue d'exemple pour développer et tester la popup
// (Lot 2) avant la base (Lot 1c) : nuits réelles anonymisées, textes en
// gabarits, jetons résolus comme le fera le serveur. Jamais en production.

import { detokenize, type TokenUserInfo } from "@/lib/weeklyPopup/tokens";
import { templateEdition } from "./compose";
import type { JournalEditionContent, NightJournalView, PersonalEdition } from "./content";
import { fixtureNight } from "./testFixtures";
import type { NightInput } from "./types";

/** Uuid factice stable pour un code « Joueur NN » (les jetons exigent un uuid). */
export function sampleUserId(code: string): string {
  return `00000000-0000-4000-8000-${code.replace(/\D/g, "").padStart(12, "0")}`;
}

/** Nuit d'exemple dont les joueurs portent des uuid factices (libellé = code). */
export function sampleInput(nightId: string): NightInput {
  const input = fixtureNight(nightId);
  const id = (code: string) => sampleUserId(code);
  return {
    ...input,
    players: input.players.map((p) => ({ ...p, id: id(p.id) })),
    predictions: input.predictions.map((p) => ({ ...p, playerId: id(p.playerId) })),
    bets: input.bets.map((b) => ({ ...b, playerId: id(b.playerId) })),
    competitionBonuses: input.competitionBonuses?.map((b) => ({ ...b, playerId: id(b.playerId) })),
    standingsBefore: input.standingsBefore.map((r) => ({ ...r, playerId: id(r.playerId) })),
    standingsAfter: input.standingsAfter.map((r) => ({ ...r, playerId: id(r.playerId) })),
  };
}

export const SAMPLE_NIGHTS = ["christmas-2026-12-18", "nba_cup-2026-12-09", "default-2026-11-28"] as const;

function resolve<T>(value: T, names: ReadonlyMap<string, TokenUserInfo>): T {
  return JSON.parse(JSON.stringify(value), (_k, v) => (typeof v === "string" ? detokenize(v, names) : v)) as T;
}

/** Vue d'une nuit d'exemple pour un joueur (sampleUserId(« Joueur NN »)) ou sans édition perso. */
export function sampleNightJournalView(nightId: string = SAMPLE_NIGHTS[0], userId: string | null = null): NightJournalView {
  const input = sampleInput(nightId);
  const { content, personals } = templateEdition(input, "sample-competition", {
    kind: "leaderboard",
    label: "Voir le classement",
    href: "/leaderboard",
  });
  const names = new Map(input.players.map((p) => [p.id, { pseudo: p.label, popupMentionsOptOut: p.popupMentionsOptOut }]));
  const me = userId ? (personals.find((p) => p.userId === userId) ?? null) : null;
  return {
    editionId: `sample-${nightId}`,
    version: 1,
    publishedAt: `${content.recapDate}T10:00:00.000Z`,
    autoShow: true,
    content: resolve<JournalEditionContent>(content, names),
    me: me ? resolve<PersonalEdition>(me, names) : null,
  };
}

/** Joueurs d'exemple d'une nuit, un par scénario (pour les aperçus). */
export function sampleProfiles(nightId: string = SAMPLE_NIGHTS[0]): { userId: string; scenario: string }[] {
  const { personals } = templateEdition(sampleInput(nightId), "sample-competition");
  const seen = new Set<string>();
  return personals.filter((p) => !seen.has(p.scenario) && seen.add(p.scenario)).map((p) => ({ userId: p.userId, scenario: p.scenario }));
}
