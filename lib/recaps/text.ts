import type { CompetitionRecap, PersonalRecap, RecapPlayer } from "./build";

// Textes des récaps (p3-10) : notification push et petites formules
// partagées avec l'écran. Module pur.

export function ordinal(rank: number): string {
  return rank === 1 ? "1er" : `${rank}e`;
}

export function pointsLabel(points: number): string {
  return `${points} pt${points > 1 ? "s" : ""}`;
}

/** « (+2 places) », « (−1 place) », ou rien si le rang n'a pas bougé / est
 *  inconnu. */
export function rankDeltaLabel(delta: number | null): string {
  if (delta === null || delta === 0) return "";
  const places = Math.abs(delta);
  return `(${delta > 0 ? "+" : "−"}${places} place${places > 1 ? "s" : ""})`;
}

export function joinPseudos(players: { pseudo: string }[]): string {
  const names = players.map((player) => player.pseudo);
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}`;
}

function rankSentence(me: PersonalRecap): string | null {
  if (me.rank === null) return null;
  const place = ordinal(me.rank);
  if (me.rankDelta === null || me.rankDelta === 0) return `toujours ${place}`;
  return me.rankDelta > 0 ? `tu passes ${place} (▲${me.rankDelta})` : `tu recules ${place} (▼${-me.rankDelta})`;
}

/** « 1h », « 2h30 » (Europe/Paris). */
export function kickoffHour(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour}h${minute === "00" ? "" : minute}`;
}

export type PushText = { title: string; body: string };

/** Match du jour (DAILY_MATCH) publié ce matin, annoncé dans le push du récap
 *  pour ne jamais envoyer deux notifications à 10h (PR 4/4). */
export type DailyMatchAnnounce = {
  label: string;
  kickoffIso: string;
  /** Plusieurs matchs à pronostiquer le même jour (25/12 de la Christmas Cup) :
   *  tous les libellés, dans l'ordre du coup d'envoi. */
  labels?: string[];
};

function dailyMatchSentence(announce: DailyMatchAnnounce): string {
  if (announce.labels && announce.labels.length > 1) {
    return `${announce.labels.length} matchs du jour : ${announce.labels.join(", ")}, premier coup d'envoi à ${kickoffHour(announce.kickoffIso)}.`;
  }
  return `Match du jour : ${announce.label}, coup d'envoi à ${kickoffHour(announce.kickoffIso)}.`;
}

/** Push journalier, ou null s'il n'y a rien à dire à ce joueur (règle
 *  cadrée avec l'utilisateur : jamais de push vide). */
export function dailyPushText(
  me: PersonalRecap | null,
  todo: { matchesToPredict: number; firstKickoffIso: string | null; dailyMatch?: DailyMatchAnnounce | null }
): PushText | null {
  const parts: string[] = [];
  // L'annonce remplace la phrase « N match à pronostiquer » : en DAILY_MATCH
  // c'est le même match, en plus précis, et elle passe en premier.
  if (todo.dailyMatch) parts.push(dailyMatchSentence(todo.dailyMatch));
  if (me?.played) {
    const rank = rankSentence(me);
    parts.push(`Cette nuit : ${me.pointsGained > 0 ? `+${pointsLabel(me.pointsGained)}` : "0 pt"}${rank ? `, ${rank}` : ""}.`);
  }
  if (!todo.dailyMatch && todo.matchesToPredict > 0) {
    const count = todo.matchesToPredict;
    const kickoff = todo.firstKickoffIso ? `, premier coup d'envoi à ${kickoffHour(todo.firstKickoffIso)}` : "";
    parts.push(`${count} match${count > 1 ? "s" : ""} à pronostiquer${kickoff}.`);
  }
  if (parts.length === 0) return null;
  return { title: todo.dailyMatch ? "Match du jour" : "Ton récap du matin", body: parts.join(" ") };
}

function winnersSentence(top: RecapPlayer[], userId: string): string | null {
  if (top.length === 0) return null;
  const others = top.filter((player) => player.userId !== userId);
  const points = `+${pointsLabel(top[0].value)}`;
  if (others.length < top.length) {
    return others.length === 0
      ? `Tu remportes la semaine avec ${points} !`
      : `Tu remportes la semaine à égalité avec ${joinPseudos(others)} (${points}) !`;
  }
  return `${joinPseudos(top)} remporte${top.length > 1 ? "nt" : ""} la semaine (${points}).`;
}

