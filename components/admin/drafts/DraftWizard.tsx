"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FocusTrap } from "@/components/ui/FocusTrap";
import { Backdrop } from "@/components/ui/Backdrop";
import { loadAllDays } from "@/lib/drafts/loadAll";
import { checkSchedule, deleteDraft, launchDraft, loadCalendar, saveDraft, type DraftResult } from "@/lib/actions/admin-drafts";
import { defaultAnnouncements } from "@/lib/announcements/content";
import { attachCupGames } from "@/lib/drafts/cup";
import { DAYS_PER_LOAD, deriveCalendar, missingItems, sortPicks } from "@/lib/drafts/rules";
import { editableSchema, type DraftPayload } from "@/lib/drafts/schema";
import type { Draft, DraftContext } from "@/lib/queries/admin-drafts";
import { AnnouncementsForm } from "./AnnouncementsForm";
import {
  CalendarStep,
  CupMatchesStep,
  IdentityStep,
  MatchesStep,
  PlayoffStep,
  Preview,
  WeeksStep,
  type StepProps,
} from "./steps";
import { plural } from "@/lib/labels/plural";
import { dayLabel } from "./labels";
import styles from "./drafts.module.css";

type StepKey = "identite" | "calendrier" | "semaines" | "matchs" | "annonces" | "lancement";

const STEP_LABEL: Record<StepKey, string> = {
  identite: "Identité",
  calendrier: "Calendrier",
  semaines: "Semaines",
  matchs: "Matchs",
  annonces: "Annonces",
  lancement: "Vérifier et lancer",
};

// Match du jour : les semaines avant les matchs (les équipes guident le choix).
const STEPS: Record<Draft["type"], StepKey[]> = {
  DAILY_MATCH: ["identite", "calendrier", "semaines", "matchs", "annonces", "lancement"],
  NBA_CUP: ["identite", "calendrier", "matchs", "semaines", "annonces", "lancement"],
  PLAYOFFS: ["identite", "calendrier", "matchs", "semaines", "annonces", "lancement"],
};

