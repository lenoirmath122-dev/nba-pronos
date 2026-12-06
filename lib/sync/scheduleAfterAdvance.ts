import { runScheduleSync } from "@/lib/sync/runSchedule";

// Déclenchement immédiat de la synchro calendrier quand une qualification
// vient de compléter une série (ses deux équipes connues) : sans ça, le match
// du tour suivant n'apparaissait qu'au prochain passage du cron (constaté le
// 06/12/2026 : demies de NBA Cup invisibles près d'une journée). Si le
// calendrier source n'a pas encore les équipes, les crons prennent le relais.
// Ne fait jamais échouer l'appelant (saisie de résultat, synchro résultats).
export async function syncScheduleAfterAdvance(nextSeriesCompleted: boolean, trigger: string): Promise<void> {
  if (!nextSeriesCompleted) return;
  try {
    await runScheduleSync(new Date(), trigger);
  } catch (error) {
    console.error("syncScheduleAfterAdvance: synchro calendrier échouée", error);
  }
}
