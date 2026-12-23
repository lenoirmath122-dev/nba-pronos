"use client";

import { useEffect, useRef, useState } from "react";
import type { UpcomingMatchRow as UpcomingMatchRowData } from "@/lib/queries/play";
import { TeamLogo } from "@/components/ui/TeamLogo";
import { useValidatedDialog } from "@/components/ui/ValidatedDialog";
import {
  draftNotice,
  formatPronoRecap,
  marginQuestion,
  MARGIN_NEEDS_WINNER,
  TEAM_FORM_LEGEND,
  teamNickname,
  VALIDATE_NEEDS_MARGIN,
} from "@/lib/labels/pronos";
import { useSuccessFlash } from "@/lib/hooks/useSuccessFlash";
import flashStyles from "@/components/ui/SuccessFlash.module.css";
import { MarginStepper } from "./MarginStepper";
import { PronoBug } from "./PronoBug";
import { FormStrokes } from "./FormStrokes";
import { last5AriaLabel } from "@/lib/teamInsights/display";
import { TeamDetailsButton } from "./TeamDetailsButton";
import { ParticipationTrigger } from "./ParticipationTrigger";
import { MatchAffiche } from "./MatchAffiche";
import { MatchBetZone } from "./MatchBetZone";
import { OthersOnMatch } from "./OthersOnMatch";
import { useMatchPronoForm, type ValidatedPick } from "./useMatchPronoForm";
import { ValidateConfirmDialog } from "./ValidateConfirmDialog";
import { emitTourEvent, TOUR_EVENTS, TOUR_TARGETS } from "@/lib/tour/steps";
import { teamColorVars } from "@/lib/weeklyTheme/colors";
import styles from "./UpcomingRow.module.css";

// Ligne de match pas encore verrouillé — ex-components/matches/MatchRow.tsx,
// puis fusionné le 19/08/2026 avec l'ex-TeamPicker (sélection du vainqueur
// sur les boutons logo) et le 14/09/2026 avec l'ex-UpcomingRowForm.tsx : le
// dépliage/repliage (isOpen) a été entièrement supprimé à la demande de
// l'utilisateur — la carte affiche TOUJOURS son contenu complet (équipes +
// icônes pari/participation, actions brouillon/valider, méta), il n'y a plus
// de raison de garder deux composants séparés dont l'un n'existait que pour
// être monté/démonté à la demande.
//
// Ordre vertical de la carte (22/10/2026) : heure (+ affiche du match si prono
// validé) → « 1 · Ton vainqueur » (équipes + icône participation), « 2 · Écart
// de points » (toujours visible), ou bande « Mon prono » si validé → actions
// valider/brouillon → « 3 · Bonus facultatif » (MatchBetZone).

const ONE_HOUR_MS = 60 * 60 * 1000;

const STATUS_LABEL: Record<UpcomingMatchRowData["viewStatus"], string> = {
  TODO: "à faire",
  INCOMPLETE: "incomplet",
  READY: "prêt",
  VALIDATED: "validé",
};

const STATUS_CLASS: Record<UpcomingMatchRowData["viewStatus"], string> = {
  TODO: styles.statusTodo,
  INCOMPLETE: styles.statusIncomplete,
  READY: styles.statusReady,
  VALIDATED: styles.statusValidated,
};

// « 05/11 · 04:00 » : jour de la convention de la carte (jour NY pour un match du jour).
function kickoffSummary(match: UpcomingMatchRowData): string {
  if (match.daily) return `${match.daily.dayLabel.replace(/^Match du /, "")} · ${match.daily.time}`;
  return formatKickoff(match.scheduledAt);
}

