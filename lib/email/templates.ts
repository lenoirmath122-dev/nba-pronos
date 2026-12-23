import { SITE_URL } from "@/lib/seo";
// Modèles des e-mails planifiés (1B). Module pur : aucune lecture de base ni
// d'environnement, tout arrive en paramètre. Mise en page à tables, styles en
// ligne, une seule colonne de 560 px max : lisible dans Gmail, Outlook et
// Apple Mail sur téléphone.

export type EmailContent = { subject: string; html: string; text: string };

export type ResultLine = {
  /** « BOS 112 - 104 NYK ». */
  label: string;
  winnerCorrect: boolean;
  /** Écart pronostiqué − écart réel, en valeur absolue ; null si inconnu. */
  marginDiff: number | null;
  points: number;
};

export type NextMatch = { label: string; kickoff: string };

const NAVY = "#0B1F3A";
const ORANGE = "#F97316";
const MUTED = "#5B6B82";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** « 1h30 » est après minuit : on dit « cette nuit », pas « ce soir ». */
function when(kickoff: string): string {
  return Number.parseInt(kickoff, 10) < 6 ? "cette nuit" : "ce soir";
}

function pts(points: number): string {
  return `${points} pt${points > 1 ? "s" : ""}`;
}

type Layout = {
  preheader: string;
  title: string;
  paragraphs: string[];
  rows?: string[];
  buttonLabel: string;
  buttonUrl: string;
  footer: string;
};

function layout(input: Layout): string {
  const rows = (input.rows ?? [])
    .map(
      (row) =>
        `<tr><td style="padding:10px 0;border-top:1px solid #E4E9F0;font-size:15px;line-height:21px;color:${NAVY}">${escapeHtml(row)}</td></tr>`
    )
    .join("");
  const paragraphs = input.paragraphs
    .map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:23px;color:${NAVY}">${escapeHtml(p)}</p>`)
    .join("");
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(input.title)}</title></head>
<body style="margin:0;padding:0;background:#F3F5F9">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(input.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F5F9"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:12px">
<tr><td style="padding:20px 24px 0;font:700 15px Arial,Helvetica,sans-serif;color:${ORANGE}">Panier Ballon</td></tr>
<tr><td style="padding:8px 24px 0;font:700 22px/28px Arial,Helvetica,sans-serif;color:${NAVY}">${escapeHtml(input.title)}</td></tr>
<tr><td style="padding:14px 24px 0;font-family:Arial,Helvetica,sans-serif">${paragraphs}</td></tr>
${rows ? `<tr><td style="padding:0 24px 8px;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table></td></tr>` : ""}
<tr><td style="padding:12px 24px 24px"><a href="${escapeHtml(input.buttonUrl)}" style="display:inline-block;background:${ORANGE};color:#FFFFFF;font:700 16px Arial,Helvetica,sans-serif;text-decoration:none;padding:14px 22px;border-radius:8px">${escapeHtml(input.buttonLabel)}</a></td></tr>
<tr><td style="padding:16px 24px 22px;border-top:1px solid #E4E9F0;font:12px/18px Arial,Helvetica,sans-serif;color:${MUTED}">${input.footer}</td></tr>
</table></td></tr></table></body></html>`;
}

const DEFAULT_MANAGE_URL = `${SITE_URL}/profile/notifications`;

const PUSH_TITLE = "Recevoir les notifications sur ton téléphone à la place";
const PUSH_STEPS =
  "Installe l'app : sur iPhone, ouvre panierballon.fr dans Safari, touche Partager puis « Sur l'écran d'accueil » ; sur Android, menu ⋮ puis « Installer l'application ». Ouvre-la, puis va dans Profil › Notifications et choisis « Activées » sous « Sur ton téléphone ».";
const PUSH_NOTE = "Les e-mails de ce type s'arrêtent alors d'eux-mêmes.";

type FooterOptions = {
  /** Lien de désactivation en un clic de la catégorie ; null = aucun (relance). */
  unsubscribeUrl: string | null;
  manageUrl?: string;
  /** Bloc « passer au push » : omis quand le corps du mail l'explique déjà. */
  pushHelp?: boolean;
};

/** Pied commun des e-mails de jeu : pourquoi on écrit, gérer / couper, passer au push. */
function footer({ unsubscribeUrl, manageUrl = DEFAULT_MANAGE_URL, pushHelp = true }: FooterOptions): string {
  const base = "Panier Ballon · Gratuit, que des points, aucun argent réel · 15 ans et plus.";
  if (!unsubscribeUrl) return base;
  const links =
    `<a href="${escapeHtml(manageUrl)}" style="color:${MUTED}">Gérer mes notifications</a> · ` +
    `<a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED}">Me désinscrire de ces e-mails</a>`;
  const push = pushHelp
    ? `<br><br><strong style="color:${NAVY}">${escapeHtml(PUSH_TITLE)}</strong><br>${escapeHtml(PUSH_STEPS)} ${escapeHtml(PUSH_NOTE)}`
    : "";
  return `${base}<br>Tu reçois cet e-mail parce que tu participes à Panier Ballon. ${links}${push}`;
}

