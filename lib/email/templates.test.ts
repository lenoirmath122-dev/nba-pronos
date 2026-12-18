import { describe, expect, it } from "vitest";
import { escapeHtml, relanceEmail, reminderEmail, resultEmail } from "@/lib/email/templates";

describe("resultEmail", () => {
  const base = {
    pseudo: "Tom",
    pointsGained: 20,
    rank: 3,
    rankDelta: 2,
    lines: [{ label: "BOS 112 - 104 NYK", winnerCorrect: true, marginDiff: 0, points: 20 }],
    next: { label: "LAL - DEN", kickoff: "3h" },
    playUrl: "https://panierballon.fr/play",
    unsubscribeUrl: "https://panierballon.fr/api/email/unsubscribe?token=x",
  };

  it("avec un Journal publié : objet, titre et bouton renvoient vers le Journal (lien « email »), le lien de jeu reste en texte", () => {
    const url = "https://panierballon.fr/home?journal=email&utm_source=email";
    const mail = resultEmail({ ...base, journal: { headline: "Ta nuit en or", url } });
    expect(mail.subject).toBe("Le Journal de la nuit : Ta nuit en or");
    expect(mail.text).toContain("📰 Le Journal de la nuit : Ta nuit en or");
    expect(mail.text).toContain(`Lire le Journal de la nuit : ${url}`);
    expect(mail.text).toContain("Faire mon prono de ce soir : https://panierballon.fr/play");
    expect(mail.html).toContain("Lire le Journal de la nuit");
    expect(mail.html).toContain("journal=email&amp;utm_source=email");
    // Sans Journal : l'e-mail d'avant, inchangé.
    const plain = resultEmail(base);
    expect(plain.subject).toContain("20 pts");
    expect(plain.html).toContain("Faire mon prono de ce soir");
    expect(plain.text).not.toContain("Journal");
  });

  it("annonce les points dans le sujet et détaille chaque prono", () => {
    const mail = resultEmail(base);
    expect(mail.subject).toContain("20 pts");
    expect(mail.text).toContain("BOS 112 - 104 NYK : bon vainqueur, écart exact · +20 pts");
    expect(mail.text).toContain("Tu es 3e au classement (en hausse de 2)");
    expect(mail.text).toContain("LAL - DEN");
  });

  it("garde un sujet neutre sans point et contient le lien de désinscription", () => {
    const mail = resultEmail({ ...base, pointsGained: 0, lines: [{ label: "A 1 - 2 B", winnerCorrect: false, marginDiff: null, points: 0 }] });
    expect(mail.subject).not.toContain("rapporté");
    expect(mail.text).toContain("A 1 - 2 B : raté · +0 pt");
    expect(mail.html).toContain("Me désinscrire");
    expect(mail.html).toContain("Profil › Notifications");
    expect(mail.text).toContain("Profil › Notifications");
  });

  it("échappe le pseudo dans le HTML", () => {
    const mail = resultEmail({ ...base, pseudo: "<b>x</b>" });
    expect(mail.html).not.toContain("<b>x</b>");
    expect(mail.html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});

describe("relanceEmail", () => {
  it("propose de récupérer les points s'il y en a", () => {
    const mail = relanceEmail({ pseudo: "Tom", pointsPending: 20, validateUrl: "https://panierballon.fr/v" });
    expect(mail.subject).toContain("20 pts");
    expect(mail.text).toContain("récupérer");
  });

  it("propose de jouer ce soir sans point", () => {
    const mail = relanceEmail({ pseudo: "Tom", pointsPending: 0, validateUrl: "https://panierballon.fr/v" });
    expect(mail.text).toContain("jouer ce soir");
    expect(mail.html).not.toContain("Me désinscrire");
  });
});

describe("reminderEmail", () => {
  const base = {
    pseudo: "Tom",
    matchLabel: "LAL - DEN",
    kickoff: "3h",
    homeSharePercent: 62,
    homeAbbreviation: "LAL",
    awayAbbreviation: "DEN",
    playUrl: "https://panierballon.fr/play",
    unsubscribeUrl: "https://panierballon.fr/api/email/unsubscribe?token=x",
  };

  it("affiche la répartition quand elle est connue", () => {
    expect(reminderEmail(base).text).toContain("62 % pour LAL, 38 % pour DEN");
  });

  it("dit « cette nuit » pour un coup d'envoi après minuit et « ce soir » sinon", () => {
    expect(reminderEmail(base).subject).toBe("LAL - DEN cette nuit, ton prono ?");
    expect(reminderEmail({ ...base, kickoff: "21h30" }).subject).toBe("LAL - DEN ce soir, ton prono ?");
  });

  it("omet la répartition sous le seuil", () => {
    expect(reminderEmail({ ...base, homeSharePercent: null }).text).not.toContain("%");
  });

  it("rappelle le réglage dans l'app", () => {
    expect(reminderEmail(base).text).toContain("Profil › Notifications");
  });
});

describe("escapeHtml", () => {
  it("échappe les caractères sensibles", () => {
    expect(escapeHtml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });
});
