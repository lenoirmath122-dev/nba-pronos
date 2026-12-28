import type { DraftPayload } from "./schema";

type LoadResult =
  | { success: true; payload: DraftPayload; message?: string }
  | { success: false; error: string };

/** Charge tous les jours demandés, lot par lot (le serveur en limite le nombre
 *  par appel). S'arrête au premier lot qui n'avance pas ou s'interrompt (quota,
 *  calendrier injoignable) : ce qui est déjà chargé est gardé. */
export async function loadAllDays<R extends LoadResult>(
  days: string[],
  batchSize: number,
  load: (days: string[]) => Promise<R>,
  onBatch: (result: R, progress: { done: number; total: number }) => void,
): Promise<void> {
  let remaining = days;
  while (remaining.length > 0) {
    const batch = remaining.slice(0, batchSize);
    const result = await load(batch);
    if (!result.success) {
      onBatch(result, { done: days.length - remaining.length, total: days.length });
      return;
    }
    const { calendarDays } = result.payload;
    const interrupted = batch.some((day) => !calendarDays[day]);
    remaining = remaining.filter((day) => !calendarDays[day]);
    onBatch(result, { done: days.length - remaining.length, total: days.length });
    if (interrupted) return;
  }
}
