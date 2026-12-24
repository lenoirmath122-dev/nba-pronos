"use client";

import {
  Component,
  useState,
  useTransition,
  type MouseEvent,
  type ReactNode,
} from "react";
import { flushAllDrafts } from "@/lib/play/pendingDrafts";
import { validateAllCompleteMatchPredictions } from "@/lib/actions/matches";
import { FocusTrap } from "@/components/ui/FocusTrap";
import { Backdrop } from "@/components/ui/Backdrop";
import { Spinner } from "@/components/ui/Spinner";
import { useValidatedDialog } from "@/components/ui/ValidatedDialog";
import styles from "./ValidateAllBanner.module.css";
import { requestBadgeCheck } from "@/lib/badges/checkRequest";

// Bandeau « Tout valider » (§9) — feuille client n°3/3 : porte le dialogue de
// confirmation (état local, la page qui l'appelle reste serveur). N'apparaît
// qu'à partir de 2 brouillons COMPLETS (avec un seul, le bouton de la carte
// suffit) ; ne compte QUE les "prêt", jamais les incomplets ni les déjà
// validés. La confirmation liste les matchs concernés et rappelle
// l'irréversibilité, affichée AVANT l'appel (l'action elle-même ne confirme
// rien, T6b §3.1).
export const BANNER_MIN_READY = 2;

type ReadyMatch = { matchId: string; recap: string };

type ValidateAllBannerProps = { readyMatches: ReadyMatch[] };

export function ValidateAllBanner({ readyMatches }: ValidateAllBannerProps) {
  const visible = readyMatches.length >= BANNER_MIN_READY;
  return <KeepTouchedCard visible={visible}>{visible && <Banner readyMatches={readyMatches} />}</KeepTouchedCard>;
}

// Le bandeau arrive (ou part) au-dessus des cartes pendant qu'on les touche :
// sans compensation, la carte glisse sous le doigt. getSnapshotBeforeUpdate est
// le seul moyen de la mesurer avant que la page change. Si le navigateur a déjà
// compensé (ancrage de défilement), l'écart mesuré est nul.
class KeepTouchedCard extends Component<{ visible: boolean; children: ReactNode }> {
  private touched: Element | null = null;

  private remember = (event: Event) => {
    this.touched = (event.target as Element).closest?.('[id^="match-"]') ?? this.touched;
  };

  componentDidMount() {
    document.addEventListener("pointerdown", this.remember, true);
  }

  componentWillUnmount() {
    document.removeEventListener("pointerdown", this.remember, true);
  }

  getSnapshotBeforeUpdate(previous: { visible: boolean }) {
    if (previous.visible === this.props.visible) return null;
    const card = this.touched?.isConnected
      ? this.touched
      : [...document.querySelectorAll('[id^="match-"]')].find((el) => el.getBoundingClientRect().bottom > 0);
    return card ? { card, top: card.getBoundingClientRect().top } : null;
  }

  componentDidUpdate(_props: unknown, _state: unknown, before?: { card: Element; top: number } | null) {
    if (!before?.card.isConnected) return;
    const delta = before.card.getBoundingClientRect().top - before.top;
    if (delta !== 0) window.scrollBy(0, delta);
  }

  render() {
    return this.props.children;
  }
}

function Banner({ readyMatches }: ValidateAllBannerProps) {
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const showValidated = useValidatedDialog();

  // Confirmation (p3-5, popup depuis le 04/10/2026) : ce bandeau disparaît
  // avec le dernier prono validé (plus aucun "prêt"), la popup vit dans la
  // coquille et lui survit. Ne liste que les matchs réellement validés.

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
    <div className={styles.banner}>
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
                <li key={m.matchId}>{m.recap}</li>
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