function plain(parts: string[], buttonLabel: string, buttonUrl: string, options: FooterOptions): string {
  const { unsubscribeUrl, manageUrl = DEFAULT_MANAGE_URL, pushHelp = true } = options;
  const lines = [...parts, "", `${buttonLabel} : ${buttonUrl}`];
  if (unsubscribeUrl) {
    lines.push(
      "",
      "Tu reçois cet e-mail parce que tu participes à Panier Ballon.",
      `Gérer mes notifications : ${manageUrl}`,
      `Me désinscrire de ces e-mails : ${unsubscribeUrl}`
    );
    if (pushHelp) lines.push("", PUSH_TITLE, PUSH_STEPS, PUSH_NOTE);
  }
  return lines.join("\n");
}

function resultLine(line: ResultLine): string {
  const verdict = !line.winnerCorrect
    ? "raté"
    : line.marginDiff === 0
      ? "bon vainqueur, écart exact"
      : "bon vainqueur";
  return `${line.label} : ${verdict} · +${pts(line.points)}`;
}

export type ResultEmailInput = {
  pseudo: string;
  pointsGained: number;
  rank: number | null;
  rankDelta: number | null;
  lines: ResultLine[];
  next: NextMatch | null;
  playUrl: string;
  unsubscribeUrl: string;
  manageUrl?: string;
  /** Édition du Journal de la nuit publiée (Lot 4) : l'e-mail y renvoie. `headline` = titre perso ou de la ligue. */
  journal?: { headline: string; url: string };
};

