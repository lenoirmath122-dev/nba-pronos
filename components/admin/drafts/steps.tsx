"use client";

import { useState } from "react";
import { WeeklyThemeEditor } from "@/components/admin/WeeklyThemeEditor";
import { detectCupTies, attachCupGames } from "@/lib/drafts/cup";
import {
  autoPick,
  competitionDays,
  draftWeekRanges,
  pickTeamGames,
  togglePick,
  weekEndOfDay,
  weekMode,
} from "@/lib/drafts/rules";
import { DRAW_MODES, THEME_KEYS, type DraftPayload, type DraftWeek, type DrawMode } from "@/lib/drafts/schema";
import type { CompetitionType } from "@/lib/competitions/types";
import type { DraftContext, DraftTeam } from "@/lib/queries/admin-drafts";
import { weekRangeLabel } from "@/lib/weeklyTheme/week";
import { plural } from "@/lib/labels/plural";
import { abbreviation, dayLabel, gameLabel } from "./labels";
import styles from "./drafts.module.css";

// Les étapes du parcours. Chacune modifie le brouillon tenu par DraftWizard,
// qui l'enregistre.

export type StepProps = {
  type: CompetitionType;
  draftId: string;
  payload: DraftPayload;
  update: (patch: Partial<DraftPayload>) => void;
  context: DraftContext;
  busy: boolean;
  /** Enregistre puis charge ces jours du calendrier (7 au plus par clic). */
  loadCalendar: (days: string[], refresh?: boolean) => void;
  feedback: { error: boolean; text: string } | null;
};

const DRAW_LABEL: Record<DrawMode, string> = {
  MANUAL: "À la main",
  TEAMS: "Équipes de la semaine",
  RANDOM: "Au hasard",
};

const THEME_LABEL: Record<(typeof THEME_KEYS)[number], string> = {
  default: "Neutre",
  christmas: "Noël",
  nba_cup: "NBA Cup",
  playoffs: "Playoffs",
};

