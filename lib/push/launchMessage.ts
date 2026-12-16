import type { PushPayload } from "@/lib/push/send";

// Textes du rappel de lancement de la Christmas Cup (envoi unique du 17/12/2026,
// 9h Paris). Module pur. Vocabulaire « pronos », jamais « paris » (les e-mails de
// jeu n'emploient pas ce mot, cf. footer.test.ts).

export type LaunchMatch = { home: string; away: string; /** « 1h ». */ kickoff: string };

export function composeLaunchPush(match: LaunchMatch): PushPayload {
  return {
    title: "La Christmas Cup commence ce soir 🎄🏀",
    body: `${match.home} - ${match.away} à ${match.kickoff} cette nuit. Il est encore temps de faire tes pronos !`,
    url: "/play",
  };
}