export function resultEmail(input: ResultEmailInput): EmailContent {
  const gained = input.pointsGained > 0;
  const subject = input.journal
    ? `Le Journal de la nuit : ${input.journal.headline}`.slice(0, 110)
    : gained
      ? `Tu as marqué ${pts(input.pointsGained)} cette nuit 🏀`
      : "Le résultat de tes pronos de cette nuit";
  const paragraphs = [
    gained ? `Salut ${input.pseudo}, belle nuit : +${pts(input.pointsGained)}.` : `Salut ${input.pseudo}, pas de points cette nuit.`,
  ];
  if (input.rank !== null) {
    const place = input.rank === 1 ? "1er" : `${input.rank}e`;
    const move =
      input.rankDelta === null || input.rankDelta === 0
        ? "inchangé"
        : input.rankDelta > 0
          ? `en hausse de ${input.rankDelta}`
          : `en baisse de ${-input.rankDelta}`;
    paragraphs.push(`Tu es ${place} au classement (${move}).`);
  }
  if (input.next) paragraphs.push(`${when(input.next.kickoff) === "ce soir" ? "Ce soir" : "Cette nuit"} : ${input.next.label}, coup d'envoi à ${input.next.kickoff}.`);
  const rows = input.lines.map(resultLine);
  // Avec un Journal publié, le bouton ouvre le Journal (qui propose le prochain prono) ;
  // le lien de jeu reste en texte brut.
  const journal = input.journal;
  if (journal) paragraphs.unshift(`📰 Le Journal de la nuit : ${journal.headline}`);
  const buttonLabel = journal ? "Lire le Journal de la nuit" : "Faire mon prono de ce soir";
  const buttonUrl = journal ? journal.url : input.playUrl;
  const footerOptions = { unsubscribeUrl: input.unsubscribeUrl, manageUrl: input.manageUrl };
  const extra = journal ? ["", `Faire mon prono de ce soir : ${input.playUrl}`] : [];
  return {
    subject,
    html: layout({
      preheader: paragraphs[0],
      title: journal ? "Le Journal de la nuit" : "Ton résultat du matin",
      paragraphs,
      rows,
      buttonLabel,
      buttonUrl,
      footer: footer(footerOptions),
    }),
    text: plain([...paragraphs, "", ...rows, ...extra], buttonLabel, buttonUrl, footerOptions),
  };
}

export type RelanceEmailInput = {
  pseudo: string;
  pointsPending: number;
  validateUrl: string;
};

export function relanceEmail(input: RelanceEmailInput): EmailContent {
  const gained = input.pointsPending > 0;
  const subject = gained
    ? `Tes pronos t'ont rapporté ${pts(input.pointsPending)}, valide ton compte`
    : "Valide ton compte pour jouer ce soir";
  const paragraphs = gained
    ? [
        `Salut ${input.pseudo}, tes pronos t'ont rapporté ${pts(input.pointsPending)}.`,
        "Valide ton compte pour les récupérer. Un clic suffit.",
      ]
    : [
        `Salut ${input.pseudo}, tes pronos de cette nuit n'ont pas rapporté de points.`,
        "Valide ton compte pour jouer ce soir. Un clic suffit.",
      ];
  const buttonLabel = "Valider mon compte";
  const note = `${footer({ unsubscribeUrl: null })} Cet e-mail est le seul rappel pour valider ton compte ; sans validation, tes pronos seront effacés au bout de 7 jours.`;
  return {
    subject,
    html: layout({ preheader: paragraphs[0], title: "Ton compte t'attend", paragraphs, buttonLabel, buttonUrl: input.validateUrl, footer: note }),
    text: plain([...paragraphs, "", "Sans validation, tes pronos seront effacés au bout de 7 jours."], buttonLabel, input.validateUrl, { unsubscribeUrl: null }),
  };
}

export type WeeklyPopupEmailInput = {
  pseudo: string;
  titre: string;
  /** Blocs déjà résolus (jetons remplacés par les pseudos), dans l'ordre d'affichage. */
  sections: { heading: string; text: string }[];
  /** Texte de repli (popup FALLBACK) : remplace les blocs. */
  repli: string | null;
  cta: string;
  playUrl: string;
  unsubscribeUrl: string;
  manageUrl?: string;
};

export function weeklyPopupEmail(input: WeeklyPopupEmailInput): EmailContent {
  const paragraphs = [`Salut ${input.pseudo}, le récap de la semaine est là.`];
  if (input.repli) paragraphs.push(input.repli);
  const rows = input.repli ? [] : input.sections.map((section) => `${section.heading} : ${section.text}`);
  if (input.cta) paragraphs.push(input.cta);
  const buttonLabel = "Faire mon prono de ce soir";
  const footerOptions = { unsubscribeUrl: input.unsubscribeUrl, manageUrl: input.manageUrl };
  return {
    subject: input.titre,
    html: layout({
      preheader: input.titre,
      title: input.titre,
      paragraphs,
      rows,
      buttonLabel,
      buttonUrl: input.playUrl,
      footer: footer(footerOptions),
    }),
    text: plain([...paragraphs, "", ...rows], buttonLabel, input.playUrl, footerOptions),
  };
}

