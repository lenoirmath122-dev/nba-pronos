import { formatMultiplier } from "@/lib/scoring/xmasCombo";
import type { XmasComboView } from "@/lib/queries/competitionBonus";
import styles from "./XmasComboLine.module.css";

// Ligne « Combo de Noël » (Christmas Cup) : « x1,5 → +12 pts ». Affichée sur
// Résultats et dans le récap du 26/12. Composant serveur, sans état.

export function xmasComboText(combo: Pick<XmasComboView, "multiplier" | "points">): string {
  return `${formatMultiplier(combo.multiplier)} → +${combo.points} pts`;
}

export function XmasComboLine({ combo, className }: { combo: XmasComboView; className?: string }) {
  const s = combo.goodWinners > 1 ? "s" : "";
  return (
    <p className={className ?? styles.line}>
      <strong><span aria-hidden="true">🎄</span> Combo de Noël</strong> · {xmasComboText(combo)}{" "}
      <span className={styles.detail}>
        ({combo.goodWinners} bon{s} vainqueur{s} le 25/12 : {combo.basePoints} pts × {formatMultiplier(combo.multiplier)})
      </span>
    </p>
  );
}
