// Brouillons en cours d'écriture, toutes cartes confondues : « Tout valider »
// les attend pour ne pas figer une valeur périmée.

type Flush = () => Promise<boolean>;

const flushers = new Set<Flush>();
let lastAutoSaveAt = 0;

export function registerDraftFlush(flush: Flush): () => void {
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
  };
}

export async function flushAllDrafts(): Promise<boolean> {
  const results = await Promise.all([...flushers].map((flush) => flush()));
  return results.every(Boolean);
}

export function noteAutoSave(): void {
  lastAutoSaveAt = Date.now();
}

/** Un brouillon vient d'être enregistré tout seul (le joueur est sur une carte). */
export function autoSavedRecently(): boolean {
  return Date.now() - lastAutoSaveAt < 3000;
}
