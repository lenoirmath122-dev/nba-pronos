// Ordre des séries d'un bracket SANS conférence (NBA Cup), aligné sur l'arbre
// (06/12/2026, bug signalé : « l'affichage du bracket se mélange »). Avant,
// la Cup triait chaque tour par coup d'envoi : deux quarts qui alimentent la
// même demie pouvaient se retrouver séparés, et les traits de
// TreeConnectors.tsx se croisaient. Ici, l'ordre vient des liens réels
// `next_series_id` / `next_series_slot` : on part de la finale et on range
// chaque tour précédent sous la position de sa série suivante (slot 1 puis
// slot 2). `slot_index` ne sert qu'à départager (série sans lien).
//
// Pur et sans dépendance : partagé par lib/queries/bracket.ts (écran
// partagé) et lib/queries/bracket-fill.ts (remplissage).

export type TreeOrderRow = {
  id: string;
  slot_index: number;
  next_series_id: string | null;
  next_series_slot: number | null;
};

/** `roundsInOrder` : séries groupées par tour, du 1er tour à la finale.
 *  Renvoie les mêmes groupes, chacun trié dans l'ordre de l'arbre. */
export function sortRoundsByTree<T extends TreeOrderRow>(roundsInOrder: T[][]): T[][] {
  const positionById = new Map<string, number>();
  const sorted: T[][] = new Array(roundsInOrder.length);

  for (let r = roundsInOrder.length - 1; r >= 0; r--) {
    const round = [...roundsInOrder[r]].sort(
      (a, b) =>
        parentPosition(positionById, a) - parentPosition(positionById, b) ||
        (a.next_series_slot ?? 3) - (b.next_series_slot ?? 3) ||
        a.slot_index - b.slot_index
    );
    round.forEach((row, index) => positionById.set(row.id, index));
    sorted[r] = round;
  }

  return sorted;
}

function parentPosition(positionById: Map<string, number>, row: TreeOrderRow): number {
  if (row.next_series_id === null) return 0;
  return positionById.get(row.next_series_id) ?? Number.POSITIVE_INFINITY;
}
