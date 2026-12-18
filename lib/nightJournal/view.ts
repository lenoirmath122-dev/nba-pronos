// Journal de la nuit — de la réponse brute de la RPC current_night_journal à la
// vue envoyée au navigateur : jetons {{u:id}} résolus ICI (côté serveur), pseudos
// jamais envoyés pour un compte supprimé ou un refus d'être cité. Pur, sans base.

import { detokenize, type TokenUserInfo } from "@/lib/weeklyPopup/tokens";
import type { JournalEditionContent, NightJournalView, PersonalEdition } from "./content";

/** Réponse de la RPC (migration 20261223100000). */
export type CurrentNightJournalRaw = {
  editionId: string;
  version: number;
  publishedAt: string;
  autoShow: boolean;
  content: JournalEditionContent;
  me: PersonalEdition | null;
  /** uuid -> pseudo, sans supprimés ni refus d'être cité (sauf soi-même). */
  names: Record<string, string>;
  /** uuid des joueurs ayant refusé d'être cités. */
  discreet: string[];
};

export type NightJournalPayloadData = { view: NightJournalView; names: Record<string, string> };

function resolveDeep<T>(value: T, users: ReadonlyMap<string, TokenUserInfo>): T {
  return JSON.parse(JSON.stringify(value), (_k, v) => (typeof v === "string" ? detokenize(v, users) : v)) as T;
}

/** Jeton absent des deux listes = compte supprimé (« un ancien joueur »). */
export function toNightJournalPayload(raw: CurrentNightJournalRaw): NightJournalPayloadData {
  const users = new Map<string, TokenUserInfo>();
  for (const [id, pseudo] of Object.entries(raw.names ?? {})) users.set(id.toLowerCase(), { pseudo, popupMentionsOptOut: false });
  for (const id of raw.discreet ?? []) users.set(id.toLowerCase(), { pseudo: "", popupMentionsOptOut: true });
  return {
    view: {
      editionId: raw.editionId,
      version: raw.version,
      publishedAt: raw.publishedAt,
      autoShow: raw.autoShow,
      content: resolveDeep(raw.content, users),
      me: raw.me ? resolveDeep(raw.me, users) : null,
    },
    names: { ...(raw.names ?? {}) },
  };
}
