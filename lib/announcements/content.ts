// Annonces d'une compétition (popup, message de lancement, présentation dans les
// règles) : forme, textes préremplis et contrôles. Module pur. La base revalide
// (fonction announcements_valid). Les textes saisis sont toujours affichés comme
// du texte simple.
import { z } from "zod";
import type { CompetitionType } from "@/lib/competitions/types";

/** Seules destinations possibles d'un bouton : des pages de l'appli. */
export const ANNOUNCEMENT_LINKS = {
  "/play": "Jouer",
  "/play/bracket": "Remplir le bracket",
  "/bracket": "Voir le bracket",
  "/regles": "Règles",
  "/leaderboard": "Classement",
} as const;
export type AnnouncementLink = keyof typeof ANNOUNCEMENT_LINKS;

const optionalDay = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/);
const oneLine = (max: number) => z.string().max(max).regex(/^[^\r\n]*$/);

const popupSchema = z.object({
  enabled: z.boolean(),
  title: oneLine(80),
  body: z.string().max(600),
  button: oneLine(30),
  href: z.enum(Object.keys(ANNOUNCEMENT_LINKS) as [AnnouncementLink, ...AnnouncementLink[]]),
  /** Vide : dès le lancement. */
  startsOn: optionalDay,
  /** Vide : jusqu'à la fin de la compétition (ou du bracket). */
  endsOn: optionalDay,
});

const launchSchema = z.object({
  enabled: z.boolean(),
  date: optionalDay,
  title: oneLine(80),
  body: z.string().max(600),
});

export const announcementsSchema = z.object({
  popup: popupSchema,
  launch: launchSchema,
  presentation: z.string().max(2000),
});
export type Announcements = z.infer<typeof announcementsSchema>;
export type PopupAnnouncement = Announcements["popup"];
export type LaunchAnnouncement = Announcements["launch"];

export function isBracketType(type: CompetitionType): boolean {
  return type !== "DAILY_MATCH";
}

/** Textes proposés au départ, popup et message désactivés. */
export function defaultAnnouncements(type: CompetitionType, name: string): Announcements {
  const title = (name.trim() || "La compétition").slice(0, 60);
  const bracket = isBracketType(type);
  return {
    popup: {
      enabled: false,
      title,
      body: bracket
        ? "Le bracket est ouvert : remplis-le avant le premier coup d'envoi."
        : "La compétition est ouverte : fais tes pronos sur les matchs du soir.",
      button: bracket ? "Remplir mon bracket" : "Faire mes pronos",
      href: bracket ? "/play/bracket" : "/play",
      startsOn: "",
      endsOn: "",
    },
    launch: {
      enabled: false,
      date: "",
      title: `${title} est lancée 🏀`,
      body: bracket
        ? "Le bracket est ouvert. Remplis-le avant le premier coup d'envoi !"
        : "Les premiers matchs sont ouverts. Viens faire tes pronos !",
    },
    presentation: bracket
      ? "Remplis le bracket avant le premier coup d'envoi, puis pronostique chaque match."
      : "Des matchs NBA à pronostiquer soir après soir : le vainqueur et l'écart.",
  };
}

/** Lecture tolérante d'une ligne de la base : contenu illisible = aucune annonce. */
export function readAnnouncements(raw: unknown): Announcements | null {
  const parsed = announcementsSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Dernier passage quotidien de la tâche d'envoi (vercel.json), en UTC. */
const LAST_PASS_UTC = "08:15:00";

/** Ce qui empêche d'enregistrer ou de lancer (`blocking`), et ce qu'il faut
 *  savoir (`warnings`). `today` = jour de Paris. */
export function checkAnnouncements(value: Announcements | null, today: string, nowMs: number = 0): { blocking: string[]; warnings: string[] } {
  const blocking: string[] = [];
  const warnings: string[] = [];
  const popup = value?.popup;
  const launch = value?.launch;

  if (popup?.enabled) {
    if (!popup.title.trim() || !popup.body.trim() || !popup.button.trim()) {
      blocking.push("Popup : titre, texte et bouton sont obligatoires.");
    }
    if (popup.startsOn && popup.endsOn && popup.endsOn < popup.startsOn) {
      blocking.push("Popup : la fin est avant le début.");
    } else if (popup.endsOn && popup.endsOn < today) {
      warnings.push("Popup : sa date de fin est passée, elle ne s'affichera pas.");
    }
  }
  if (launch?.enabled) {
    if (!launch.title.trim() || !launch.body.trim()) blocking.push("Message de lancement : titre et texte sont obligatoires.");
    if (!launch.date) blocking.push("Message de lancement : choisis sa date d'envoi.");
    else if (launch.date < today) blocking.push("Message de lancement : la date d'envoi est passée.");
    else if (launch.date === today && nowMs >= Date.parse(`${today}T${LAST_PASS_UTC}Z`)) {
      blocking.push("Message de lancement : l'envoi d'aujourd'hui est passé, choisis un autre jour.");
    } else if (launch.date === today) {
      warnings.push("Message de lancement prévu aujourd'hui : il part au passage du matin.");
    }
  }
  if (!popup?.enabled && !launch?.enabled) warnings.push("Ni popup ni message de lancement.");
  return { blocking, warnings };
}