export type ReminderEmailInput = {
  pseudo: string;
  matchLabel: string;
  kickoff: string;
  /** Part de pronos pour l'équipe à domicile, 0..100 ; null sous le seuil d'affichage. */
  homeSharePercent: number | null;
  homeAbbreviation: string;
  awayAbbreviation: string;
  /** Autres matchs encore à pronostiquer ce soir (le rappel est unique par soir). */
  others?: NextMatch[];
  playUrl: string;
  unsubscribeUrl: string;
  manageUrl?: string;
};

export function reminderEmail(input: ReminderEmailInput): EmailContent {
  const subject = `${input.matchLabel} ${when(input.kickoff)}, ton prono ?`;
  const paragraphs = [
    `Salut ${input.pseudo}, ${input.matchLabel} ${when(input.kickoff)}, coup d'envoi à ${input.kickoff}.`,
    "Tu n'as pas encore fait ton prono.",
  ];
  if (input.homeSharePercent !== null) {
    paragraphs.push(
      `Pour l'instant : ${input.homeSharePercent} % pour ${input.homeAbbreviation}, ${100 - input.homeSharePercent} % pour ${input.awayAbbreviation}.`
    );
  }
  const rows = (input.others ?? []).map((match) => `Aussi : ${match.label}, coup d'envoi à ${match.kickoff}`);
  const buttonLabel = "Faire mon prono";
  const footerOptions = { unsubscribeUrl: input.unsubscribeUrl, manageUrl: input.manageUrl };
  return {
    subject,
    html: layout({
      preheader: paragraphs[0],
      title: "Ton prono du soir t'attend",
      paragraphs,
      rows,
      buttonLabel,
      buttonUrl: input.playUrl,
      footer: footer(footerOptions),
    }),
    text: plain([...paragraphs, ...(rows.length > 0 ? ["", ...rows] : [])], buttonLabel, input.playUrl, footerOptions),
  };
}

const IOS_STEPS =
  "Sur iPhone : ouvre panierballon.fr dans Safari, touche Partager puis « Sur l'écran d'accueil ». Ouvre ensuite l'app depuis cette nouvelle icône et touche « Activer les notifications » en haut de l'Accueil.";
const ANDROID_STEPS =
  "Sur Android ou ordinateur : touche « Activer les notifications » en haut de l'Accueil, puis « Autoriser ».";

export type NotifHelpEmailInput = {
  pseudo: string;
  appUrl: string;
  unsubscribeUrl: string;
};

/** Lendemain de l'inscription, joueur sans notification push. */
export function notifHelpEmail(input: NotifHelpEmailInput): EmailContent {
  const subject = "Ne rate plus un match sur Panier Ballon 🏀";
  const paragraphs = [
    `Salut ${input.pseudo} ! Les pronos ferment au début des matchs, et ça se joue souvent la nuit. Active les notifications pour recevoir le rappel avant la fermeture et tes résultats le matin.`,
    IOS_STEPS,
    ANDROID_STEPS,
  ];
  const buttonLabel = "Ouvrir Panier Ballon";
  return {
    subject,
    html: layout({
      preheader: "Active les notifications pour recevoir le rappel avant la fermeture des pronos.",
      title: "Active tes notifications",
      paragraphs,
      buttonLabel,
      buttonUrl: input.appUrl,
      footer: footer({ unsubscribeUrl: input.unsubscribeUrl, pushHelp: false }),
    }),
    text: plain(paragraphs, buttonLabel, input.appUrl, { unsubscribeUrl: input.unsubscribeUrl, pushHelp: false }),
  };
}

