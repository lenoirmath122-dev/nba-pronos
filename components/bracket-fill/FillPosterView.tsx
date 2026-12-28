"use client";

import { useLayoutEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { validateBracket } from "@/lib/actions/bracket-fill";
import type { BracketFillData, BracketFillSeries, BetSeriesFormat } from "@/lib/queries/bracket-fill";
import { buildMirroredPosterColumns, type PosterColumn } from "@/components/bracket/posterColumns";
import { TreeConnectors } from "@/components/bracket/TreeConnectors";
import { RuleHelpButton } from "@/components/regles/RuleHelpButton";
import { BracketBaremeContent } from "@/components/regles/BracketBaremeContent";
import { FillSeriesCard } from "./FillSeriesCard";
import { ResetBracketButton } from "./ResetBracketButton";
import { FocusTrap } from "@/components/ui/FocusTrap";
import { Backdrop } from "@/components/ui/Backdrop";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import styles from "./FillPosterView.module.css";
import { requestBadgeCheck } from "@/lib/badges/checkRequest";

// Mode principal du remplissage, TOUJOURS l'écran d'arrivée depuis le
// 17/08/2026 (16/08/2026 : demandé par l'utilisateur — « plus raccord avec
// ce qui se fait dans le monde du basket/NBA », même chantier que la
// consultation). Reprend la géométrie de poster ET les traits de connexion
// déjà généralisés (components/bracket/posterColumns.ts,
// TreeConnectors.tsx), mais avec des cartes INTERACTIVES (FillSeriesCard.tsx,
// formulaire de pick) plutôt que de simple lecture (NodeCard.tsx). Rendu par
// BracketFillView.tsx — seul rendu du remplissage depuis le 04/10/2026 (p3-4,
// vue en cartes retirée) ; « Quitter » ramène à l'onglet Jouer.
//
// Guidage automatique (choisi par l'utilisateur parmi 3 options — « poster
// comme mode principal, guidage conservé ») : scrolle vers la 1ère série
// SÉLECTIONNABLE pas encore pickée, au montage ET à chaque fois qu'elle
// change. Pas de pont client manuel pour recalculer après un pick :
// `saveBracketPick` (lib/actions/bracket-fill.ts) appelle déjà
// `revalidatePath("/play/bracket")`, qui rafraîchit `data` ici
// naturellement — le recalcul suit le flux normal des props.

type FillPosterViewProps = {
  data: BracketFillData;
  onExit: () => void;
  /** Visiteur sans compte (bracket NBA Cup en invité, 28/11/2026,
   *  CHANTIER_BRACKET_INVITE.md) : choix gardés dans le navigateur ; « Valider »
   *  ouvre la modale de compte au lieu de valider, pas de remise à zéro. */
  guest?: {
    onPick: (seriesId: string, winnerTeamId: string, scoreFormat: BetSeriesFormat | null) => void;
    onValidate: () => void;
  };
  /** Reprise en cours : arbre et validation bloqués, pour qu'un tap ne soit pas écrasé. */
  busy?: boolean;
  /** Bandeau au-dessus du bouton Valider (reprise après inscription). */
  notice?: ReactNode;
};

// Ordre de rendu du poster (Ouest haut→bas colonne par colonne, puis
// centre, puis Est) — gère naturellement la cascade : une série de tour 2+
// pas encore sélectionnable est simplement ignorée jusqu'à ce qu'elle le
// devienne (candidats connus via computeCandidateTeamIds côté serveur).
function findNextIncomplete(columns: PosterColumn<BracketFillSeries>[]): string | null {
  for (const column of columns) {
    for (const series of column.items) {
      if (series.isSelectable && series.myPick.winnerTeamId === null) {
        return series.seriesId;
      }
    }
  }
  return null;
}

export function FillPosterView({ data, onExit, guest, notice, busy = false }: FillPosterViewProps) {
  const [error, setError] = useState<string | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isPending, startTransition] = useTransition();
  const showToast = useToast();

  const hasConferences = data.rounds.some((round) => round.series.some((s) => s.conference !== null));
  const columns: PosterColumn<BracketFillSeries>[] = hasConferences
    ? buildMirroredPosterColumns(data.rounds.map((round) => ({ key: round.key, label: round.label, items: round.series })))
    : data.rounds.map((round) => ({ key: round.key, label: round.label, items: round.series, side: "west" as const }));

  const targetSeriesId = useMemo(() => findNextIncomplete(columns), [columns]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardRefsMap = useRef<Map<string, HTMLElement>>(new Map());
  function registerCard(seriesId: string, el: HTMLElement | null) {
    if (el) cardRefsMap.current.set(seriesId, el);
    else cardRefsMap.current.delete(seriesId);
  }
  // Libellés de tour, repositionnés par TreeConnectors.tsx une fois les
  // cartes alignées — même patron que registerCard ci-dessus (17/08/2026,
  // bug réel corrigé : un libellé pouvait finir affiché SOUS ou À TRAVERS
  // la 1re carte de sa propre colonne).
  const labelRefsMap = useRef<Map<string, HTMLElement>>(new Map());
  function registerLabel(columnKey: string, el: HTMLElement | null) {
    if (el) labelRefsMap.current.set(columnKey, el);
    else labelRefsMap.current.delete(columnKey);
  }

  // Guidage au chargement SEULEMENT (17/08/2026 — l'utilisateur a demandé
  // d'arrêter le saut automatique après chaque pick : « on le laisse là où
  // il était »). `targetSeriesId` continue d'être recalculé à chaque pick
  // (pour l'accent visuel .cardTarget ci-dessous), mais le scroll ne
  // s'exécute plus qu'une fois, au 1er rendu où une cible existe.
  const hasScrolledOnMountRef = useRef(false);
  useLayoutEffect(() => {
    if (hasScrolledOnMountRef.current) return;
    if (!targetSeriesId) return;
    hasScrolledOnMountRef.current = true;
    cardRefsMap.current.get(targetSeriesId)?.scrollIntoView({ block: "center", inline: "center" });
  }, [targetSeriesId]);

  function handleValidate() {
    setError(null);
    startTransition(async () => {
      const result = await validateBracket();
      setShowConfirm(false);
      if (result.success) {
        showToast("Bracket validé");
        requestBadgeCheck();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className={styles.overlay}>
      <div className={styles.header}>
        <button type="button" className={styles.close} onClick={onExit}>
          × Quitter
        </button>
        <div className={styles.headerTexts}>
          <div className={styles.titleLine}>
            <p className={styles.title}>Mon bracket</p>
            <RuleHelpButton title="Barème du bracket" label="Comment est noté le bracket">
              <BracketBaremeContent competitionType={data.competitionType} />
            </RuleHelpButton>
          </div>
          <p className={styles.progress}>
            {data.filledCount}/{data.totalCount} séries
          </p>
        </div>
      </div>

      <div className={styles.roundsB} inert={busy}>
        <div ref={containerRef} className={styles.roundsBInner}>
          {columns.map((column) => (
            <div key={column.key} className={styles.treeColumn}>
              <p className={styles.roundLabel} ref={(el) => registerLabel(column.key, el)}>
                {column.label}
              </p>
              {column.items.map((series) => (
                <FillSeriesCard
                  key={series.seriesId}
                  series={series}
                  competitionType={data.competitionType}
                  isTarget={series.seriesId === targetSeriesId}
                  onError={setError}
                  side={column.side}
                  cardRef={(el) => registerCard(series.seriesId, el)}
                  onGuestPick={guest?.onPick}
                />
              ))}
            </div>
          ))}
          <TreeConnectors
            columns={columns}
            getId={(series) => series.seriesId}
            getNextId={(series) => series.nextSeriesId}
            containerRef={containerRef}
            cardRefs={cardRefsMap}
            labelRefs={labelRefsMap}
          />
        </div>
      </div>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {notice}

      <div className={styles.validateRow} inert={busy}>
        {guest ? (
          <>
            <p className={styles.guestHint}>
              Tes choix restent sur cet appareil. Crée ton compte gratuit en validant pour les enregistrer.
            </p>
            <button type="button" className={styles.validateButton} onClick={guest.onValidate}>
              Valider mon bracket
            </button>
          </>
        ) : data.isValidated ? (
          <p className={styles.validatedNote}>
            Bracket validé{data.isAutoValidated ? " automatiquement" : ""} — reste modifiable jusqu&rsquo;à la deadline.
          </p>
        ) : (
          <button type="button" className={styles.validateButton} onClick={() => setShowConfirm(true)}>
            Valider mon bracket
          </button>
        )}
        {!guest && <ResetBracketButton onError={setError} />}
      </div>

      {showConfirm &&
        createPortal(
          <Backdrop className={styles.backdrop} onClose={() => setShowConfirm(false)}>
            <FocusTrap
              className={styles.dialog}
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="validate-bracket-poster-title"
              onClose={() => setShowConfirm(false)}
            >
              <p id="validate-bracket-poster-title" className={styles.dialogTitle}>
                Valider ton bracket ?
              </p>
              <p className={styles.dialogBody}>
                Ton bracket reste modifiable jusqu&rsquo;à la deadline, même après validation — tu peux revenir
                corriger un pick à tout moment avant ça.
              </p>
              <div className={styles.dialogActions}>
                <button
                  type="button"
                  className={styles.dialogCancel}
                  onClick={() => setShowConfirm(false)}
                  disabled={isPending}
                >
                  Annuler
                </button>
                <button type="button" className={styles.dialogConfirm} onClick={handleValidate} disabled={isPending}>
                  {isPending ? (
                    <span className={styles.pendingLabel}>
                      <Spinner size="sm" />
                      Validation…
                    </span>
                  ) : (
                    "Valider"
                  )}
                </button>
              </div>
            </FocusTrap>
          </Backdrop>,
          document.body
        )}
    </div>
  );
}
