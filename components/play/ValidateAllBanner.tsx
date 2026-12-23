"use client";

import { useLayoutEffect, useRef, useState, useTransition, type MouseEvent } from "react";
import { autoSavedRecently, flushAllDrafts } from "@/lib/play/pendingDrafts";
import { validateAllCompleteMatchPredictions } from "@/lib/actions/matches";
import { FocusTrap } from "@/components/ui/FocusTrap";
import { Backdrop } from "@/components/ui/Backdrop";
import { Spinner } from "@/components/ui/Spinner";
import { useValidatedDialog } from "@/components/ui/ValidatedDialog";
import styles from "./ValidateAllBanner.module.css";
import { requestBadgeCheck } from "@/lib/badges/checkRequest";

// Bandeau « Tout valider » (§9) — feuille client n°3/3 : porte le dialogue de
// confirmation (état local, la page qui l'appelle reste serveur). N'apparaît
// (rendu par la page) que s'il existe au moins un brouillon COMPLET
// (readyCount > 0) ; ne compte QUE les "prêt", jamais les incomplets ni les
// déjà validés. La confirmation liste les matchs concernés et rappelle
// l'irréversibilité, affichée AVANT l'appel (l'action elle-même ne confirme
// rien, T6b §3.1).
type ReadyMatch = { matchId: string; label: string; recap: string };

type ValidateAllBannerProps = { readyMatches: ReadyMatch[] };

export function ValidateAllBanner({ readyMatches }: ValidateAllBannerProps) {
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const showValidated = useValidatedDialog();

  // Confirmation (p3-5, popup depuis le 04/10/2026) : ce bandeau disparaît
  // avec le dernier prono validé (plus aucun "prêt"), la popup vit dans la
  // coquille et lui survit. Ne liste que les matchs réellement validés.
  // Apparu pendant une saisie (brouillon automatique) : sans ancrage de
  // défilement (Safari, ou haut de page), la carte descendrait sous le doigt.
  const bannerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const banner = bannerRef.current;
    if (!banner?.parentElement || !autoSavedRecently()) return;
    if (window.scrollY > 0 && window.CSS?.supports?.("overflow-anchor", "auto")) return;
    window.scrollBy(0, banner.offsetHeight + parseFloat(getComputedStyle(banner.parentElement).rowGap || "0"));
  }, []);

  // La liste confirmée doit être celle de la base : on écrit d'abord les
  // brouillons en attente.
  function openConfirm() {
    startTransition(async () => {
      if (await flushAllDrafts()) setIsConfirmOpen(true);
    });
  }

  function handleConfirm() {
    startTransition(async () => {
      if (!(await flushAllDrafts())) {
        setIsConfirmOpen(false);
        return;
      }
      const { validatedMatchIds } = await validateAllCompleteMatchPredictions();
      setIsConfirmOpen(false);
      const n = validatedMatchIds.length;
      if (n === 0) return;
      requestBadgeCheck();
      showValidated({
        title: n > 1 ? `${n} pronos validés` : "Prono validé",
        items: readyMatches.filter((m) => validatedMatchIds.includes(m.matchId)).map((m) => m.recap),
      });
    });
  }

  const count = readyMatches.length;
  const firstCardId = `match-${readyMatches[0]?.matchId}`;

  // Défilement doux vers la carte ; sans JS, le lien ancre suffit.
  function scrollToCard(event: MouseEvent<HTMLAnchorElement>) {
    const card = document.getElementById(firstCardId);
    if (!card) return;
    event.preventDefault();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
  }

  return (
    <div ref={bannerRef} className={styles.banner}>
      <p className={styles.text}>
        <a className={styles.cardLink} href={`#${firstCardId}`} onClick={scrollToCard}>
          {count} prono{count > 1 ? "s" : ""} prêt{count > 1 ? "s" : ""} à valider
        </a>
      </p>
      <button type="button" className={styles.cta} onClick={openConfirm} disabled={isPending}>
        Tout valider
      </button>

      {isConfirmOpen && (
        <Backdrop className={styles.backdrop} onClose={() => setIsConfirmOpen(false)}>
          <FocusTrap
            className={styles.dialog}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="validate-all-title"
            onClose={() => setIsConfirmOpen(false)}
          >
            <p id="validate-all-title" className={styles.dialogTitle}>
              Valider {count} prono{count > 1 ? "s" : ""} ?
            </p>
            <ul className={styles.matchList}>
              {readyMatches.map((m) => (
                <li key={m.matchId}>{m.label}</li>
              ))}
            </ul>
            <p className={styles.dialogWarning}>
              Une fois validés, ces pronos ne sont plus modifiables — et tu verras (comme les autres joueurs) les
              pronos déjà déposés sur ces matchs.
            </p>
            <div className={styles.dialogActions}>
              <button
                type="button"
                className={styles.dialogCancel}
                onClick={() => setIsConfirmOpen(false)}
                disabled={isPending}
              >
                Annuler
              </button>
              <button type="button" className={styles.dialogConfirm} onClick={handleConfirm} disabled={isPending}>
                {isPending ? (
                  <span className={styles.pendingLabel}>
                    <Spinner size="sm" />
                    Validation…
                  </span>
                ) : (
                  "Confirmer"
                )}
              </button>
            </div>
          </FocusTrap>
        </Backdrop>
      )}
    </div>
  );
}
