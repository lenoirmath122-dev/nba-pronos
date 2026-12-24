"use client";

import { useState, useTransition } from "react";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { publishAdminPopup, retractAdminPopup, type AdminPopupResult } from "@/lib/actions/admin-popup";
import { ADMIN_POPUP_BODY_MAX, ADMIN_POPUP_TITLE_MAX } from "@/lib/adminPopup";
import { parisDateTimeLabel } from "@/lib/dates/paris";
import type { AdminPopupData } from "@/lib/queries/admin-popup";
import popupStyles from "@/components/adminPopup/AdminPopup.module.css";
import styles from "./Notifications.module.css";

// Annonce affichée à l'ouverture de l'appli à tous les joueurs connectés.
// Indépendante de l'envoi push/e-mail. Rien ne part sans confirmation.

export function AdminPopupCard({ current }: { current: AdminPopupData["current"] }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [endsLocal, setEndsLocal] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const complete = title.trim() !== "" && body.trim() !== "" && endsLocal !== "";

  function run(task: () => Promise<AdminPopupResult>, onSuccess?: () => void) {
    setFeedback(null);
    startTransition(async () => {
      const result = await task();
      setFeedback(result.success ? { ok: true, text: result.message } : { ok: false, text: result.error });
      setConfirming(false);
      if (result.success) onSuccess?.();
    });
  }

  function publish() {
    run(
      () => publishAdminPopup({ title, body, url, endsLocal }),
      () => {
        setTitle("");
        setBody("");
        setUrl("");
        setEndsLocal("");
      }
    );
  }

  return (
    <section className={styles.card}>
      <h3 className={styles.sectionTitle}>Popup dans l&apos;appli</h3>
      <p className={styles.meta}>
        Affichée une fois à l&apos;ouverture de l&apos;appli à tous les joueurs connectés, jusqu&apos;à la date de fin. Ni
        push ni e-mail.
      </p>

      {current && (
        <div className={styles.item}>
          <span className={styles.hint}>En cours, jusqu&apos;au {parisDateTimeLabel(current.endsAt)} (Paris)</span>
          <p className={styles.itemTitle}>{current.title}</p>
          <p className={popupStyles.body}>{current.body}</p>
          {current.url && <span className={styles.hint}>Lien : {current.url}</span>}
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.danger}
              disabled={isPending}
              onClick={() => {
                if (!window.confirm("Retirer cette popup ?")) return;
                run(() => retractAdminPopup(current.id));
              }}
            >
              Retirer
            </button>
          </div>
        </div>
      )}

      <div className={styles.form}>
        <label className={styles.field}>
          <span className={styles.fieldHead}>
            <span className={styles.label}>Titre de la popup</span>
            <span className={styles.hint}>
              {title.length}/{ADMIN_POPUP_TITLE_MAX}
            </span>
          </span>
          <input
            className={styles.input}
            value={title}
            maxLength={ADMIN_POPUP_TITLE_MAX}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        <label className={styles.field}>
          <span className={styles.fieldHead}>
            <span className={styles.label}>Message de la popup</span>
            <span className={styles.hint}>
              {body.length}/{ADMIN_POPUP_BODY_MAX}
            </span>
          </span>
          <textarea
            className={styles.input}
            rows={5}
            value={body}
            maxLength={ADMIN_POPUP_BODY_MAX}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>

        <label className={styles.field}>
          <span className={styles.label}>Lien du bouton « Voir » (facultatif)</span>
          <input className={styles.input} placeholder="/play" value={url} onChange={(e) => setUrl(e.target.value)} />
          <span className={styles.hint}>Une page de Panier Ballon. Vide : simple bouton « OK ».</span>
        </label>

        <label className={styles.field}>
          <span className={styles.label}>Fin d&apos;affichage (heure de Paris)</span>
          <input
            className={styles.input}
            type="datetime-local"
            value={endsLocal}
            onChange={(e) => setEndsLocal(e.target.value)}
          />
        </label>

        {(title || body) && (
          <div className={styles.item}>
            <span className={styles.hint}>Aperçu</span>
            <p className={styles.itemTitle}>{title || "Titre"}</p>
            <p className={popupStyles.body}>{body || "Message"}</p>
            <span className={popupStyles.button} aria-hidden="true">
              {url.trim() ? "Voir" : "OK"}
            </span>
          </div>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            disabled={isPending || !complete}
            onClick={() => {
              setFeedback(null);
              setConfirming(true);
            }}
          >
            Publier…
          </button>
        </div>

        {feedback && (
          <p className={feedback.ok ? styles.success : styles.error} role="status">
            {feedback.text}
          </p>
        )}
      </div>

      {confirming && (
        <ModalDialog title="Publier la popup" onClose={() => !isPending && setConfirming(false)}>
          <div className={styles.modalBody}>
            <p className={styles.itemTitle}>{title}</p>
            <p className={popupStyles.body}>{body}</p>
            <p className={styles.meta}>
              Visible par tous les joueurs connectés dès maintenant, jusqu&apos;au {endsLocal.replace("T", " à ")} (Paris).
              {current && " Elle remplace la popup en cours."}
            </p>
            <div className={styles.actions}>
              <button type="button" className={styles.secondary} disabled={isPending} onClick={() => setConfirming(false)}>
                Annuler
              </button>
              <button type="button" className={styles.primary} disabled={isPending} onClick={publish}>
                {isPending ? "Publication…" : "Publier"}
              </button>
            </div>
          </div>
        </ModalDialog>
      )}
    </section>
  );
}
