"use client";

import { useState, useTransition } from "react";
import { updateAnnouncements } from "@/lib/actions/admin-drafts";
import type { Announcements } from "@/lib/announcements/content";
import type { CompetitionType } from "@/lib/competitions/types";
import { AnnouncementsForm } from "./AnnouncementsForm";
import styles from "./drafts.module.css";

/** Annonces d'une compétition déjà lancée. */
export function ActiveAnnouncements({
  competitionId,
  type,
  initial,
  sent,
}: {
  competitionId: string;
  type: CompetitionType;
  initial: Announcements;
  sent: boolean;
}) {
  const [value, setValue] = useState(initial);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <div className={styles.page}>
      <h2 className={styles.title}>Annonces</h2>
      <AnnouncementsForm
        type={type}
        value={value}
        launchLocked={sent}
        onChange={(next) => {
          setValue(next);
          setFeedback(null);
        }}
      />
      {feedback && (
        <p className={feedback.error ? styles.error : styles.success} role="status">
          {feedback.text}
        </p>
      )}
      <button
        type="button"
        className={styles.primary}
        disabled={isPending}
        onClick={() =>
          startTransition(async () => {
            const result = await updateAnnouncements(competitionId, value);
            setFeedback({ error: !result.success, text: result.success ? result.message : result.error });
          })
        }
      >
        Enregistrer les annonces
      </button>
    </div>
  );
}
