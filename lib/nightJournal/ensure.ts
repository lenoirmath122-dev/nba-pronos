import "server-only";
import { after } from "next/server";
import { parisDateKey } from "@/lib/dates/paris";
import { recapBoundaryIso, recapSendIso } from "@/lib/recaps/period";
import { generateNightJournal, type GenerateResult } from "./generate";

// Journal de la nuit : déclenchement par le cron /api/recaps. Aucune heure en
// dur : la génération démarre à RECAP_SEND_HOUR (lib/recaps/period.ts), l'heure
// du push du matin, et suit donc toute future décision de la décaler. Le travail
// part dans `after()` (après la réponse, dans le budget maxDuration de la route),
// comme la popup hebdo. `recap_enabled` ne gouverne que la notification : le
// Journal est généré pour tous, que le push soit actif ou non.

export type EnsureNightJournalResult =
  | { action: "scheduled"; recapDate: string }
  | { action: "none"; recapDate: string; reason: string };

export type EnsureNightJournalDeps = {
  /** Défaut : `after` de next/server (hors requête, il lève : injecter en test). */
  schedule?: (task: () => Promise<void>) => void;
  generate?: typeof generateNightJournal;
};

export function ensureNightJournal(nowMs: number, options: { force?: boolean; deps?: EnsureNightJournalDeps } = {}): EnsureNightJournalResult {
  const recapDate = parisDateKey(nowMs);
  if (!options.force && nowMs < Date.parse(recapSendIso(recapDate))) {
    return { action: "none", recapDate, reason: "avant l'heure d'envoi du récap" };
  }
  // Même un lancement forcé attend la fin de la fenêtre de la nuit (10h) : avant,
  // des matchs peuvent être en cours et l'édition naîtrait bloquée.
  if (nowMs < Date.parse(recapBoundaryIso(recapDate))) {
    return { action: "none", recapDate, reason: "la nuit n'est pas terminée (avant 10h Paris)" };
  }
  const schedule = options.deps?.schedule ?? ((task: () => Promise<void>) => after(task));
  const generate = options.deps?.generate ?? generateNightJournal;
  schedule(async () => {
    let result: GenerateResult;
    try {
      result = await generate(recapDate, nowMs);
    } catch (error) {
      result = { action: "failed", recapDate, reason: error instanceof Error ? error.message : "erreur inconnue" };
    }
    // Journal d'exploitation Vercel : jamais de pseudo ni de contenu, seulement l'issue.
    if (result.action === "failed") console.error(`[night-journal] ${recapDate} : ${result.reason}`);
    else console.log(`[night-journal] ${recapDate} : ${result.action}${result.action === "skipped" ? ` (${result.reason})` : ` ${result.status} v${result.version}`}`);
  });
  return { action: "scheduled", recapDate };
}
