import { plural } from "@/lib/labels/plural";
import type { RawMatch } from "@/lib/nba/client";
import type { CalendarGame, CupTie } from "./schema";

// Quarts de la NBA Cup (pur) : détection dans le calendrier (PROPOSITION que
// l'admin confirme) et rattachement des matchs aux affiches choisies.

export type TeamRef = { id: string; conference: "EAST" | "WEST" | null };

export type CupQuartersProposal =
  | {
      ok: true;
      /** Ordre du formulaire : Est — Quart 1, Est — Quart 2, Ouest — Quart 1, Ouest — Quart 2.
       *  [équipe à domicile, équipe à l'extérieur] (ids internes). */
      quarters: [string, string][];
    }
  | { ok: false; reason: string };

/** Fonction pure : retient les matchs entre équipes mappées, dédoublonne,
 *  vérifie qu'il reste exactement 4 affiches, 8 équipes distinctes, 2 par
 *  conférence (un quart de Cup se joue au sein d'une conférence). Tout autre
 *  cas → message clair, l'admin saisit à la main. */
export function proposeCupQuarters(
  matches: RawMatch[],
  teamByHighlightlyId: Map<string, TeamRef>
): CupQuartersProposal {
  const seenMatchIds = new Set<number>();
  const candidates: { date: string; home: TeamRef; away: TeamRef }[] = [];
  let unmapped = 0;

  for (const m of matches) {
    if (seenMatchIds.has(m.id)) continue; // même match renvoyé sur 2 dates
    seenMatchIds.add(m.id);
    const home = teamByHighlightlyId.get(String(m.homeTeam.id));
    const away = teamByHighlightlyId.get(String(m.awayTeam.id));
    if (!home || !away) {
      unmapped++;
      continue;
    }
    candidates.push({ date: m.date, home, away });
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      reason:
        unmapped > 0
          ? "Aucun match entre équipes connues sur les dates des quarts. Saisis les affiches à la main."
          : "Aucun match trouvé sur les dates des quarts : le calendrier n'est peut-être pas encore publié. Saisis les affiches à la main.",
    };
  }
  if (candidates.length !== 4) {
    return {
      ok: false,
      reason: `${plural(candidates.length, "match trouvé", "matchs trouvés")} au lieu de 4 : proposition impossible sans risque de se tromper. Saisis les affiches à la main.`,
    };
  }

  const teamIds = new Set<string>();
  for (const c of candidates) {
    teamIds.add(c.home.id);
    teamIds.add(c.away.id);
  }
  if (teamIds.size !== 8) {
    return {
      ok: false,
      reason: `${teamIds.size} équipes distinctes au lieu de 8 : une équipe apparaît deux fois. Saisis les affiches à la main.`,
    };
  }

  const east: typeof candidates = [];
  const west: typeof candidates = [];
  for (const c of candidates) {
    if (c.home.conference === null || c.home.conference !== c.away.conference) {
      return {
        ok: false,
        reason: "Un match oppose deux conférences (ou une conférence inconnue) : pas un quart de Cup. Saisis les affiches à la main.",
      };
    }
    (c.home.conference === "EAST" ? east : west).push(c);
  }
  if (east.length !== 2 || west.length !== 2) {
    return {
      ok: false,
      reason: `Conférences déséquilibrées (${east.length} Est / ${west.length} Ouest, attendu 2 / 2). Saisis les affiches à la main.`,
    };
  }

  const byDate = (a: { date: string }, b: { date: string }) => Date.parse(a.date) - Date.parse(b.date);
  const ordered = [...east.sort(byDate), ...west.sort(byDate)];
  return { ok: true, quarters: ordered.map((c) => [c.home.id, c.away.id] as [string, string]) };
}

/** Détection à partir des matchs déjà chargés (identifiants internes). */
export function detectCupTies(
  games: CalendarGame[],
  conferenceById: ReadonlyMap<string, TeamRef["conference"]>,
): CupQuartersProposal {
  const teams = new Map([...conferenceById].map(([id, conference]) => [id, { id, conference }]));
  const raw = games.map(
    (g) => ({ id: Number(g.ref), date: g.date, homeTeam: { id: g.home }, awayTeam: { id: g.away } }) as unknown as RawMatch,
  );
  return proposeCupQuarters(raw, teams);
}

/** Chaque affiche reprend l'horaire de son match s'il figure parmi les jours des
 *  quarts (l'équipe à domicile passe alors en premier) ; sinon pas d'horaire. */
export function attachCupGames(ties: CupTie[], quarterDays: string[], calendarDays: Record<string, CalendarGame[]>): CupTie[] {
  const games = quarterDays.flatMap((day) => calendarDays[day] ?? []);
  return ties.map((tie) => {
    const game = games.find(
      (g) => (g.home === tie.a && g.away === tie.b) || (g.home === tie.b && g.away === tie.a),
    );
    return game
      ? { a: game.home, b: game.away, ref: game.ref, date: game.date }
      : { a: tie.a, b: tie.b, ref: null, date: null };
  });
}
