// Interrupteur du Journal de la nuit côté joueur. Désactivé tant que le Lot 1c
// (RPC current_night_journal) n'est pas branché : l'activer fait afficher les
// éditions d'exemple, utile en local et en préproduction uniquement.
export function isNightJournalEnabled(): boolean {
  return process.env.NIGHT_JOURNAL_ENABLED === "1";
}
