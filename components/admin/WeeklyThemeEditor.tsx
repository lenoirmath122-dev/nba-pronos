"use client";

import { useState, useTransition } from "react";
import { WeekBanner } from "@/components/play/WeekBanner";
import { saveWeeklyTheme, unpublishWeeklyTheme, type ThemeActionResult } from "@/lib/actions/admin-weekly-theme";
import { teamNickname } from "@/lib/labels/pronos";
import type { AdminWeek, AdminWeeksData } from "@/lib/queries/admin-weekly-theme";
import { THEME_LIMITS } from "@/lib/weeklyTheme/limits";
import styles from "./WeeklyThemeEditor.module.css";

type Props = {
  week: AdminWeek;
  teams: AdminWeeksData["teams"];
  /** Brouillon de compétition : chaque saisie est remontée, rien n'est écrit ici. */
  onChange?: (value: { name: string; question: string; teams: string[] }) => void;
};

export function WeeklyThemeEditor({ week, teams, onChange }: Props) {
  const [name, setName] = useState(week.name);
  const [question, setQuestion] = useState(week.question);
  const [picks, setPicks] = useState(() => Array.from({ length: THEME_LIMITS.teams }, (_, i) => week.teams[i] ?? ""));
  const [feedback, setFeedback] = useState<ThemeActionResult | null>(null);
  const [isPending, startTransition] = useTransition();
  const published = week.status === "PUBLISHED";

  const chosen = picks.filter(Boolean);
  const nicknameOf = (abbreviation: string) => {
    const team = teams.find((t) => t.abbreviation === abbreviation);
    return team ? teamNickname(team.name) : abbreviation;
  };
  const input = { weekEndDate: week.weekEndDate, name, question, teams: chosen };

  function change(next: { name?: string; question?: string; picks?: string[] }) {
    if (next.name !== undefined) setName(next.name);
    if (next.question !== undefined) setQuestion(next.question);
    if (next.picks) setPicks(next.picks);
    onChange?.({ name, question, ...next, teams: (next.picks ?? picks).filter(Boolean) });
  }

  function run(task: () => Promise<ThemeActionResult>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setFeedback(null);
    startTransition(async () => setFeedback(await task()));
  }

  return (
    <div className={styles.editor}>
      {picks.map((pick, index) => (
        <label key={index} className={styles.field}>
          <span className={styles.label}>{index === 0 ? "Équipe 1" : `Équipe ${index + 1} (facultatif)`}</span>
          <select
            className={styles.control}
            value={pick}
            onChange={(e) => change({ picks: picks.map((p, i) => (i === index ? e.target.value : p)) })}
          >
            <option value="">Aucune</option>
            {teams.map((team) => (
              <option key={team.abbreviation} value={team.abbreviation}>
                {team.name}
              </option>
            ))}
          </select>
        </label>
      ))}

      <label className={styles.field}>
        <span className={styles.label}>
          Nom de la semaine, facultatif ({name.length}/{THEME_LIMITS.name})
        </span>
        <input className={styles.control} value={name} maxLength={THEME_LIMITS.name} onChange={(e) => change({ name: e.target.value })} />
      </label>

      <label className={styles.field}>
        <span className={styles.label}>
          Question, facultative ({question.length}/{THEME_LIMITS.question})
        </span>
        <textarea
          className={styles.control}
          rows={2}
          value={question}
          maxLength={THEME_LIMITS.question}
          onChange={(e) => change({ question: e.target.value })}
        />
      </label>

      <span className={styles.label}>Aperçu</span>
      {chosen.length > 0 ? (
        <div className={styles.preview}>
          <WeekBanner
            theme={{
              weekEndDate: week.weekEndDate,
              name: name.trim() || chosen.map(nicknameOf).join(" · "),
              question,
              teams: chosen.map((abbreviation) => ({ abbreviation, nickname: nicknameOf(abbreviation) })),
            }}
          />
        </div>
      ) : (
        <p className={styles.hint}>Choisis une équipe pour voir l&apos;aperçu.</p>
      )}

      {!onChange && (
        <div className={styles.actions}>
          {!published && (
            <button
              type="button"
              className={styles.primary}
              disabled={isPending}
              onClick={() => run(() => saveWeeklyTheme(input, true), "Publier ? La semaine sera visible par tous les joueurs.")}
            >
              Publier
            </button>
          )}
          <button
            type="button"
            className={published ? styles.primary : styles.secondary}
            disabled={isPending}
            onClick={() => run(() => saveWeeklyTheme(input, false))}
          >
            {published ? "Enregistrer les changements" : "Enregistrer le brouillon"}
          </button>
          {published && (
            <button
              type="button"
              className={styles.secondary}
              disabled={isPending}
              onClick={() => run(() => unpublishWeeklyTheme(week.weekEndDate), "Dépublier cette semaine ?")}
            >
              Dépublier
            </button>
          )}
        </div>
      )}

      {feedback && (
        <p className={feedback.success ? styles.success : styles.error} role="status">
          {feedback.success ? feedback.message : feedback.error}
        </p>
      )}
    </div>
  );
}
