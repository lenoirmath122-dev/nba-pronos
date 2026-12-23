// Enregistrement automatique du brouillon (chantier habillage, lot 2) : les
// écritures partent une par une et la dernière valeur gagne. Logique sortie du
// hook pour être testée sans DOM.

export type DraftValue = { winner: string | null; margin: number | null };

export type DraftStatus = "idle" | "saving" | "saved" | "error";

type DraftQueueOptions = {
  initial: DraftValue;
  save: (value: DraftValue) => Promise<{ success: true } | { success: false; error: string }>;
  onStatus: (status: DraftStatus, error: string | null) => void;
};

const same = (a: DraftValue, b: DraftValue) => a.winner === b.winner && a.margin === b.margin;

export function createDraftQueue({ initial, save, onStatus }: DraftQueueOptions) {
  let latest = initial;
  let saved = initial;
  let running: Promise<boolean> | null = null;

  async function drain(): Promise<boolean> {
    while (!same(latest, saved)) {
      const value = latest;
      onStatus("saving", null);
      const result = await save(value);
      if (!result.success) {
        // Une valeur plus récente attend : elle aura sa propre tentative.
        if (!same(latest, value)) continue;
        onStatus("error", result.error);
        return false;
      }
      saved = value;
    }
    onStatus("saved", null);
    return true;
  }

  return {
    set(value: DraftValue) {
      latest = value;
    },
    isDirty: () => !same(latest, saved),
    /** Écrit la dernière valeur ; vrai quand tout est enregistré. */
    flush(): Promise<boolean> {
      if (running) return running.then(() => this.flush());
      if (same(latest, saved)) return Promise.resolve(true);
      running = drain().finally(() => {
        running = null;
      });
      return running;
    },
  };
}