export function IdentityStep({ payload, update, name, setName }: StepProps & { name: string; setName: (v: string) => void }) {
  const identity = payload.identity;
  const set = (patch: Partial<DraftPayload["identity"]>) => update({ identity: { ...identity, ...patch } });
  return (
    <div className={styles.card}>
      <label className={styles.field}>
        Nom
        <input className={styles.control} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className={styles.field}>
        Phrase (facultative)
        <input
          className={styles.control}
          value={identity.tagline ?? ""}
          maxLength={140}
          onChange={(e) => set({ tagline: e.target.value || null })}
        />
      </label>
      <label className={styles.field}>
        Thème
        <select
          className={styles.control}
          value={identity.themeKey}
          onChange={(e) => set({ themeKey: e.target.value as DraftPayload["identity"]["themeKey"] })}
        >
          {THEME_KEYS.map((key) => (
            <option key={key} value={key}>
              {THEME_LABEL[key]}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={identity.weeklyRanking} onChange={(e) => set({ weeklyRanking: e.target.checked })} />
        Classement hebdomadaire
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={identity.personalBets} onChange={(e) => set({ personalBets: e.target.checked })} />
        Pronos perso activés
      </label>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={identity.nightJournal}
          onChange={(e) => set(e.target.checked ? { nightJournal: true } : { nightJournal: false, nightJournalAutoPublish: false })}
        />
        Journal de la nuit
      </label>
      {identity.nightJournal && (
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={identity.nightJournalAutoPublish}
            onChange={(e) => set({ nightJournalAutoPublish: e.target.checked })}
          />
          Publier le Journal automatiquement
        </label>
      )}
    </div>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string | null; onChange: (v: string | null) => void }) {
  return (
    <label className={styles.field}>
      {label}
      <input type="date" className={styles.control} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} />
    </label>
  );
}

const ROUNDS = [
  ["CUP_QUARTERS", "Quarts"],
  ["CUP_SEMIS", "Demies"],
  ["CUP_FINAL", "Finale"],
] as const;

export function CalendarStep({ type, payload, update }: StepProps) {
  const calendar = payload.calendar;
  const set = (patch: Partial<DraftPayload["calendar"]>) => update({ calendar: { ...calendar, ...patch } });

  if (type === "PLAYOFFS") {
    return (
      <div className={styles.card}>
        <DateField label="Début prévu" value={calendar.startsOn} onChange={(startsOn) => set({ startsOn })} />
        <p className={styles.hint}>Les horaires des matchs sont créés ensuite par la synchro.</p>
      </div>
    );
  }

  if (type === "NBA_CUP") {
    const windows = calendar.roundWindows ?? { CUP_QUARTERS: [], CUP_SEMIS: [], CUP_FINAL: [] };
    return (
      <div className={styles.card}>
        <p className={styles.hint}>Jours de chaque tour, à l&apos;heure de New York (la nuit suivante en France).</p>
        {ROUNDS.map(([round, label]) => (
          <fieldset key={round} className={styles.card}>
            <legend className={styles.subtitle}>{label}</legend>
            <div className={styles.row}>
              {windows[round].map((day) => (
                <button
                  key={day}
                  type="button"
                  className={styles.button}
                  onClick={() => set({ roundWindows: { ...windows, [round]: windows[round].filter((d) => d !== day) } })}
                  aria-label={`Retirer le ${dayLabel(day)}`}
                >
                  {dayLabel(day)} ✕
                </button>
              ))}
            </div>
            {windows[round].length < 7 && (
              <label className={styles.field}>
                Ajouter un jour
                <input
                  type="date"
                  className={styles.control}
                  value=""
                  onChange={(e) =>
                    e.target.value &&
                    set({ roundWindows: { ...windows, [round]: [...new Set([...windows[round], e.target.value])].sort() } })
                  }
                />
              </label>
            )}
          </fieldset>
        ))}
      </div>
    );
  }

  return (
    <div className={styles.card}>
      <div className={styles.row}>
        <DateField label="Début" value={calendar.startsOn} onChange={(startsOn) => set({ startsOn })} />
        <DateField label="Fin" value={calendar.endsOn} onChange={(endsOn) => set({ endsOn })} />
      </div>
      <p className={styles.hint}>Jours à l&apos;heure de New York : le 4 couvre la nuit du 4 au 5 en France.</p>
      <label className={styles.field}>
        Ajouter un jour sans match
        <input
          type="date"
          className={styles.control}
          value=""
          onChange={(e) => e.target.value && set({ offDays: [...new Set([...calendar.offDays, e.target.value])].sort() })}
        />
      </label>
      {calendar.offDays.length > 0 && (
        <div className={styles.row}>
          {calendar.offDays.map((day) => (
            <button
              key={day}
              type="button"
              className={styles.button}
              onClick={() => set({ offDays: calendar.offDays.filter((d) => d !== day) })}
              aria-label={`Remettre des matchs le ${dayLabel(day)}`}
            >
              {dayLabel(day)} ✕
            </button>
          ))}
        </div>
      )}
      <DateField
        label="Premiers matchs visibles à partir du"
        value={calendar.publishFrom}
        onChange={(publishFrom) => set({ publishFrom })}
      />
      <label className={styles.field}>
        Jours visibles à l&apos;avance
        <input
          type="number"
          min={1}
          max={366}
          className={styles.control}
          value={calendar.publishWindowDays}
          onChange={(e) => set({ publishWindowDays: Math.min(366, Math.max(1, Math.round(Number(e.target.value)) || 1)) })}
        />
      </label>
    </div>
  );
}

const EMPTY_WEEK = { name: "", question: "", teams: [] as string[], publish: false, drawMode: null };

export function WeeksStep({ payload, update, context }: StepProps) {
  const ranges = draftWeekRanges(payload);
  const teams = context.teams.map(({ abbreviation: a, name }) => ({ abbreviation: a, name }));
  const save = (weekEndDate: string, patch: Partial<DraftWeek>) => {
    const current = payload.weeks.find((w) => w.weekEndDate === weekEndDate) ?? { ...EMPTY_WEEK, weekEndDate };
    update({
      weeks: [...payload.weeks.filter((w) => w.weekEndDate !== weekEndDate), { ...current, ...patch }].sort((a, b) =>
        a.weekEndDate.localeCompare(b.weekEndDate),
      ),
    });
  };

  if (ranges.length === 0) return <p className={styles.hint}>Saisis d&apos;abord les dates à l&apos;étape Calendrier.</p>;

  return (
    <>
      <p className={styles.hint}>
        Une semaine va du lundi au dimanche soir (nuit du dimanche au lundi comprise). Elle est créée dès
        qu&apos;elle a une équipe ; le nom et la question sont facultatifs.
      </p>
      {ranges.map(({ weekEndDate, days, incomplete }) => {
        const week = payload.weeks.find((w) => w.weekEndDate === weekEndDate) ?? { ...EMPTY_WEEK, weekEndDate };
        return (
          <details key={weekEndDate} className={`${styles.card} ${styles.details}`}>
            <summary>
              {weekRangeLabel(weekEndDate)} · {week.name || week.teams.join(", ") || "sans équipe"}
              {incomplete && ` · ${plural(days.length, "jour")} seulement`}
            </summary>
            <WeeklyThemeEditor
              week={{ weekEndDate, name: week.name, question: week.question, teams: week.teams, status: "NONE" }}
              teams={teams}
              onChange={(value) => save(weekEndDate, value)}
            />
            <label className={styles.check}>
              <input type="checkbox" checked={week.publish} onChange={(e) => save(weekEndDate, { publish: e.target.checked })} />
              Publier au lancement
            </label>
            <label className={styles.field}>
              Choix des matchs cette semaine
              <select
                className={styles.control}
                value={week.drawMode ?? ""}
                onChange={(e) => save(weekEndDate, { drawMode: (e.target.value || null) as DrawMode | null })}
              >
                <option value="">Comme la compétition</option>
                {DRAW_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {DRAW_LABEL[mode]}
                  </option>
                ))}
              </select>
            </label>
          </details>
        );
      })}
    </>
  );
}