export function DraftWizard({ draft, context, initialStep }: { draft: Draft; context: DraftContext; initialStep?: string }) {
  const router = useRouter();
  const steps = STEPS[draft.type];
  const [step, setStep] = useState<StepKey>(steps.find((s) => s === initialStep) ?? "identite");
  const [name, setName] = useState(draft.name);
  const [payload, setPayload] = useState(draft.payload);
  const [updatedAt, setUpdatedAt] = useState(draft.updatedAt);
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<"launch" | "delete" | null>(null);
  const [acceptUnverified, setAcceptUnverified] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (patch: Partial<DraftPayload>) => {
    setPayload((current) => ({ ...current, ...patch }));
    setDirty(true);
    setFeedback(null);
  };

  function apply(result: DraftResult): result is Extract<DraftResult, { success: true }> {
    if (!result.success) {
      setFeedback({ error: true, text: result.error });
      return false;
    }
    setPayload(result.payload);
    setUpdatedAt(result.updatedAt);
    setDirty(false);
    if (result.message) setFeedback({ error: false, text: result.message });
    return true;
  }

  /** Enregistre la saisie si besoin ; `false` en cas d'échec. */
  async function save(next: DraftPayload = payload, force = dirty): Promise<boolean> {
    if (!force) return true;
    const parsed = editableSchema.safeParse(next);
    if (!parsed.success) {
      setFeedback({ error: true, text: `Saisie refusée : ${parsed.error.issues[0]?.path.join(".")}.` });
      return false;
    }
    return apply(await saveDraft({ id: draft.id, updatedAt, name, draft: parsed.data }));
  }

  const run = (task: () => Promise<unknown>) =>
    startTransition(async () => {
      try {
        await task();
      } catch {
        setFeedback({ error: true, text: "Connexion perdue : réessaie." });
      }
    });

  function goTo(target: StepKey) {
    run(async () => {
      setFeedback(null);
      // Quitter « Annonces » enregistre les textes proposés, même non modifiés.
      const next =
        step === "annonces" && !payload.announcements
          ? { ...payload, announcements: defaultAnnouncements(draft.type, name) }
          : payload;
      if (!(await save(next, dirty || next !== payload))) return;
      setStep(target);
      window.history.replaceState(null, "", `?etape=${target}`);
      window.scrollTo({ top: 0 });
    });
  }

  const props: StepProps = {
    type: draft.type,
    draftId: draft.id,
    payload,
    update,
    context,
    busy: isPending,
    feedback,
    loadCalendar: (days, refresh) =>
      run(async () => {
        // Le serveur ne charge que les jours de la période enregistrée.
        if (!(await save(payload, true))) return;
        await loadAllDays(
          days,
          DAYS_PER_LOAD,
          (batch) => loadCalendar({ id: draft.id, days: batch, refresh }),
          (result, { done, total }) => {
            if (!result.success) {
              setFeedback({ error: true, text: result.error });
              return;
            }
            // Seul le calendrier est repris : une saisie faite pendant le
            // chargement ne doit pas être écrasée.
            setPayload((current) => ({ ...current, calendarDays: result.payload.calendarDays }));
            setUpdatedAt(result.updatedAt);
            const interrupted = done < total && done % DAYS_PER_LOAD !== 0;
            const text = interrupted
              ? (result.message ?? "Chargement interrompu.")
              : done < total
                ? `Chargement du calendrier : ${done} jours sur ${total}…`
                : `${plural(total, "jour chargé", "jours chargés")}.`;
            setFeedback({ error: interrupted, text });
          },
        );
      }),
  };

  const quarterDays = payload.calendar.roundWindows?.CUP_QUARTERS ?? [];
  const final: DraftPayload = {
    ...payload,
    calendar: deriveCalendar(draft.type, payload, context.today),
    cup: draft.type === "NBA_CUP" ? attachCupGames(payload.cup, quarterDays, payload.calendarDays) : payload.cup,
  };
  const missing = missingItems({
    type: draft.type,
    name,
    payload: final,
    today: context.today,
    nowMs: Date.parse(`${context.today}T00:00:00Z`),
    usedRefs: new Set(context.usedRefs),
    activeCompetitionName: context.activeCompetitionName,
  });
  const check = payload.check;
  const needsCheck =
    (draft.type === "DAILY_MATCH" && payload.picks.length > 0) ||
    (draft.type === "NBA_CUP" && final.cup.some((t) => t.ref));
  const partial = Boolean(check && (check.unverified.length > 0 || check.error));
  const canLaunch =
    missing.blocking.length === 0 &&
    (!needsCheck || (check !== null && !dirty && check.changes.length === 0 && (!partial || acceptUnverified)));

  function applyChanges() {
    if (!check) return;
    const byRef = new Map(check.changes.map((c) => [c.ref, c]));
    const next: DraftPayload = {
      ...payload,
      picks: sortPicks(
        payload.picks.flatMap((pick) => {
          const change = byRef.get(pick.ref);
          if (!change) return [pick];
          return change.after ? [{ ...pick, date: change.after }] : [];
        }),
      ),
    };
    run(async () => {
      if (!(await save(next, true))) return;
      apply(await checkSchedule(draft.id));
    });
  }

  const index = steps.indexOf(step);

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>{name || "Nouvelle compétition"}</h1>
      <ol className={styles.steps}>
        {steps.map((key, i) => (
          <li key={key}>
            <button
              type="button"
              className={styles.button}
              aria-current={key === step ? "step" : undefined}
              disabled={isPending}
              onClick={() => goTo(key)}
            >
              {i + 1}. {STEP_LABEL[key]}
            </button>
          </li>
        ))}
      </ol>

      {step === "identite" && (
        <IdentityStep
          {...props}
          name={name}
          setName={(value) => {
            setName(value);
            setDirty(true);
          }}
        />
      )}
      {step === "calendrier" && <CalendarStep {...props} />}
      {step === "semaines" && <WeeksStep {...props} payload={final} />}
      {step === "matchs" && draft.type === "DAILY_MATCH" && <MatchesStep {...props} />}
      {step === "matchs" && draft.type === "NBA_CUP" && <CupMatchesStep {...props} />}
      {step === "matchs" && draft.type === "PLAYOFFS" && <PlayoffStep {...props} />}

      {step === "annonces" && (
        <AnnouncementsForm
          type={draft.type}
          value={payload.announcements ?? defaultAnnouncements(draft.type, name)}
          onChange={(announcements) => update({ announcements })}
        />
      )}

      {step === "lancement" && (
        <>
          <div className={styles.card}>
            {missing.blocking.length === 0 ? (
              <p className={styles.success}>Rien ne manque.</p>
            ) : (
              <>
                <p className={styles.subtitle}>À compléter</p>
                <ul className={styles.list}>
                  {missing.blocking.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </>
            )}
            {missing.warnings.length > 0 && (
              <>
                <p className={styles.subtitle}>À savoir</p>
                <ul className={styles.list}>
                  {missing.warnings.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <Preview {...props} payload={final} name={name} />

          {needsCheck && (
            <div className={styles.card}>
              <p className={styles.subtitle}>Horaires</p>
              <button
                type="button"
                className={styles.button}
                disabled={isPending}
                onClick={() =>
                  run(async () => {
                    if (!(await save())) return;
                    apply(await checkSchedule(draft.id));
                  })
                }
              >
                Vérifier les horaires
              </button>
              {check && check.changes.length === 0 && !partial && <p className={styles.success}>Horaires à jour.</p>}
              {check && check.changes.length > 0 && (
                <>
                  <ul className={styles.list}>
                    {check.changes.map((change) => (
                      <li key={change.ref}>
                        {dayLabel(change.day)} : {change.kind === "gone" ? "match retiré du calendrier" : "nouvel horaire"}
                      </li>
                    ))}
                  </ul>
                  {draft.type === "DAILY_MATCH" && (
                    <button type="button" className={styles.button} disabled={isPending} onClick={applyChanges}>
                      Appliquer les changements
                    </button>
                  )}
                </>
              )}
              {check && partial && (
                <>
                  <p className={styles.error}>
                    {check.error ?? "Vérification incomplète."} {plural(check.unverified.length, "jour non relu", "jours non relus")}.
                  </p>
                  <label className={styles.check}>
                    <input type="checkbox" checked={acceptUnverified} onChange={(e) => setAcceptUnverified(e.target.checked)} />
                    Lancer sans avoir tout relu
                  </label>
                </>
              )}
            </div>
          )}

          <button type="button" className={styles.primary} disabled={isPending || !canLaunch} onClick={() => setConfirm("launch")}>
            Lancer la compétition
          </button>
        </>
      )}

      {feedback && (
        <p className={feedback.error ? styles.error : styles.success} role="status">
          {feedback.text}
        </p>
      )}

      <div className={styles.row}>
        {index > 0 && (
          <button type="button" className={styles.button} disabled={isPending} onClick={() => goTo(steps[index - 1])}>
            Retour
          </button>
        )}
        {index < steps.length - 1 && (
          <button type="button" className={styles.primary} disabled={isPending} onClick={() => goTo(steps[index + 1])}>
            Suivant
          </button>
        )}
        <button type="button" className={styles.button} disabled={isPending || !dirty} onClick={() => run(() => save())}>
          {dirty ? "Enregistrer" : "Enregistré"}
        </button>
        <Link href="/admin/competitions" className={styles.button}>
          Fermer
        </Link>
        <button type="button" className={styles.button} disabled={isPending} onClick={() => setConfirm("delete")}>
          Supprimer
        </button>
      </div>

      {confirm && (
        <Backdrop className={styles.backdrop} onClose={() => setConfirm(null)}>
          <FocusTrap className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby="draft-confirm" onClose={() => setConfirm(null)}>
            <p id="draft-confirm" className={styles.subtitle}>
              {confirm === "launch" ? `Lancer « ${name} » ?` : "Supprimer ce brouillon ?"}
            </p>
            <p className={styles.hint}>
              {confirm === "launch"
                ? "La compétition devient active et visible par les joueurs."
                : "La saisie sera perdue."}
            </p>
            <div className={styles.row}>
              <button type="button" className={styles.button} disabled={isPending} onClick={() => setConfirm(null)}>
                Annuler
              </button>
              <button
                type="button"
                className={styles.primary}
                disabled={isPending}
                onClick={() =>
                  run(async () => {
                    const action = confirm;
                    if (action === "launch" && !(await save())) return setConfirm(null);
                    const result =
                      action === "launch"
                        ? await launchDraft({ id: draft.id, acceptUnverified })
                        : await deleteDraft(draft.id);
                    setConfirm(null);
                    if (!result.success) {
                      if ("updatedAt" in result && result.updatedAt) setUpdatedAt(result.updatedAt);
                      return setFeedback({ error: true, text: result.error });
                    }
                    setDirty(false);
                    router.push("/admin/competitions");
                    router.refresh();
                  })
                }
              >
                {confirm === "launch" ? "Lancer" : "Supprimer"}
              </button>
            </div>
          </FocusTrap>
        </Backdrop>
      )}
    </div>
  );
}
