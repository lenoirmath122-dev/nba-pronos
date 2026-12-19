// Journal de la nuit — pré-remplissage de l'envoi admin « Renvoyer la notification ».
// Module PUR : aucune lecture de base, aucun envoi. Le titre et le lien sont ceux
// du push du matin (`notifyText.ts`), le corps est le titre de l'article de la ligue
// avec la même règle que `notice.ts` (jetons résolus, `@` retirés, joueurs discrets masqués).

import { detokenize, type TokenUserInfo } from "@/lib/weeklyPopup/tokens";
import { JOURNAL_PUSH_TITLE, journalHeadline, journalPath } from "../notifyText";

export type ResendPrefill = {
  title: string;
  body: string;
  /** Lien interne, déjà au format accepté par `normalizeInternalUrl`. */
  url: string;
};

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function buildResendPrefill(rawLeagueTitle: string, users: ReadonlyMap<string, TokenUserInfo>): ResendPrefill {
  const plain = detokenize(rawLeagueTitle, users).replace(/@/g, "").replace(UUID_RE, "").replace(/\s+/g, " ").trim();
  return { title: JOURNAL_PUSH_TITLE, body: journalHeadline(null, plain), url: journalPath("push") };
}

/** Le renvoi n'a de sens que pour une édition PUBLISHED non expirée. */
export function canResendNotification(status: string, expiresAt: string | null, nowMs: number): boolean {
  if (status !== "PUBLISHED") return false;
  return expiresAt === null || Date.parse(expiresAt) > nowMs;
}

/** Adresse de l'envoi admin ouvert sur cette édition. */
export function resendHref(editionId: string): string {
  return `/admin/notifications?journal=${encodeURIComponent(editionId)}`;
}
