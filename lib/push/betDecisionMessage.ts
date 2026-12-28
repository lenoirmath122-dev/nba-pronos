// Texte du push « ton prono perso a été traité par l'équipe ». Pur : testé seul.

export type BetDecision = "VALIDATED" | "REVALUED" | "REJECTED";

const MAX_STATEMENT = 80;

function shorten(text: string): string {
  const clean = text.trim();
  return clean.length > MAX_STATEMENT ? `${clean.slice(0, MAX_STATEMENT - 1).trimEnd()}…` : clean;
}

const points = (value: number) => `${value} pt${value > 1 ? "s" : ""}`;

export function betDecisionMessage(input: {
  decision: BetDecision;
  description: string;
  points: number | null;
  refusalReason: string | null;
  /** Le joueur peut encore utiliser sa modification unique. */
  canReopen: boolean;
}): { title: string; body: string } {
  const statement = `« ${shorten(input.description)} »`;
  if (input.decision === "REJECTED") {
    const reason = input.refusalReason?.trim();
    return { title: "Prono perso refusé", body: reason ? `${statement} : ${reason}` : statement };
  }

  const value = input.points === null ? null : points(input.points);
  const title =
    value === null
      ? "Prono perso validé"
      : input.decision === "REVALUED"
        ? `Ton prono perso vaut maintenant ${value}`
        : `Ton prono perso vaut ${value}`;
  return {
    title,
    body: input.canReopen ? `${statement} Modifiable une fois jusqu'au coup d'envoi.` : statement,
  };
}
