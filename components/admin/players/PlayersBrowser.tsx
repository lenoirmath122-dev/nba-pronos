"use client";

import Link from "next/link";
import { useState } from "react";
import { filterPlayers, PLAYER_FILTERS, type PlayerFilter, type PlayerSort } from "@/lib/admin/playerFilters";
import { parisDateTimeLabel } from "@/lib/dates/paris";
import type { PlayerRow } from "@/lib/queries/admin-players";
import { EmailReveal } from "./EmailReveal";
import { PlayerBadges } from "./PlayerBadges";
import styles from "./Players.module.css";

// Liste de /admin/players : recherche fixe, filtres cumulables, tri.

export function PlayersBrowser({ players, nowMs }: { players: PlayerRow[]; nowMs: number }) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<PlayerFilter[]>([]);
  const [showTest, setShowTest] = useState(false);
  const [sort, setSort] = useState<PlayerSort>("signup");

  const visible = filterPlayers(players, { query, filters, showTest, sort, nowMs });
  const total = players.filter((p) => showTest || !p.isTest).length;

  function toggle(filter: PlayerFilter) {
    setFilters((current) =>
      current.includes(filter) ? current.filter((f) => f !== filter) : [...current, filter]
    );
  }

  return (
    <>
      <div className={styles.searchBar}>
        <input
          type="search"
          className={styles.search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Pseudo ou e-mail"
          aria-label="Chercher un joueur"
        />
      </div>

      <div className={styles.chips}>
        {PLAYER_FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            className={styles.chip}
            aria-pressed={filters.includes(f.value)}
            onClick={() => toggle(f.value)}
          >
            {f.label}
          </button>
        ))}
        <button type="button" className={styles.chip} aria-pressed={showTest} onClick={() => setShowTest(!showTest)}>
          Comptes test
        </button>
        <button type="button" className={styles.chip} onClick={() => setSort(sort === "signup" ? "pseudo" : "signup")}>
          Tri : {sort === "signup" ? "inscription" : "pseudo"}
        </button>
      </div>

      <p className={styles.meta} role="status">
        {visible.length}/{total} comptes
        {filters.includes("neverOpened") && " · « jamais ouvert » : estimation (ni visite enregistrée, ni action)"}
      </p>

      <ul className={styles.list}>
        {visible.map((player) => (
          <li key={player.userId} className={styles.card}>
            <div className={styles.head}>
              <Link href={`/admin/players/${player.userId}`} className={styles.name}>
                {player.pseudo} →
              </Link>
              <PlayerBadges player={player} nowMs={nowMs} />
            </div>
            <p className={styles.meta}>
              Inscrit le {parisDateTimeLabel(player.createdAt)}
              {" · "}
              {player.lastPronoAt ? `dernier prono le ${parisDateTimeLabel(player.lastPronoAt)}` : "aucun prono daté"}
              {" · "}
              {player.pronoCount} prono{player.pronoCount > 1 ? "s" : ""}, {player.betCount} pari
              {player.betCount > 1 ? "s" : ""} perso
            </p>
            <EmailReveal email={player.email} />
          </li>
        ))}
      </ul>
    </>
  );
}
