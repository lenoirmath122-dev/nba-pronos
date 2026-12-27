import type { NightJournalView } from "@/lib/nightJournal/content";

/**
 * Pseudos par uuid de joueur, pour les listes qui ne portent qu'un `userId`
 * (podium, « tous les pronos »). Le contrat `NightJournalView` ne transporte pas
 * ces noms : la source de données (exemple aujourd'hui, RPC au Lot 1c) les fournit
 * à côté de la vue, déjà filtrés (compte supprimé, refus d'être cité).
 */
export type JournalNames = Readonly<Record<string, string>>;

export type NightJournalPayload = { view: NightJournalView; names: JournalNames };

/** Source des données du Journal : injectable (exemple maintenant, RPC au Lot 1c). */
export type NightJournalSource = {
  load(): Promise<NightJournalPayload | null>;
  /** Appelée à la fermeture (écriture de `night_journal_views`) ; `source` = « push » ou « email » quand l'ouverture vient d'une notification, « history » depuis le bouton « Revoir le Journal ». */
  markSeen?(view: NightJournalView, source?: "auto" | "push" | "email" | "history"): Promise<void>;
};

export const DISCREET_NAME = "un joueur discret";
export function nameOf(names: JournalNames, userId: string | null): string {
  if (!userId) return DISCREET_NAME;
  return names[userId] ?? DISCREET_NAME;
}

/**
 * Découpe un texte autour des mentions `@Pseudo` connues (le `@` est posé par le
 * serveur : un pseudo court comme « So » ne se confond pas avec un mot).
 */
export function splitMentions(text: string, names: JournalNames): { text: string; mention: boolean }[] {
  if (!text.includes("@")) return [{ text, mention: false }];
  const known = [...new Set(Object.values(names))].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!known.length) return [{ text, mention: false }];
  const escaped = known.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(@(?:${escaped.join("|")}))(?![\\p{L}\\p{N}\\p{M}_-])`, "u");
  return text
    .split(re)
    .map((part, i) => ({ text: part, mention: i % 2 === 1 }))
    .filter((p) => p.text !== "");
}

export function paragraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}
