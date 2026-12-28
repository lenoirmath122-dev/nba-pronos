"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addMatches, loadNight, removeMatch, updateCompetitionText, type SimpleResult } from "@/lib/actions/admin-drafts";
import { parisDateTimeLabel } from "@/lib/dates/paris";
import type { CalendarGame } from "@/lib/drafts/schema";
import type { ActiveProgram, DraftTeam } from "@/lib/queries/admin-drafts";
import { plural } from "@/lib/labels/plural";
import { dayLabel, gameLabel } from "./labels";
import styles from "./drafts.module.css";

export function ActiveProgramEditor({ program, teams }: { program: ActiveProgram; teams: DraftTeam[] }) {
  const router = useRouter();
  const [name, setName] = useState(program.name);
  const [tagline, setTagline] = useState(program.tagline);
  const [day, setDay] = useState("");
  const [night, setNight] = useState<CalendarGame[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const days = [...new Set(program.matches.map((m) => m.day))];

  function run(task: () => Promise<SimpleResult>, done?: () => void) {
    setFeedback(null);
    startTransition(async () => {
      const result = await task();
      setFeedback({ error: !result.success, text: result.success ? result.message : result.error });
      if (result.success) {
        done?.();
        router.refresh();
      }
    });
  }

  function load() {
    setFeedback(null);
    setNight(null);
    setChosen([]);
    startTransition(async () => {
      const result = await loadNight(day);
      if (result.success) setNight(result.games);
      else setFeedback({ error: true, text: result.error });
    });
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Modifier la compétition</h1>

      <div className={styles.card}>
        <label className={styles.field}>
          Nom
          <input className={styles.control} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className={styles.field}>
          Phrase
          <input className={styles.control} value={tagline} maxLength={140} onChange={(e) => setTagline(e.target.value)} />
        </label>
        <button
          type="button"
          className={styles.primary}
          disabled={isPending}
          onClick={() => run(() => updateCompetitionText({ id: program.id, name, tagline }))}
        >
          Enregistrer
        </button>
      </div>

      {feedback && (
        <p className={feedback.error ? styles.error : styles.success} role="status">
          {feedback.text}
        </p>
      )}

      {program.type === "DAILY_MATCH" && (
        <>
          <div className={styles.card}>
            <p className={styles.subtitle}>Ajouter des matchs</p>
            <label className={styles.field}>
              Soir (heure de New York)
              <input
                type="date"
                className={styles.control}
                value={day}
                onChange={(e) => {
                  setDay(e.target.value);
                  setNight(null);
                }}
              />
            </label>
            <button type="button" className={styles.button} disabled={isPending || !day} onClick={load}>
              Voir les matchs NBA
            </button>
            {night?.length === 0 && <p className={styles.hint}>Aucun match disponible ce soir-là.</p>}
            {night?.map((game) => (
              <label key={game.ref} className={styles.check}>
                <input
                  type="checkbox"
                  checked={chosen.includes(game.ref)}
                  onChange={(e) =>
                    setChosen(e.target.checked ? [...chosen, game.ref] : chosen.filter((r) => r !== game.ref))
                  }
                />
                {gameLabel(teams, game)}
              </label>
            ))}
            {chosen.length > 0 && (
              <button
                type="button"
                className={styles.primary}
                disabled={isPending}
                onClick={() =>
                  run(
                    () => addMatches(day, (night ?? []).filter((g) => chosen.includes(g.ref))),
                    () => {
                      setNight(null);
                      setChosen([]);
                    },
                  )
                }
              >
                Ajouter {plural(chosen.length, "match")}
              </button>
            )}
          </div>

          <div className={styles.card}>
            <p className={styles.subtitle}>Matchs à venir</p>
            {days.length === 0 && <p className={styles.hint}>Aucun match à venir.</p>}
            {days.map((d) => (
              <div key={d}>
                <p className={styles.subtitle}>{dayLabel(d)}</p>
                {program.matches
                  .filter((m) => m.day === d)
                  .map((match) => (
                    <div key={match.id} className={styles.row}>
                      <span className={styles.hint}>
                        {match.away} @ {match.home} · {parisDateTimeLabel(match.date)}
                        {match.locked === "started" && " · commencé"}
                        {match.locked === "predicted" && " · déjà pronostiqué"}
                      </span>
                      {!match.locked && (
                        <button
                          type="button"
                          className={styles.button}
                          disabled={isPending}
                          onClick={() => {
                            if (window.confirm(`Retirer ${match.away} @ ${match.home} ?`)) run(() => removeMatch(match.id));
                          }}
                        >
                          Retirer
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
