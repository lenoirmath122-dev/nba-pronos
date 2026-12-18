// Interrupteur du Journal de la nuit côté joueur (garde de la RPC et de la
// popup). Désactivé par défaut : tant qu'il n'est pas à « 1 », aucune édition
// n'est lue ni affichée, même publiée. La génération nocturne a sa propre
// garde par compétition (`competitions.night_journal`).
export function isNightJournalEnabled(): boolean {
  return process.env.NIGHT_JOURNAL_ENABLED === "1";
}
