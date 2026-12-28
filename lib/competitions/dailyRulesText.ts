// Deux paragraphes de /regles pour un « Match du jour », déduits des réglages
// réels de la compétition (tirage, période, fenêtre d'apparition, soirs sans
// match, plusieurs matchs par soir). Module pur.
import { resolveCompetitionSettings, type CompetitionSettingsRow } from "./settings";

const DAY_MS = 86_400_000;

function frenchDay(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

export function dailyRulesText(row: CompetitionSettingsRow | null | undefined, severalPerNight: boolean): [string, string] {
  const { publication, draw } = resolveCompetitionSettings(row);
  const { firstDay, lastDay, offDays, randomDraw } = draw;
  const picked = randomDraw ? "tiré au hasard" : "choisi par l'équipe";
  const what = severalPerNight
    ? `des matchs NBA ${randomDraw ? "tirés au hasard" : "choisis par l'équipe"} chaque soir : ce sont les seuls sur lesquels tu joues`
    : `un match NBA ${picked} chaque soir : c'est le seul sur lequel tu joues ce jour-là`;
  const off = offDays.filter((d) => d >= firstDay && d <= lastDay);
  const except =
    off.length === 0
      ? ""
      : off.length <= 3
        ? ` Pas de match le ${off.map(frenchDay).join(", le ")}.`
        : " Certains soirs sont sans match.";
  const first = `Du ${frenchDay(firstDay)} au ${frenchDay(lastDay)}, ${what}.${except} Les points s'additionnent dans un classement cumulé jusqu'à la fin de la compétition.`;

  const length = Math.round((Date.parse(lastDay) - Date.parse(firstDay)) / DAY_MS) + 1;
  const visible =
    publication.windowDays >= length
      ? "Tous les matchs sont visibles dès leur publication."
      : publication.windowDays === 1
        ? "Les matchs d'un jour apparaissent le matin même à 10h, heure de Paris."
        : `Tu vois les matchs des ${publication.windowDays} prochains jours : chaque matin à 10h, heure de Paris, ceux d'un jour de plus apparaissent.`;
  return [
    first,
    `${visible} Rien ne t'oblige à venir tous les jours : tu peux pronostiquer plusieurs matchs d'un coup, tant que leur coup d'envoi n'est pas passé.`,
  ];
}
