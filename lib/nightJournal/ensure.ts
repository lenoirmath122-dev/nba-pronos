import "server-only";
import { after } from "next/server";
import { parisDateKey } from "@/lib/dates/paris";
import { recapBoundaryIso, recapSendIso } from "@/lib/recaps/period";
import { alertAdminsAboutEdition } from "./alert";
import { generateNightJournal, type GenerateResult } from "./generate";

// Journal de la nuit : déclenchement par le cron /api/recaps, à chaque passage.
// Aucune heure en dur : tout part de RECAP_SEND_HOUR (heure du push, lib/recaps/period.ts)
// et de la fin de la nuit (RECAP_HOUR, 10h), donc suit toute décision de les décaler.
//
// SÉQUENCEMENT (Lot 4). Le récap doit pouvoir pointer vers une édition prête, sans
// jamais attendre l'IA au-delà d'un budget borné :
//  - entre la fin de la nuit et l'heure d'envoi (passage « pré » : 9h UTC en hiver,
//    8h UTC en été avec les crons Vercel de vercel.json, 8h/9h/10h/11h UTC) : la
//    génération part dans after(), sans bloquer ; l'édition est prête quand le
//    passage d'envoi arrive une heure plus tard ;
//  - à l'heure d'envoi et après (passage « envoi ») : si l'édition n'existe pas
//    (pas de passage pré : RECAP_SEND_HOUR ramené à 10h, cron manqué, génération
//    en échec) ou est bloquée pour une raison transitoire (résultats pas finis de
//    calculer à 10h), la génération est attendue SYNCHRONE mais bornée par
//    JOURNAL_WAIT_MS. Passé ce délai, le récap part sans lien Journal ; le travail
//    continue dans after() (budget maxDuration de la route) et le Journal s'affichera
//    quand même dans l'appli.
// `recap_enabled` ne gouverne que la notification : le Journal est généré pour tous.

/** Attente maximale de la génération avant l'envoi : ≈ 1 appel ligue + « Ma nuit » (4 × 45 s au pire), le reste du budget de 300 s revient aux envois. */
export const JOURNAL_WAIT_MS = 120_000;

export type EnsureNightJournalResult =
  | { action: "none"; recapDate: string; reason: string }
  /** Passage avant l'envoi : génération lancée dans after(). */
  | { action: "scheduled"; recapDate: string }
  /** Passage d'envoi : génération terminée (ou ignorée) avant le récap. */
  | { action: "ready"; recapDate: string; result: GenerateResult; alerted: boolean }
  /** Passage d'envoi : génération trop lente, le récap part sans lien ; elle continue dans after(). */
  | { action: "late"; recapDate: string };

export type EnsureNightJournalDeps = {
  /** Défaut : `after` de next/server (hors requête, il lève : injecter en test). */
  schedule?: (task: () => Promise<void>) => void;
  generate?: typeof generateNightJournal;
  alert?: typeof alertAdminsAboutEdition;
  waitMs?: number;
};

const log = (recapDate: string, result: GenerateResult) => {
  // Journal d'exploitation Vercel : jamais de pseudo ni de contenu, seulement l'issue.
  if (result.action === "failed") console.error(`[night-journal] ${recapDate} : ${result.reason}`);
  else console.log(`[night-journal] ${recapDate} : ${result.action}${result.action === "skipped" ? ` (${result.reason})` : ` ${result.status} v${result.version}`}`);
};

export async function ensureNightJournal(
  nowMs: number,
  options: { force?: boolean; deps?: EnsureNightJournalDeps } = {},
): Promise<EnsureNightJournalResult> {
  const recapDate = parisDateKey(nowMs);
  try {
    // Même un lancement forcé attend la fin de la fenêtre de la nuit (10h) : avant,
    // des matchs peuvent être en cours et l'édition naîtrait bloquée.
    if (nowMs < Date.parse(recapBoundaryIso(recapDate))) {
      return { action: "none", recapDate, reason: "la nuit n'est pas terminée (avant 10h Paris)" };
    }
    const sendPhase = options.force === true || nowMs >= Date.parse(recapSendIso(recapDate));
    const schedule = options.deps?.schedule ?? ((task: () => Promise<void>) => after(task));
    const generate = options.deps?.generate ?? generateNightJournal;
    const alert = options.deps?.alert ?? alertAdminsAboutEdition;

    // Un seul chemin de génération : ne lève jamais, journalise, et (passage d'envoi)
    // alerte les admins si l'édition n'est pas publiable.
    const job = async (): Promise<{ result: GenerateResult; alerted: boolean }> => {
      let result: GenerateResult;
      try {
        result = await generate(recapDate, nowMs, { retryBlocked: true });
      } catch (error) {
        result = { action: "failed", recapDate, reason: error instanceof Error ? error.message : "erreur inconnue" };
      }
      log(recapDate, result);
      let alerted = false;
      if (sendPhase) {
        const a = await alert(recapDate, nowMs, { generationFailed: result.action === "failed" });
        alerted = a.sent;
      }
      return { result, alerted };
    };

    if (!sendPhase) {
      schedule(async () => {
        await job();
      });
      return { action: "scheduled", recapDate };
    }

    const running = job();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), options.deps?.waitMs ?? JOURNAL_WAIT_MS);
    });
    const winner = await Promise.race([running, timeout]);
    clearTimeout(timer);
    if (winner === "late") {
      schedule(async () => {
        await running;
      });
      return { action: "late", recapDate };
    }
    return { action: "ready", recapDate, result: winner.result, alerted: winner.alerted };
  } catch (error) {
    return { action: "none", recapDate, reason: error instanceof Error ? error.message : "erreur inconnue" };
  }
}
