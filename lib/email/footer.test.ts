import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { reminderEmail, resultEmail } from "./templates";

const reminder = reminderEmail({
  pseudo: "Tom",
  matchLabel: "BOS - NYK",
  kickoff: "22h",
  homeSharePercent: null,
  homeAbbreviation: "BOS",
  awayAbbreviation: "NYK",
  others: [{ label: "LAL - DEN", kickoff: "1h30" }],
  playUrl: "https://panierballon.fr/play?utm_source=email",
  unsubscribeUrl: "https://panierballon.fr/api/email/unsubscribe?token=t",
  manageUrl: "https://panierballon.fr/profile/notifications",
});

describe("pied de page commun", () => {
  it("explique pourquoi, permet de gérer et de couper, et donne la procédure push", () => {
    for (const part of [reminder.html, reminder.text]) {
      expect(part).toContain("Tu reçois cet e-mail parce que tu participes à Panier Ballon");
      expect(part).toContain("Recevoir les notifications sur ton téléphone à la place");
      expect(part).toContain("Sur l'écran d'accueil");
      expect(part).toContain("Installer l'application");
      expect(part).toContain("Sur ton téléphone");
      expect(part).toContain("s'arrêtent alors d'eux-mêmes");
    }
    expect(reminder.html).toContain('href="https://panierballon.fr/profile/notifications"');
    expect(reminder.html).toContain("Gérer mes notifications");
    expect(reminder.text).toContain("Me désinscrire de ces e-mails : https://panierballon.fr/api/email/unsubscribe?token=t");
  });

  it("le rappel liste les autres matchs à pronostiquer et n'emploie jamais « pari »", () => {
    expect(reminder.text).toContain("Aussi : LAL - DEN, coup d'envoi à 1h30");
    expect(reminder.text.toLowerCase()).not.toMatch(/\bpari/);
  });

  it("le résultat porte le même pied", () => {
    const mail = resultEmail({
      pseudo: "Tom",
      pointsGained: 3,
      rank: 1,
      rankDelta: 2,
      lines: [],
      next: null,
      playUrl: "https://panierballon.fr/play",
      unsubscribeUrl: "https://x/u",
    });
    expect(mail.subject).toBe("Tu as marqué 3 pts cette nuit 🏀");
    expect(mail.html).toContain("Recevoir les notifications sur ton téléphone à la place");
    expect(mail.html).toContain("https://panierballon.fr/profile/notifications");
  });
});

describe("migration 20261218090000_email_notifications.sql", () => {
  const sql = readFileSync("supabase/migrations/20261218090000_email_notifications.sql", "utf8");
  const live = sql.split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n");

  it("respecte le refus explicite, garde un rappel activé volontairement et ne crée aucun opt-in news", () => {
    expect(live).toContain("set email_reminders_enabled = email_reminders_enabled or email_results_enabled");
    expect(live).toContain("email_chat_enabled = email_results_enabled");
    expect(live).toContain("add column if not exists email_news_enabled boolean not null default false");
    expect(live).not.toMatch(/update public\.users[^;]*email_news_enabled\s*=\s*true/);
    expect(live).toContain("alter column email_reminders_enabled set default true");
  });

  it("change l'unicité du journal et documente le retour arrière", () => {
    expect(live).toContain("unique (user_id, kind, ref_key)");
    expect(live).toContain("drop constraint if exists email_log_user_id_send_date_key");
    expect(live).not.toContain("email_log_one_relance");
    expect(sql).toContain("RETOUR ARRIÈRE");
    expect(sql).toContain("set default false");
  });
});