function TeamSelect({
  label,
  value,
  teams,
  onChange,
  empty = "À déterminer",
}: {
  label: string;
  value: string | null;
  teams: DraftTeam[];
  onChange: (v: string | null) => void;
  empty?: string;
}) {
  return (
    <label className={styles.field}>
      {label}
      <select className={styles.control} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{empty}</option>
        {teams.map((team) => (
          <option key={team.id} value={team.id}>
            {team.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Semaine par semaine : on charge et on coche. */
export function MatchesStep({ draftId, payload, update, context, busy, loadCalendar, feedback }: StepProps) {
  const [filter, setFilter] = useState<string | null>(null);
  const offDays = new Set(payload.calendar.offDays);
  const used = new Set(context.usedRefs);
  const days = competitionDays(payload).filter((d) => !offDays.has(d));
  const missing = days.filter((d) => !payload.calendarDays[d]);
  const teamIds = new Map(context.teams.map((t) => [t.abbreviation, t.id]));
  const ranges = draftWeekRanges(payload);
  // Le réglage d'une semaine l'emporte sur celui de la compétition : sans ce
  // rappel, « Proposer les matchs » semble ne rien faire.
  const manualWeeks =
    payload.drawMode === "MANUAL" ? [] : ranges.filter((r) => weekMode(payload, r.weekEndDate) === "MANUAL");

  // « Proposer les matchs » n'a rien à proposer : on dit pourquoi.
  const proposalBlocker =
    payload.drawMode === "MANUAL" && ranges.every((r) => weekMode(payload, r.weekEndDate) === "MANUAL")
      ? "Pour proposer les matchs, passe « Choix des matchs » sur « Équipes de la semaine » ou « Au hasard »."
      : missing.length === days.length
        ? "Pour proposer les matchs, charge d'abord le calendrier."
        : null;

  if (days.length === 0) return <p className={styles.hint}>Saisis d&apos;abord les dates à l&apos;étape Calendrier.</p>;

  return (
    <>
      <div className={styles.card}>
        <label className={styles.field}>
          Choix des matchs
          <select
            className={styles.control}
            value={payload.drawMode}
            onChange={(e) => update({ drawMode: e.target.value as DrawMode })}
          >
            {DRAW_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {DRAW_LABEL[mode]}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={payload.onePerNight} onChange={(e) => update({ onePerNight: e.target.checked })} />
          Un seul match par soir (choix automatique)
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={payload.fillEmptyNights}
            onChange={(e) => update({ fillEmptyNights: e.target.checked })}
          />
          Compléter au hasard les soirs sans équipe de la semaine
        </label>
        {payload.drawMode === "RANDOM" && (
          <p className={styles.hint}>
            Au hasard : après le lancement, les soirs restés sans match sont aussi tirés au sort automatiquement.
          </p>
        )}
        <div className={styles.row}>
          <button
            type="button"
            className={styles.primary}
            disabled={busy || missing.length === 0}
            onClick={() => loadCalendar(missing)}
          >
            {missing.length === 0 ? "Calendrier chargé" : `Charger tout le calendrier (${plural(missing.length, "jour")})`}
          </button>
          <button
            type="button"
            className={styles.button}
            disabled={busy || proposalBlocker !== null}
            onClick={() =>
              update({ picks: autoPick({ payload, teamIdByAbbreviation: teamIds, usedRefs: used, seed: draftId }) })
            }
          >
            Proposer les matchs
          </button>
        </div>
        {/* Rappelé ici : le message du bas de page est hors de l'écran. */}
        {feedback && <p className={feedback.error ? styles.error : styles.success}>{feedback.text}</p>}
        {proposalBlocker && (
          <p className={styles.hint} role="status">
            {proposalBlocker}
          </p>
        )}
        {manualWeeks.length > 0 && (
          <p className={styles.hint} role="status">
            « Proposer les matchs » ne remplit pas {plural(manualWeeks.length, "semaine réglée", "semaines réglées")} sur
            « À la main » : {manualWeeks.map((r) => weekRangeLabel(r.weekEndDate)).join(", ")}.{" "}
            <button
              type="button"
              className={styles.button}
              disabled={busy}
              onClick={() => update({ weeks: payload.weeks.map((w) => (w.drawMode === "MANUAL" ? { ...w, drawMode: null } : w)) })}
            >
              Suivre le réglage de la compétition
            </button>
          </p>
        )}
        <TeamSelect label="Filtrer par équipe" value={filter} teams={context.teams} onChange={setFilter} empty="Toutes" />
        {filter && (
          <button type="button" className={styles.button} onClick={() => update(pickTeamGames(payload, filter, used))}>
            Prendre tous ses matchs
          </button>
        )}
        <p className={styles.hint}>{plural(payload.picks.length, "match choisi", "matchs choisis")}. Heures de Paris.</p>
      </div>

      {ranges.map(({ weekEndDate, days: weekDays }) => {
        const count = payload.picks.filter((p) => weekEndOfDay(p.day) === weekEndDate).length;
        const themeTeams = payload.weeks.find((w) => w.weekEndDate === weekEndDate)?.teams ?? [];
        return (
          <details key={weekEndDate} className={`${styles.card} ${styles.details}`}>
            <summary>
              {weekRangeLabel(weekEndDate)} · {plural(count, "match")}
              {themeTeams.length > 0 && ` · ${themeTeams.join(", ")}`}
            </summary>
            {weekDays
              .filter((d) => !offDays.has(d))
              .map((day) => {
                const games = payload.calendarDays[day];
                const chosen = new Set(payload.picks.filter((p) => p.day === day).map((p) => p.ref));
                const shown = (games ?? []).filter((g) => !filter || g.home === filter || g.away === filter);
                return (
                  <div key={day}>
                    <p className={styles.subtitle}>{dayLabel(day)}</p>
                    {!games && (
                      <>
                        <p className={styles.hint}>Pas encore chargé.</p>
                        <button type="button" className={styles.button} disabled={busy} onClick={() => loadCalendar([day])}>
                          Charger ce jour
                        </button>
                      </>
                    )}
                    {games && shown.length === 0 && <p className={styles.hint}>Aucun match.</p>}
                    {shown.map((game) => (
                      <label key={game.ref} className={styles.check}>
                        <input
                          type="checkbox"
                          checked={chosen.has(game.ref)}
                          disabled={used.has(game.ref)}
                          onChange={(e) => update(togglePick(payload, day, game, e.target.checked))}
                        />
                        {gameLabel(context.teams, game)}
                        {used.has(game.ref) && " (déjà utilisé)"}
                      </label>
                    ))}
                  </div>
                );
              })}
          </details>
        );
      })}
    </>
  );
}

const CUP_LABELS = ["Est — Quart 1", "Est — Quart 2", "Ouest — Quart 1", "Ouest — Quart 2"];

export function CupMatchesStep({ payload, update, context, busy, loadCalendar }: StepProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const quarterDays = payload.calendar.roundWindows?.CUP_QUARTERS ?? [];
  const missing = quarterDays.filter((d) => !payload.calendarDays[d]);
  const ties = attachCupGames(payload.cup, quarterDays, payload.calendarDays);
  const setTie = (index: number, patch: { a?: string | null; b?: string | null }) =>
    update({
      cup: attachCupGames(
        payload.cup.map((tie, i) => (i === index ? { ...tie, ...patch } : tie)),
        quarterDays,
        payload.calendarDays,
      ),
    });

  function detect() {
    const found = detectCupTies(
      quarterDays.flatMap((d) => payload.calendarDays[d] ?? []),
      new Map(context.teams.map((t) => [t.id, t.conference])),
    );
    if (!found.ok) return setNotice(found.reason);
    update({
      cup: attachCupGames(
        found.quarters.map(([a, b]) => ({ a, b, ref: null, date: null })),
        quarterDays,
        payload.calendarDays,
      ),
    });
    setNotice("Affiches proposées : vérifie-les.");
  }

  if (quarterDays.length === 0) return <p className={styles.hint}>Saisis d&apos;abord les jours des quarts (Calendrier).</p>;

  return (
    <div className={styles.card}>
      <div className={styles.row}>
        {missing.length > 0 ? (
          <button type="button" className={styles.primary} disabled={busy} onClick={() => loadCalendar(missing)}>
            Charger les jours des quarts
          </button>
        ) : (
          <button type="button" className={styles.primary} disabled={busy} onClick={detect}>
            Détecter les quarts
          </button>
        )}
      </div>
      {notice && (
        <p className={styles.hint} role="status">
          {notice}
        </p>
      )}
      {ties.map((tie, i) => (
        <fieldset key={i} className={styles.card}>
          <legend className={styles.subtitle}>{CUP_LABELS[i]}</legend>
          <div className={styles.row}>
            <TeamSelect label="Domicile" value={tie.a} teams={context.teams} onChange={(a) => setTie(i, { a })} />
            <TeamSelect label="Extérieur" value={tie.b} teams={context.teams} onChange={(b) => setTie(i, { b })} />
          </div>
          <p className={styles.hint}>
            {tie.ref && tie.date
              ? gameLabel(context.teams, { ref: tie.ref, date: tie.date, home: tie.a!, away: tie.b! })
              : "Horaire inconnu."}
          </p>
        </fieldset>
      ))}
    </div>
  );
}

export function PlayoffStep({ payload, update, context }: StepProps) {
  const set = (index: number, patch: { a?: string | null; b?: string | null }) =>
    update({ playoffs: payload.playoffs.map((tie, i) => (i === index ? { ...tie, ...patch } : tie)) });
  return (
    <div className={styles.card}>
      {payload.playoffs.map((tie, i) => {
        const conference = i < 4 ? "EAST" : "WEST";
        const teams = context.teams.filter((t) => t.conference === conference);
        return (
          <fieldset key={i} className={styles.card}>
            <legend className={styles.subtitle}>
              {i < 4 ? "Est" : "Ouest"} — Affiche {(i % 4) + 1}
            </legend>
            <div className={styles.row}>
              <TeamSelect label="Équipe 1" value={tie.a} teams={teams} onChange={(a) => set(i, { a })} />
              <TeamSelect label="Équipe 2" value={tie.b} teams={teams} onChange={(b) => set(i, { b })} />
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

/** Aperçu de ce qui sera créé. */
export function Preview({ type, name, payload, context }: StepProps & { name: string }) {
  const tie = (t: { a: string | null; b: string | null }) =>
    `${abbreviation(context.teams, t.a)} – ${abbreviation(context.teams, t.b)}`;
  const weeks = payload.weeks.filter((w) => w.teams.length > 0);
  const { startsOn, endsOn, publishFrom } = payload.calendar;
  return (
    <div className={styles.card}>
      <p className={styles.subtitle}>{name || "Sans nom"}</p>
      {payload.identity.tagline && <p className={styles.hint}>{payload.identity.tagline}</p>}
      <p className={styles.hint}>
        Classement hebdo : {payload.identity.weeklyRanking ? "oui" : "non"} · Pronos perso :{" "}
        {payload.identity.personalBets ? "oui" : "non"} · Journal de la nuit :{" "}
        {payload.identity.nightJournal ? (payload.identity.nightJournalAutoPublish ? "oui, publication automatique" : "oui, à publier à la main") : "non"}
      </p>
      {type === "DAILY_MATCH" && startsOn && endsOn && (
        <p className={styles.hint}>
          Du {dayLabel(startsOn)} au {dayLabel(endsOn)} · visibles à partir du {publishFrom ? dayLabel(publishFrom) : "?"}
        </p>
      )}
      {type === "PLAYOFFS" && startsOn && <p className={styles.hint}>Début prévu le {dayLabel(startsOn)}</p>}
      <ul className={styles.list}>
        {type === "DAILY_MATCH" &&
          payload.picks.map((pick) => (
            <li key={pick.ref}>
              {dayLabel(pick.day)} : {gameLabel(context.teams, pick)}
            </li>
          ))}
        {type === "NBA_CUP" && payload.cup.map((t, i) => <li key={i}>{`${CUP_LABELS[i]} : ${tie(t)}`}</li>)}
        {type === "PLAYOFFS" && payload.playoffs.map((t, i) => <li key={i}>{tie(t)}</li>)}
      </ul>
      {weeks.length > 0 && (
        <ul className={styles.list}>
          {weeks.map((w) => (
            <li key={w.weekEndDate}>
              {weekRangeLabel(w.weekEndDate)} : {w.name ? `${w.name} (${w.teams.join(", ")})` : w.teams.join(", ")}{w.publish ? "" : " — brouillon"}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