export type ChatMessageEmailInput = {
  pseudo: string;
  authorPseudo: string;
  /** Aperçu déjà tronqué du message. */
  preview: string;
  chatUrl: string;
  unsubscribeUrl: string;
};

/** Message privé reçu par un joueur sans notification push. */
export function chatMessageEmail(input: ChatMessageEmailInput): EmailContent {
  const subject = "Tu as un message dans le chat Panier Ballon 💬";
  const quote = `${input.authorPseudo} : « ${input.preview} »`;
  const paragraphs = [
    `${input.authorPseudo} t'a écrit en privé dans le chat Panier Ballon. Active les notifications pour ne plus louper un message, ni la fermeture des pronos.`,
    quote,
    IOS_STEPS,
    ANDROID_STEPS,
  ];
  const buttonLabel = "Lire le message";
  return {
    subject,
    html: layout({
      preheader: quote,
      title: "Un message t'attend",
      paragraphs,
      buttonLabel,
      buttonUrl: input.chatUrl,
      footer: footer({ unsubscribeUrl: input.unsubscribeUrl, pushHelp: false }),
    }),
    text: plain(paragraphs, buttonLabel, input.chatUrl, { unsubscribeUrl: input.unsubscribeUrl, pushHelp: false }),
  };
}

export type LaunchEmailInput = {
  pseudo: string;
  matchLabel: string;
  kickoff: string;
  playUrl: string;
  unsubscribeUrl: string;
  manageUrl?: string;
};

/** Lancement de la Christmas Cup (envoi unique du 17/12/2026), joueurs sans push. */
export function launchEmail(input: LaunchEmailInput): EmailContent {
  const subject = "La Christmas Cup commence ce soir 🎄🏀";
  const paragraphs = [
    `Salut ${input.pseudo}, la Christmas Cup commence ce soir et il est encore temps de faire tes pronos !`,
    `Premier match : ${input.matchLabel}, coup d'envoi à ${input.kickoff} cette nuit. Les pronos ferment au coup d'envoi.`,
    "Ensuite, un match par soir jusqu'au 23, puis 5 matchs le jour de Noël.",
  ];
  const buttonLabel = "Faire mes pronos";
  const footerOptions = { unsubscribeUrl: input.unsubscribeUrl, manageUrl: input.manageUrl };
  return {
    subject,
    html: layout({
      preheader: `${input.matchLabel} cette nuit : il est encore temps de faire tes pronos.`,
      title: "C'est parti pour la Christmas Cup",
      paragraphs,
      buttonLabel,
      buttonUrl: input.playUrl,
      footer: footer(footerOptions),
    }),
    text: plain(paragraphs, buttonLabel, input.playUrl, footerOptions),
  };
}

export type AdminBroadcastEmailInput = {
  pseudo: string;
  title: string;
  body: string;
  /** Texte plus long pour l'e-mail ; à défaut, le texte du push. */
  emailBody: string | null;
  url: string;
  /** null = message important : aucune désinscription. */
  unsubscribeUrl: string | null;
  manageUrl?: string;
};

/** Message envoyé depuis l'admin (chantier NOTIFS_ADMIN). */
export function adminBroadcastEmail(input: AdminBroadcastEmailInput): EmailContent {
  const text = input.emailBody?.trim() || input.body;
  const paragraphs = [
    `Salut ${input.pseudo},`,
    ...text
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean),
  ];
  const buttonLabel = "Ouvrir Panier Ballon";
  // Pas de bloc « passer au push » : ces messages peuvent arriver sur les deux canaux.
  const footerOptions = { unsubscribeUrl: input.unsubscribeUrl, manageUrl: input.manageUrl, pushHelp: false };
  return {
    subject: input.title,
    html: layout({
      preheader: input.body,
      title: input.title,
      paragraphs,
      buttonLabel,
      buttonUrl: input.url,
      footer: footer(footerOptions),
    }),
    text: plain(paragraphs, buttonLabel, input.url, footerOptions),
  };
}
