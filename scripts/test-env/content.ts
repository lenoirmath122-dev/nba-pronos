// Textes et profils FICTIFS de la version de test. Aucun ne vient d'un vrai joueur.

export type FakePlayer = {
  slug: string;
  pseudo: string;
  team: string;
  /** 0 à 1 : flair pour les vainqueurs et les écarts. */
  skill: number;
  /** 0 à 1 : part des matchs pronostiqués. */
  activity: number;
  /** 0 à 1 : part des matchs avec un bonus. */
  bets: number;
  bio?: string;
};

export const THOMAS = "thomas";

export const PLAYERS: FakePlayer[] = [
  { slug: THOMAS, pseudo: "Thomas", team: "BOS", skill: 0.66, activity: 0.96, bets: 0.6, bio: "Celtics depuis 2008. Je mets toujours un écart de 7." },
  { slug: "lea", pseudo: "Lea_du_Nord", team: "NYK", skill: 0.74, activity: 1, bets: 0.55, bio: "Réveil à 3 h, café à 3 h 02." },
  { slug: "karim", pseudo: "KarimFromDowntown", team: "OKC", skill: 0.72, activity: 0.98, bets: 0.65 },
  { slug: "ines", pseudo: "Ines33", team: "SAS", skill: 0.7, activity: 0.95, bets: 0.4, bio: "Team Wemby, évidemment." },
  { slug: "bastien", pseudo: "Bastos", team: "DEN", skill: 0.69, activity: 0.92, bets: 0.5 },
  { slug: "chloe", pseudo: "ChloeBuzzer", team: "LAL", skill: 0.67, activity: 0.94, bets: 0.3 },
  { slug: "yanis", pseudo: "Yaya_94", team: "PHI", skill: 0.65, activity: 0.9, bets: 0.7, bio: "Trust the process, même en demi." },
  { slug: "marion", pseudo: "Marion.B", team: "GSW", skill: 0.64, activity: 0.97, bets: 0.25 },
  { slug: "hugo", pseudo: "Hugo_Alley", team: "MIL", skill: 0.62, activity: 0.85, bets: 0.45 },
  { slug: "sofiane", pseudo: "Sof_13", team: "MIN", skill: 0.61, activity: 0.88, bets: 0.6 },
  { slug: "camille", pseudo: "CamCam", team: "CLE", skill: 0.6, activity: 0.9, bets: 0.2 },
  { slug: "antoine", pseudo: "Tonio le Pivot", team: "BOS", skill: 0.58, activity: 0.8, bets: 0.35, bio: "Je défends mieux que je ne pronostique." },
  { slug: "nadia", pseudo: "Nadia_Dunk", team: "ATL", skill: 0.57, activity: 0.86, bets: 0.4 },
  { slug: "lucas", pseudo: "LucasTroisPoints", team: "DAL", skill: 0.56, activity: 0.75, bets: 0.55 },
  { slug: "pauline", pseudo: "Popo", team: "MIA", skill: 0.55, activity: 0.82, bets: 0.15 },
  { slug: "mehdi", pseudo: "MehdiZone", team: "HOU", skill: 0.53, activity: 0.7, bets: 0.5 },
  { slug: "elodie", pseudo: "Elo_Rebond", team: "ORL", skill: 0.51, activity: 0.78, bets: 0.2 },
  { slug: "quentin", pseudo: "Quentin (le vrai)", team: "NYK", skill: 0.48, activity: 0.65, bets: 0.45 },
  { slug: "sarah", pseudo: "SarahCrossover", team: "LAL", skill: 0.46, activity: 0.6, bets: 0.3 },
  { slug: "gaetan", pseudo: "Papy Gaetan", team: "BOS", skill: 0.42, activity: 0.72, bets: 0.1, bio: "J'ai vu jouer Bird. Je ne comprends rien aux 3 points." },
];

export const ADMIN = { slug: "admin", pseudo: "Admin Panier" };

export const LEAGUES = [
  { slug: "potes", name: "Les potes du jeudi", owner: THOMAS, code: "JEUDI7", members: [THOMAS, "lea", "bastien", "chloe", "yanis", "marion", "antoine", "gaetan"] },
  { slug: "bureau", name: "Bureau du 3e", owner: "karim", code: "BUREAU", members: ["karim", "ines", "hugo", "camille", "nadia", "quentin"] },
];

/** [auteur, jours avant le jour J, heure de Paris, texte, réactions] */
export type ChatLine = [string, number, string, string, [string, string][]?];

