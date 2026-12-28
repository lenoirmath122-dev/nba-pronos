"use client";

import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus } from "lucide-react";
import { Backdrop } from "@/components/ui/Backdrop";
import { FocusTrap } from "@/components/ui/FocusTrap";
import { removeShowcaseBadgeAction, setShowcaseBadgeAction } from "@/lib/actions/profile";
import { BadgeEmblem } from "@/components/badges/BadgeEmblem";
import type { BadgeDisplay } from "@/lib/queries/badges";
import styles from "./ShowcaseEditor.module.css";

// Vitrine de l'en-tête de « Mon profil » : 3 emplacements. Un emplacement
// libre (« + ») ou occupé ouvre une fenêtre qui liste les badges débloqués et
// permet d'en choisir un directement, sans passer par l'onglet Badges. Dès
// l'appui, tout est bloqué : la liste se réordonne après l'enregistrement, un
// second appui au même endroit choisirait un autre badge.
const SLOTS = 3;

type Props = {
  /** Badges épinglés, dans l'ordre des emplacements. */
  pinned: BadgeDisplay[];
  /** Badges débloqués, épinglés ou non. */
  unlocked: BadgeDisplay[];
};

export function ShowcaseEditor({ pinned, unlocked }: Props) {
  const [slot, setSlot] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  // Verrou immédiat : deux appuis dans le même rendu ne partent qu'une fois.
  const lock = useRef(false);
  const close = useCallback(() => {
    setSlot(null);
    setError(null);
  }, []);

  async function save(action: () => Promise<{ success: boolean; error?: string }>, done: string) {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await action();
      if (result.success) {
        setStatus(done);
        close();
      } else {
        setError(result.error ?? "Erreur inattendue, réessaie.");
      }
    } catch {
      setError("Enregistrement impossible, réessaie.");
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  const pinnedIds = new Set(pinned.map((badge) => badge.id));
  const current = slot !== null ? (pinned[slot] ?? null) : null;
  const choices = unlocked.filter((badge) => !pinnedIds.has(badge.id));

  return (
    <>
      <h2 className={styles.heading}>Mes badges en vitrine</h2>
      <p className={styles.intro}>Touche une case pour choisir le badge à montrer.</p>
      <ul className={styles.slots} aria-label="Vitrine">
        {Array.from({ length: SLOTS }, (_, index) => {
          const badge = pinned[index] ?? null;
          return (
            <li key={index}>
              <button
                type="button"
                className={badge ? styles.slot : styles.slotEmpty}
                aria-label={
                  badge
                    ? `${badge.label}, changer l’emplacement ${index + 1}`
                    : `Emplacement libre ${index + 1}, choisir un badge`
                }
                aria-haspopup="dialog"
                onClick={() => {
                  setStatus("");
                  setSlot(index);
                }}
              >
                {badge ? (
                  <>
                    <BadgeEmblem badge={badge} size="md" />
                    <span className={styles.slotName}>{badge.label}</span>
                  </>
                ) : (
                  <>
                    <Plus aria-hidden="true" className={styles.plus} />
                    <span className={styles.slotHint}>Libre</span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <p role="status" className={styles.saved}>
        {status}
      </p>

      {slot !== null &&
        createPortal(
          <Backdrop className={styles.backdrop} onClose={close}>
            <FocusTrap
              className={styles.dialog}
              role="dialog"
              aria-modal="true"
              aria-label={`Vitrine, emplacement ${slot + 1}`}
              onClose={close}
            >
              <div className={styles.head}>
                <h2 className={styles.title}>Emplacement {slot + 1}</h2>
                <button type="button" className={styles.close} aria-label="Fermer" onClick={close}>
                  ✕
                </button>
              </div>

              {saving && (
                <p role="status" className={styles.saving}>
                  Enregistrement…
                </p>
              )}
              {error && (
                <p role="alert" className={styles.error}>
                  {error}
                </p>
              )}

              {current && (
                <div className={styles.currentRow}>
                  <BadgeEmblem badge={current} size="sm" />
                  <span className={styles.name}>{current.label}</span>
                  <button
                    type="button"
                    className={styles.remove}
                    disabled={saving}
                    onClick={() => void save(() => removeShowcaseBadgeAction(current.id), "Badge retiré de ta vitrine")}
                  >
                    Retirer
                  </button>
                </div>
              )}

              {choices.length === 0 ? (
                <p className={styles.empty}>Aucun autre badge débloqué pour l&rsquo;instant.</p>
              ) : (
                <ul className={styles.list}>
                  {choices.map((badge) => (
                    <li key={badge.id}>
                      <button
                        type="button"
                        className={styles.choice}
                        disabled={saving}
                        onClick={() => void save(() => setShowcaseBadgeAction(badge.id, slot), "Badge ajouté à ta vitrine")}
                      >
                        <BadgeEmblem badge={badge} size="sm" />
                        <span className={styles.choiceText}>
                          <span className={styles.name}>{badge.label}</span>
                          <span className={styles.desc}>{badge.description}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </FocusTrap>
          </Backdrop>,
          document.body
        )}
    </>
  );
}