/** Push hebdo : envoyé à tous les joueurs en push, y compris ceux qui n'ont
 *  pas joué de la semaine (relance). Null si la semaine est restée vide. */
export function weeklyPushText(
  recap: CompetitionRecap,
  me: PersonalRecap | null,
  userId: string,
  dailyMatch: DailyMatchAnnounce | null = null
): PushText | null {
  // Le lundi, le push hebdo porte aussi l'annonce du match du jour. Sans
  // activité dans la semaine, l'annonce part seule plutôt que rien.
  if (!recap.hasActivity) {
    return dailyMatch ? { title: "Match du jour", body: dailyMatchSentence(dailyMatch) } : null;
  }
  const parts: string[] = [];
  if (dailyMatch) parts.push(dailyMatchSentence(dailyMatch));
  if (me?.played) {
    const rank = rankSentence(me);
    parts.push(`${me.pointsGained > 0 ? `+${pointsLabel(me.pointsGained)}` : "0 pt"} cette semaine${rank ? `, ${rank}` : ""}.`);
  }
  const winners = winnersSentence(recap.topScorers, userId);
  if (winners) parts.push(winners);
  if (!me?.played) parts.push("À toi de jouer cette semaine !");
  return { title: "Ta semaine", body: parts.join(" ") };
}

/** Push du récap hebdo manuel (classement hebdo, lot 3) : champion(s) figé(s)
 *  de la semaine, puis le bilan du joueur ou une relance. `me` vient des deux
 *  snapshots de l'en-tête figé ; null = absent de la fin de semaine. */
export function weeklyChampionPushText(input: {
  champions: { userId: string; pseudo: string; points: number }[];
  me: { points: number; rank: number } | null;
  userId: string;
}): PushText {
  const { champions, me, userId } = input;
  const parts: string[] = [];
  const isChampion = champions.some((champion) => champion.userId === userId);
  if (champions.length === 0) {
    parts.push("Pas de champion cette semaine.");
  } else {
    const points = `+${pointsLabel(champions[0].points)}`;
    const others = champions.filter((champion) => champion.userId !== userId);
    if (isChampion) {
      parts.push(
        others.length === 0
          ? `Tu es champion de la semaine (${points}) !`
          : `Tu es co-champion de la semaine avec ${joinPseudos(others)} (${points}) !`,
      );
    } else {
      parts.push(
        champions.length === 1
          ? `${champions[0].pseudo} est champion de la semaine (${points}).`
          : `${joinPseudos(champions)} sont co-champions de la semaine (${points}).`,
      );
    }
  }
  if (!isChampion) {
    if (me && me.points > 0) parts.push(`Toi : +${pointsLabel(me.points)}, ${ordinal(me.rank)} de la semaine.`);
    else parts.push("À toi de jouer cette semaine !");
  }
  return { title: "Ta semaine", body: parts.join(" ") };
}

/** « 2 bons vainqueurs dont 1 écart exact · 1 pari gagné, 1 perdu ». */
export function personalDetail(me: PersonalRecap): string {
  const parts: string[] = [];
  if (me.correctWinners > 0) {
    const winners = `${me.correctWinners} bon${me.correctWinners > 1 ? "s" : ""} vainqueur${me.correctWinners > 1 ? "s" : ""}`;
    const exact =
      me.exactMargins > 0 ? ` dont ${me.exactMargins} écart${me.exactMargins > 1 ? "s" : ""} exact${me.exactMargins > 1 ? "s" : ""}` : "";
    parts.push(winners + exact);
  }
  const bets = me.betsWon + me.betsLost;
  if (bets > 0) {
    if (me.betsLost === 0) parts.push(`${me.betsWon} prono${me.betsWon > 1 ? "s" : ""} gagné${me.betsWon > 1 ? "s" : ""}`);
    else if (me.betsWon === 0) parts.push(`${me.betsLost} prono${me.betsLost > 1 ? "s" : ""} perdu${me.betsLost > 1 ? "s" : ""}`);
    else parts.push(`${me.betsWon} prono${me.betsWon > 1 ? "s" : ""} gagné${me.betsWon > 1 ? "s" : ""}, ${me.betsLost} perdu${me.betsLost > 1 ? "s" : ""}`);
  }
  return parts.join(" · ");
}

/** Proba d'un pari en pourcentage lisible (« 4 % », « < 1 % »). */
export function probaLabel(proba: number): string {
  const percent = proba * 100;
  return percent < 1 ? "< 1 %" : `${Math.round(percent)} %`;
}