export const GENERAL_CHAT: ChatLine[] = [
  ["karim", 6, "18:42", "Demies de conférence ce soir, enfin des séries serrées"],
  ["lea", 6, "18:47", "New York en 6. C'est dit, c'est écrit.", [["quentin", "🔥"], [THOMAS, "😂"]]],
  [THOMAS, 6, "18:51", "New York en vacances surtout"],
  ["quentin", 6, "19:03", "On en reparle à Madison Square Garden 😏"],
  ["pauline", 5, "08:12", "J'ai tout faux cette nuit. Tout. C'est presque un talent.", [["gaetan", "❤️"], ["hugo", "😂"], ["elodie", "😂"]]],
  ["marion", 5, "08:20", "Moi j'ai le vainqueur mais 14 points d'écart à côté"],
  ["bastien", 5, "08:31", "Quelqu'un sait comment l'écart est compté ? Ça rapporte même si on n'est pas pile dessus ?"],
  ["ines", 5, "08:36", "Oui, plus tu es près plus tu prends. Pile = 5 points, et ça descend jusqu'à 9 d'écart.", [["bastien", "👍"]]],
  ["gaetan", 4, "09:05", "De mon temps on gagnait 98 à 95 et on était contents"],
  ["yanis", 4, "09:11", "Papy a parlé", [["gaetan", "👍"], ["chloe", "😂"]]],
  ["sofiane", 4, "20:15", "Bonus du soir : Gobert au moins 12 rebonds. Venez pas pleurer."],
  ["lucas", 4, "20:22", "Je tente un truc à 25 points, ça passe ou ça casse"],
  ["lucas", 3, "07:58", "Ça a cassé.", [["sofiane", "😂"], ["mehdi", "😂"], ["lea", "😢"]]],
  ["nadia", 3, "12:40", "Le Journal de la nuit m'a mise dans la salle des brancards, je porte plainte", [["camille", "😂"], [THOMAS, "😂"]]],
  ["chloe", 3, "12:44", "C'est mérité 😇"],
  ["hugo", 2, "19:30", "Qui a mis San Antonio ce soir ?"],
  ["ines", 2, "19:31", "Moi. Toujours. Aucune objectivité."],
  ["antoine", 2, "19:48", "Pareil, Wembanyama à domicile je ne discute pas"],
  ["camille", 1, "08:25", "Petit matin tranquille, +12 et je grappille une place", [["marion", "👍"]]],
  ["karim", 1, "18:05", "Trois matchs cette nuit, pensez à valider avant de dormir"],
  ["elodie", 1, "18:09", "Merci, j'allais oublier !"],
  [THOMAS, 1, "18:20", "Pronos faits. Boston gagne à New York et on n'en parle plus."],
  ["lea", 1, "18:22", "Capture d'écran faite.", [["quentin", "🔥"], ["karim", "😂"], ["antoine", "😮"]]],
  ["lea", 0, "07:35", "Alors Thomas, bien dormi ?", [["quentin", "😂"], ["yanis", "😂"], ["marion", "🔥"]]],
  [THOMAS, 0, "07:52", "Ne me parlez pas", [["lea", "❤️"]]],
  ["mehdi", 0, "08:10", "2 partout dans cette série, c'est trop bon"],
];

export const LEAGUE_CHAT: ChatLine[] = [
  [THOMAS, 5, "12:05", "Bienvenue dans la ligue. Le dernier au classement paie sa tournée."],
  ["antoine", 5, "12:09", "Je commence à économiser alors"],
  ["chloe", 5, "12:12", "On compte à la fin des playoffs ou à la fin de la semaine ?"],
  [THOMAS, 5, "12:15", "Fin des playoffs, sinon Papy est ruiné", [["yanis", "😂"], ["gaetan", "😢"]]],
  ["bastien", 2, "21:40", "Quelqu'un regarde le match en direct cette nuit ?"],
  ["marion", 2, "21:44", "La première mi-temps, après je dors"],
  ["yanis", 0, "08:30", "On se voit jeudi ?", [[THOMAS, "👍"], ["lea", "👍"]]],
];

/** Fil privé ouvert par l'admin : c'est lui qui permet à Thomas d'écrire aux admins. */
export const ADMIN_THREAD: ChatLine[] = [
  ["admin", 3, "10:15", "Salut Thomas, c'est l'équipe Panier Ballon. Tu nous avais demandé pourquoi un de tes bonus avait été refusé : l'énoncé ne disait pas quelle statistique regarder. Précise le joueur, la stat et le nombre, et il passera."],
  [THOMAS, 3, "12:31", "Ah d'accord, je ferai plus précis. Merci !"],
  ["admin", 3, "12:40", "Avec plaisir. Si tu as une autre question, réponds ici."],
];