function formatLockLabel(scheduledAt: string, nowMs: number): string {
  const remainingMs = Math.max(0, Date.parse(scheduledAt) - nowMs);
  const totalMinutes = Math.floor(remainingMs / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  // Unité la plus grande, puis la suivante seulement si elle n'est pas nulle
  // (demandé par l'utilisateur, 31/08/2026) : jamais plus de 2 niveaux (donc
  // jamais de minutes affichées une fois qu'on est passé en jours).
  if (days > 0) {
    return hours === 0 ? `dans ${days} j` : `dans ${days} j ${hours} h`;
  }
  if (hours > 0) {
    return minutes === 0 ? `dans ${hours} h` : `dans ${hours} h ${String(minutes).padStart(2, "0")}`;
  }
  return `dans ${minutes} min`;
}

function formatLiveLockLabel(scheduledAt: string, nowMs: number): string {
  const remainingMs = Math.max(0, Date.parse(scheduledAt) - nowMs);
  const totalSeconds = Math.floor(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `dans ${minutes}:${String(seconds).padStart(2, "0")}`;
}

function formatKickoff(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function winnerAbbreviation(match: UpcomingMatchRowData): string | null {
  if (match.myWinnerTeamId === match.homeTeam.id) return match.homeTeam.abbreviation;
  if (match.myWinnerTeamId === match.awayTeam.id) return match.awayTeam.abbreviation;
  return null;
}

type UpcomingRowProps = { match: UpcomingMatchRowData; maxBetPoints: number };

export function UpcomingRow({ match, maxBetPoints }: UpcomingRowProps) {
  const [othersOpen, setOthersOpen] = useState(false);
  const showValidated = useValidatedDialog();
  const [flashing, flash] = useSuccessFlash();

  // Popup « Prono validé » (04/10/2026) à la place du toast : elle rappelle
  // le prono qui vient d'être figé, pas seulement le fait qu'il l'a été.
  function showValidatedProno({ winnerTeamId, margin: pickedMargin }: ValidatedPick) {
    const isHomeWinner = winnerTeamId === match.homeTeam.id;
    const winnerTeam = isHomeWinner ? match.homeTeam : match.awayTeam;
    const loserTeam = isHomeWinner ? match.awayTeam : match.homeTeam;
    showValidated({
      title: "Prono validé",
      items: [formatPronoRecap(winnerTeam.abbreviation, loserTeam.abbreviation, pickedMargin)],
    });
  }

  // Vainqueur ET écart : la carte n'ayant plus d'état ouvert/fermé, ces deux
  // valeurs vivent directement dans le formulaire, en permanence — un tap sur
  // une équipe la sélectionne, le stepper "−"/"+" apparaît à côté de son nom.
  const {
    winner,
    margin,
    setMargin,
    selectTeam: handleSelectTeam,
    isReadOnly,
    isComplete,
    isUnsaved,
    isPending,
    error,
    draftStatus,
    draftError,
    retryDraft,
    showValidateConfirm,
    setShowValidateConfirm,
    validate: handleValidate,
  } = useMatchPronoForm(match, (pick) => {
    showValidatedProno(pick);
    flash();
    emitTourEvent(TOUR_EVENTS.pronoValidated);
  });

  // Visite guidée (lib/tour) : « Valider maintenant » dans la bulle ouvre la
  // même confirmation que le bouton « Valider le prono » de cette carte. Le
  // guide envoie l'événement à l'élément éclairé, donc à cette seule carte.
  const actionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = actionsRef.current;
    if (!element) return;
    const open = () => setShowValidateConfirm(true);
    element.addEventListener(TOUR_EVENTS.validateRequest, open);
    return () => element.removeEventListener(TOUR_EVENTS.validateRequest, open);
  });

  // Repère de verrouillage — ticking en permanence désormais (plus de ligne
  // "repliée" à économiser depuis la suppression du dépliage) : label grossier
  // tant qu'il reste plus d'une heure, décompte seconde par seconde ensuite.
  const [lockLabel, setLockLabel] = useState<string | null>(null);
  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout>;
    function tick() {
      const remainingMs = Date.parse(match.scheduledAt) - Date.now();
      if (remainingMs <= ONE_HOUR_MS) {
        setLockLabel(formatLiveLockLabel(match.scheduledAt, Date.now()));
        timeoutId = setTimeout(tick, 1000);
      } else {
        setLockLabel(formatLockLabel(match.scheduledAt, Date.now()));
        timeoutId = setTimeout(tick, 30_000);
      }
    }
    tick();
    return () => clearTimeout(timeoutId);
  }, [match.scheduledAt]);

  const recap = match.viewStatus === "VALIDATED" ? winnerAbbreviation(match) : null;
  const validatedPick =
    recap !== null && match.myMargin !== null ? { abbreviation: recap, margin: match.myMargin } : null;

  const winnerTeam = [match.homeTeam, match.awayTeam].find((team) => team.id === winner);
  const loserTeam = winnerTeam?.id === match.homeTeam.id ? match.awayTeam : match.homeTeam;
  const pickRecap =
    winnerTeam && margin !== null
      ? formatPronoRecap(winnerTeam.abbreviation, loserTeam.abbreviation, margin)
      : null;
  // « Enregistré » : la file vient de l'écrire, ou la page l'a relu tel quel.
  const isSaved = draftStatus === "saved" || (draftStatus === "idle" && match.myWinnerTeamId !== null && !isUnsaved);
  const hasForm = [match.homeForm, match.awayForm].some((form) => form && form.last5.length > 0);
  // La pastille suit la saisie à l'écran, pas la dernière lecture du serveur.
  const screenStatus = isReadOnly || winner === null ? null : margin === null ? "INCOMPLETE" : "READY";
  const marginLabelId = `margin-label-${match.matchId}`;
  const marginHintId = `margin-hint-${match.matchId}`;
  const reasonId = `validate-reason-${match.matchId}`;

  // Seule raison de fermeture possible sur une carte à venir : quota de 3
  // paris atteint sur la série (Playoffs). Un coup d'envoi qui passe pendant
  // que la carte est ouverte est refusé par le serveur (erreur sous le champ).
  const quotaReached =
    match.betSlot.mode === "SERIES_QUOTA" &&
    !match.betSlot.hasBetOnThisMatch &&
    match.betSlot.usedSlots >= match.betSlot.totalSlots;
  const shortTeamName = teamNickname(match.homeTeam.name);
  // Repères du guide sur les seules cartes encore pronostiquables : le guide
  // éclaire la première (querySelector), jamais une carte déjà validée.
  const tourable = !validatedPick && !isReadOnly;

  const participation = (
    <ParticipationTrigger
      isRevealed={match.isRevealed}
      predictedCount={match.predictedCount}
      eligibleCount={match.eligibleCount}
      others={match.others}
      absentees={match.absentees}
    />
  );

  return (
    <div
      id={`match-${match.matchId}`}
      data-tour={tourable ? TOUR_TARGETS.matchCard : undefined}
      className={`${styles.row} glass-card${flashing ? ` ${flashStyles.flash}` : ""}`}>
      <div className={styles.header}>
        <div className={styles.kickoffRow}>
          {/* Match du jour : jour NY (celui du tirage) + heure de Paris, avec
              « dans la nuit du … au … » quand le coup d'envoi passe minuit à
              Paris. Sinon heure seule + compte à rebours (ex-rangée méta,
              remplacée par la zone Mon pari). */}
          <time dateTime={match.scheduledAt} className={styles.dailyKickoff}>
            <span className={styles.dailyTitle}>
              {match.daily ? match.daily.time : formatKickoff(match.scheduledAt)}
            </span>
            <span className={styles.dailyNight}>
              {[match.daily?.nightLabel, lockLabel && `(${lockLabel})`].filter(Boolean).join(" ")}
            </span>
          </time>
          <div className={styles.kickoffRight}>
            {(match.homeForm || match.awayForm) && (
              <TeamDetailsButton
                teamIds={[match.homeTeam.id, match.awayTeam.id]}
                subtitle={`${match.homeTeam.abbreviation} – ${match.awayTeam.abbreviation} · ${kickoffSummary(match)}`}
              />
            )}
            {validatedPick ? (
              <MatchAffiche home={match.homeTeam} away={match.awayTeam} />
            ) : (
              screenStatus && (
                <span className={`${styles.status} ${STATUS_CLASS[screenStatus]}`}>{STATUS_LABEL[screenStatus]}</span>
              )
            )}
          </div>
        </div>

        {validatedPick ? (
          // Prono validé (non modifiable, isReadOnly) : la bande « Mon prono »
          // prend la place des boutons d'équipe, l'icône « personnes » reste à
          // sa droite.
          <div className={styles.pronoRow}>
            <div className={styles.pronoBand}>
              <PronoBug pick={validatedPick} />
            </div>
            {participation}
          </div>
        ) : (
          <div className={styles.pickStep}>
            {!isReadOnly && <p className={styles.stepLabel}>1 · Ton vainqueur</p>}
            <div className={styles.topRow}>
              {/* Grille à 2 colonnes (équipe / équipe) — 16/09/2026 : le stepper
                  de l'équipe sélectionnée vit sur sa propre rangée, sous les 2
                  boutons, centré entre eux. */}
              <div className={styles.teams} data-tour={tourable ? TOUR_TARGETS.matchWinner : undefined}>
                {[
                  { team: match.homeTeam, form: match.homeForm },
                  { team: match.awayTeam, form: match.awayForm },
                ].map(({ team, form }) => (
                  <button
                    key={team.id}
                    type="button"
                    className={
                      winner === team.id ? `${styles.teamButton} ${styles.teamButtonSelected}` : styles.teamButton
                    }
                    style={teamColorVars(team.abbreviation)}
                    onClick={() => {
                      handleSelectTeam(team.id);
                      emitTourEvent(TOUR_EVENTS.winnerPicked);
                    }}
                    disabled={isReadOnly}
                    aria-pressed={winner === team.id}
                    aria-label={form && form.last5.length > 0 ? `${team.name}, ${last5AriaLabel(form.last5)}` : team.name}
                  >
                    <span className={styles.teamButtonMain}>
                      <TeamLogo abbreviation={team.abbreviation} alt={team.name} size={32} />
                      <span className={styles.teamLabel}>
                        {team.abbreviation}
                        <span className={styles.teamName}>{teamNickname(team.name)}</span>
                      </span>
                    </span>
                    {form && <FormStrokes last5={form.last5} />}
                  </button>
                ))}
              </div>

              <div className={styles.iconColumn}>{participation}</div>
            </div>
            {!isReadOnly && hasForm && <p className={styles.legend}>{TEAM_FORM_LEGEND}</p>}
          </div>
        )}

        {/* Étape 2 toujours visible, même sans vainqueur (demande de
            l'utilisateur) : on voit dès l'ouverture qu'un écart sera demandé. */}
        {!isReadOnly && (
          <div
            className={winnerTeam ? styles.pickStep : `${styles.pickStep} ${styles.stepInactive}`}
            role="group"
            aria-labelledby={marginLabelId}
            aria-describedby={marginHintId}
          >
            <p id={marginLabelId} className={styles.stepLabel}>
              2 · Écart de points
            </p>
            <p id={marginHintId} className={styles.stepHint}>
              {winnerTeam ? marginQuestion(winnerTeam.name) : MARGIN_NEEDS_WINNER}
            </p>
            {winnerTeam && (
              <div className={styles.stepperRow} data-tour={tourable ? TOUR_TARGETS.matchMargin : undefined}>
                <MarginStepper
                  value={margin}
                  onChange={(next) => {
                    setMargin(next);
                    if (next !== null) emitTourEvent(TOUR_EVENTS.marginPicked);
                  }}
                />
              </div>
            )}
          </div>
        )}

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {/* Valider/Brouillon n'apparaissent qu'une fois un vainqueur choisi
            (14/09/2026, à la demande de l'utilisateur). */}
        {winner !== null && !isReadOnly && (
          <div
            ref={actionsRef}
            className={styles.actionsStack}
            data-tour={tourable ? TOUR_TARGETS.matchValidate : undefined}
          >
            {!isComplete && (
              <p id={reasonId} className={styles.reason}>
                {VALIDATE_NEEDS_MARGIN}
              </p>
            )}
            <button
              type="button"
              className={styles.primary}
              onClick={() => setShowValidateConfirm(true)}
              disabled={isPending || !isComplete}
              aria-describedby={isComplete ? undefined : reasonId}
            >
              {pickRecap ? `Valider : ${pickRecap}` : "Valider mon prono"}
            </button>
            {/* État du brouillon automatique ; la région reste en place pour être annoncée. */}
            <div role="status" className={styles.draftNotice}>
              {draftStatus === "saving" ? (
                <p>Enregistrement…</p>
              ) : draftStatus === "error" ? (
                <p className={styles.error}>{draftError}</p>
              ) : (
                isSaved && (
                  <p>
                    <strong>Brouillon enregistré.</strong>{" "}
                    {draftNotice(margin !== null, match.daily?.time ?? formatKickoff(match.scheduledAt))}
                  </p>
                )
              )}
            </div>
            {draftStatus === "error" && (
              <button type="button" className={styles.secondary} onClick={retryDraft} disabled={isPending}>
                Garder en brouillon
              </button>
            )}
          </div>
        )}

        <div data-tour={tourable ? TOUR_TARGETS.matchBet : undefined}>
          <MatchBetZone
              closesAt={match.scheduledAt}
            matchId={match.matchId}
            seriesId={match.seriesId}
            bet={match.bet}
            closedMessage={quotaReached ? "Quota de pronos atteint pour cette série." : null}
            placeholderTeam={shortTeamName}
            maxPoints={maxBetPoints}
            onViewOthers={() => setOthersOpen(true)}
          />
        </div>
      </div>

      <OthersOnMatch
        open={othersOpen}
        onClose={() => setOthersOpen(false)}
        mode="upcoming"
        isRevealed={match.isRevealed}
        predictedCount={match.predictedCount}
        eligibleCount={match.eligibleCount}
        others={match.others}
        absentees={match.absentees}
        betsWithoutProno={match.betsWithoutProno}
      />

      {showValidateConfirm && (
        <ValidateConfirmDialog
          matchId={match.matchId}
          title={pickRecap ? `${pickRecap} ?` : "Valider ce prono ?"}
          isPending={isPending}
          onClose={() => setShowValidateConfirm(false)}
          onValidate={handleValidate}
        />
      )}
    </div>
  );
}
