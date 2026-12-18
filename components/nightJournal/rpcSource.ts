import { getMyNightJournal, markNightJournalSeen } from "@/lib/actions/night-journal";
import type { NightJournalSource } from "./types";

/** Source de production : la RPC `current_night_journal` via une action serveur. */
export const rpcSource: NightJournalSource = {
  async load() {
    return getMyNightJournal();
  },
  async markSeen(view, source = "auto") {
    await markNightJournalSeen(view.editionId, source);
  },
};
