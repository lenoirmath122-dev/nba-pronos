// Accusés de lecture des messages privés (chantier CHANTIER_ACCUSES_LECTURE_MP.md).
// Calcul pur : la coche n'existe que dans un fil DIRECT, sous les messages
// « de mon côté » (les miens ; pour un admin, aussi ceux des autres admins,
// la boîte étant partagée). Grise = enregistré, bleue = l'autre côté a lu.

export type ReadReceipt = "sent" | "read";

export type ReceiptInput = {
  /** Fil privé (scope DIRECT) ? Sinon jamais de coche. */
  isDirect: boolean;
  /** Auteur du message = utilisateur courant. */
  isOwn: boolean;
  /** Utilisateur courant admin ET auteur du message admin (boîte partagée). */
  isTeamMessage: boolean;
  createdAt: string;
  /** Dernier « lu » de l'autre côté (ISO), null si jamais lu / inconnu. */
  peerReadAt: string | null;
};

export function readReceiptFor({ isDirect, isOwn, isTeamMessage, createdAt, peerReadAt }: ReceiptInput): ReadReceipt | null {
  if (!isDirect || !(isOwn || isTeamMessage)) return null;
  if (peerReadAt && Date.parse(peerReadAt) >= Date.parse(createdAt)) return "read";
  return "sent";
}

/** Garde le repère le plus récent (un « lu » ne recule jamais). */
export function laterReadAt(current: string | null, next: string | null): string | null {
  if (!next) return current;
  if (!current) return next;
  return Date.parse(next) > Date.parse(current) ? next : current;
}
