import type { NightJournalSource } from "./types";

/**
 * Source d'exemple (nuits réelles anonymisées) : en attendant la RPC
 * `current_night_journal` du Lot 1c. Chargée à la demande pour ne pas alourdir
 * le bundle des joueurs tant que le Journal est désactivé.
 */
export const sampleSource: NightJournalSource = {
  async load() {
    const m = await import("@/lib/nightJournal/sampleView");
    const night = m.SAMPLE_NIGHTS[0];
    const profile = m.sampleProfiles(night)[0];
    const view = m.sampleNightJournalView(night, profile?.userId ?? null);
    const names = Object.fromEntries(m.sampleInput(night).players.map((p) => [p.id, p.label]));
    return { view, names };
  },
};
