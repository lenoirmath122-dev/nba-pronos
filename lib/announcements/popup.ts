// Règle d'affichage de la popup d'annonce d'une compétition. Module pur.
import type { CompetitionType } from "@/lib/competitions/types";
import { parisDateKey } from "@/lib/dates/paris";
import { isBracketType, type AnnouncementLink, type PopupAnnouncement } from "./content";

export type AnnouncementPopupState = {
  competitionId: string;
  audience: "user" | "guest";
  title: string;
  body: string;
  button: string;
  href: AnnouncementLink;
  /** Échéance du bracket (NBA Cup, Playoffs), pour arrêter la popup à l'heure. */
  deadline: string | null;
  bracket: boolean;
};

export function resolveAnnouncementPopup(input: {
  competition: { id: string; type: CompetitionType; endsOn: string | null };
  popup: PopupAnnouncement | undefined;
  /** Échéance connue du bracket, sinon null. */
  bracketDeadline: string | null;
  /** null = visiteur. */
  filled: number | null;
  /** Nombre de séries du bracket. */
  total: number;
  nowMs: number;
}): AnnouncementPopupState | null {
  const { competition, popup, filled, total, nowMs } = input;
  if (!popup?.enabled) return null;
  const today = parisDateKey(nowMs);
  if (popup.startsOn && today < popup.startsOn) return null;
  if (popup.endsOn && today > popup.endsOn) return null;

  const bracket = isBracketType(competition.type);
  const deadline = bracket ? input.bracketDeadline : null;
  if (deadline && Date.parse(deadline) <= nowMs) return null;
  // Sans date de fin ni échéance : la popup s'arrête avec la compétition.
  if (!popup.endsOn && !deadline && competition.endsOn && today > competition.endsOn) return null;
  // Bracket complet : plus rien à demander.
  if (bracket && filled !== null && total > 0 && filled >= total) return null;

  return {
    competitionId: competition.id,
    audience: filled === null ? "guest" : "user",
    title: popup.title,
    body: popup.body,
    button: popup.button,
    href: popup.href,
    deadline,
    bracket,
  };
}
