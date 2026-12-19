"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { regenerateNightJournal, transitionNightJournalEdition, type JournalActionResult } from "@/lib/actions/admin-night-journal";
import type { EditionStatus } from "@/lib/nightJournal/content";
import { resendHref } from "@/lib/nightJournal/admin/resend";
import type { PublishAction } from "@/lib/nightJournal/publish";
import styles from "./NightJournalAdmin.module.css";

type Props = { editionId: string; status: EditionStatus; blocking: number; hasContent: boolean; canResend?: boolean };

/** Valeur d'un <input type="datetime-local"> (heure locale de l'admin) → ISO, ou null si vide. */
const toIso = (v: string): string | null => (v ? new Date(v).toISOString() : null);

/** Publier, programmer, dépublier, archiver, régénérer. Les gestes lourds demandent une confirmation. */
export function JournalEditionActions({ editionId, status, blocking, hasContent, canResend = false }: Props) {
  const router = useRouter();
  const [expires, setExpires] = useState("");
  const [publishAt, setPublishAt] = useState("");
  const [force, setForce] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const blocked = status === "BLOCKED";
  const canPublish = hasContent && (status === "DRAFT" || status === "SCHEDULED" || blocked);
  const canSchedule = hasContent && (status === "DRAFT" || blocked);
  const needsForce = blocked || blocking > 0;

  const run = (task: () => Promise<JournalActionResult & { editionId?: string }>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setFeedback(null);
    start(async () => {
      const r = await task();
      setFeedback(r.success ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.success) {
        if ("editionId" in r && r.editionId && r.editionId !== editionId) router.push(`/admin/journal/${r.editionId}`);
        else router.refresh();
      }
    });
  };

  const transition = (action: PublishAction, confirmText?: string) =>
    run(() => transitionNightJournalEdition(editionId, action, { publishAt: toIso(publishAt), expiresAt: toIso(expires), force }), confirmText);

  return (
    <div className={styles.stack}>
      {(canPublish || canSchedule) && (
        <>
          {needsForce && (
            <div className={styles.confirmBox}>
              <span>
                {blocked ? "Cette édition est bloquée" : `Cette édition a ${blocking} avertissement${blocking > 1 ? "s" : ""} bloquant${blocking > 1 ? "s" : ""}`} : relis-les avant de publier.
              </span>
              {blocked && (
                <label className={styles.check}>
                  <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
                  Je l&apos;ai relue et je veux la publier malgré tout
                </label>
              )}
            </div>
          )}
          <div className={styles.row}>
            <label className={styles.field}>
              <span className={styles.label}>Fin d&apos;affichage (facultative)</span>
              <input className={styles.input} type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} />
            </label>
            {canSchedule && (
              <label className={styles.field}>
                <span className={styles.label}>Programmer pour</span>
                <input className={styles.input} type="datetime-local" value={publishAt} onChange={(e) => setPublishAt(e.target.value)} />
              </label>
            )}
          </div>
        </>
      )}
      <div className={styles.actions}>
        {canPublish && (
          <button type="button" className={styles.primary} disabled={pending || (blocked && !force)} onClick={() => transition("publish", "Publier cette édition ? Les joueurs la verront tout de suite.")}>
            Publier maintenant
          </button>
        )}
        {canSchedule && (
          <button type="button" className={styles.secondary} disabled={pending || !publishAt || (blocked && !force)} onClick={() => transition("schedule")}>
            Programmer
          </button>
        )}
        {status === "SCHEDULED" && (
          <button type="button" className={styles.secondary} disabled={pending} onClick={() => transition("unschedule")}>
            Annuler la programmation
          </button>
        )}
        {canResend && (
          <Link className={styles.secondary} href={resendHref(editionId)}>
            Renvoyer la notification
          </Link>
        )}
        {status === "PUBLISHED" && (
          <button type="button" className={styles.danger} disabled={pending} onClick={() => transition("unpublish", "Dépublier ? L'édition disparaît pour les joueurs (les vues sont conservées).")}>
            Dépublier
          </button>
        )}
        {status !== "GENERATING" && status !== "ARCHIVED" && status !== "SUPERSEDED" && (
          <button type="button" className={styles.secondary} disabled={pending} onClick={() => transition("archive", "Archiver cette édition ? Elle ne sera plus proposée ni publiable.")}>
            Archiver
          </button>
        )}
      </div>
      {(status === "DRAFT" || blocked) && (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.danger}
            disabled={pending}
            onClick={() =>
              run(
                () => regenerateNightJournal(editionId, true),
                "Régénérer = APPEL IA PAYANT (Claude Haiku) et nouvelle version. Les rubriques et champs verrouillés sont conservés, le reste est réécrit. Continuer ?",
              )
            }
          >
            Régénérer (appel IA payant)
          </button>
        </div>
      )}
      {(status === "PUBLISHED" || status === "SCHEDULED") && (
        <p className={styles.hint}>Pour régénérer, {status === "PUBLISHED" ? "dépublie" : "annule la programmation de"} l&apos;édition d&apos;abord.</p>
      )}
      {feedback ? <p className={feedback.ok ? styles.ok : styles.err} role="status">{feedback.text}</p> : null}
    </div>
  );
}
