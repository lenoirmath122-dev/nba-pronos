"use client";

import { useState } from "react";
import type { AllPronosMatch } from "@/lib/nightJournal/content";
import { nameOf, type JournalNames } from "./types";
import s from "./NightJournal.module.css";

type Filter = "tous" | "reussis" | "rates" | "bonus";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "tous", label: "Tous" },
  { key: "reussis", label: "Réussis" },
  { key: "rates", label: "Ratés" },
  { key: "bonus", label: "Bonus" },
];

function filterMatch(m: AllPronosMatch, f: Filter) {
  if (f === "tous") return m;
  if (f === "bonus") return { ...m, pronos: [] };
  const wantOk = f === "reussis";
  return {
    ...m,
    pronos: m.pronos.filter((p) => p.bonVainqueur === wantOk),
    bonus: m.bonus.filter((b) => b.statut === (wantOk ? "réussi" : "raté")),
  };
}

export function AllPronos({ matches, names, meId }: { matches: AllPronosMatch[]; names: JournalNames; meId: string | null }) {
  const [filter, setFilter] = useState<Filter>("tous");
  const shown = matches.map((m) => filterMatch(m, filter)).filter((m) => m.pronos.length + m.bonus.length > 0);
  return (
    <div className={s.allPronos}>
      <div className={s.filters} role="group" aria-label="Filtrer les pronos">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" className={s.chip} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label}
          </button>
        ))}
      </div>
      {shown.length === 0 ? <p className={s.summary}>Aucun prono pour ce filtre.</p> : null}
      {shown.map((m) => (
        <section key={m.matchId} className={s.matchBlock} aria-label={m.score}>
          <h3 className={s.matchTitle}>{m.score}</h3>
          <ul className={s.rows}>
            {m.pronos.map((p) => (
              <li key={`p-${p.userId}`} className={`${s.row} ${p.userId === meId ? s.mine : ""}`}>
                <span className={s.rowName}>
                  {p.userId === meId ? "Toi" : nameOf(names, p.userId)}
                </span>
                <span className={s.rowDetail}>
                  {p.choix}
                  {p.ecartPrevu !== null ? `, écart ${p.ecartPrevu}` : ""}
                </span>
                <span className={`${s.rowResult} ${p.bonVainqueur ? s.ok : ""}`}>
                  {p.bonVainqueur === null ? "En attente" : p.bonVainqueur ? "Réussi" : "Raté"}
                  <b> {p.points} pt{p.points > 1 ? "s" : ""}</b>
                </span>
              </li>
            ))}
            {m.bonus.map((b, i) => (
              <li key={`b-${b.userId}-${i}`} className={`${s.row} ${b.userId === meId ? s.mine : ""}`}>
                <span className={s.rowName}>{b.userId === meId ? "Toi" : nameOf(names, b.userId)}</span>
                <span className={s.rowDetail}>Pari : {b.enonce}</span>
                <span className={`${s.rowResult} ${b.statut === "réussi" ? s.ok : ""}`}>
                  {b.statut === "réussi" ? "Réussi" : b.statut === "raté" ? "Raté" : "En attente"}
                  {b.statut !== "en attente" ? <b> {b.points} pt{b.points > 1 ? "s" : ""}</b> : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
