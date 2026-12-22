import { describe, expect, it, vi } from "vitest";
import { TEST_SUPABASE_HOST, assertTestIsolation } from "./config";
import { allowedHosts, guardFetch } from "./outbound";
import { evaluateBet, type SimContext } from "./simulateBetRules";

const testUrl = `https://${TEST_SUPABASE_HOST}`;

describe("assertTestIsolation", () => {
  it("ne fait rien hors version de test", () => {
    expect(() => assertTestIsolation({ NEXT_PUBLIC_SUPABASE_URL: "https://autre.supabase.co", VERCEL_ENV: "production" })).not.toThrow();
  });
  it("accepte la seule base de test", () => {
    expect(() => assertTestIsolation({ NEXT_PUBLIC_TEST_ENV: "1", NEXT_PUBLIC_SUPABASE_URL: testUrl })).not.toThrow();
  });
  it.each([
    { NEXT_PUBLIC_TEST_ENV: "1", NEXT_PUBLIC_SUPABASE_URL: "https://lcldekiwinggyqgbmlwc.supabase.co" },
    { NEXT_PUBLIC_TEST_ENV: "1", NEXT_PUBLIC_SUPABASE_URL: `${testUrl}.exemple.com` },
    { NEXT_PUBLIC_TEST_ENV: "1" },
    { NEXT_PUBLIC_TEST_ENV: "1", NEXT_PUBLIC_SUPABASE_URL: testUrl, VERCEL_ENV: "production" },
    { VERCEL_GIT_COMMIT_REF: "test-utilisateurs", NEXT_PUBLIC_SUPABASE_URL: testUrl },
  ])("refuse %o", (env) => {
    expect(() => assertTestIsolation(env)).toThrow();
  });
});

describe("guardFetch", () => {
  it("refuse le cache Vercel partagé entre préversions, laisse le site s'appeler lui-même", async () => {
    const original = vi.fn(async () => new Response("ok")) as unknown as typeof fetch;
    const guarded = guardFetch(original, allowedHosts({ VERCEL_URL: "un-deploiement.vercel.app", SUSPENSE_CACHE_URL: "dub1.suspense-cache.vercel-infra.com" }));
    await expect(guarded("https://dub1.suspense-cache.vercel-infra.com/v1/x")).rejects.toThrow("bloqué");
    await expect(guarded("https://un-deploiement.vercel.app/play")).resolves.toBeInstanceOf(Response);
  });

  it("bloque la production et les services externes, laisse passer la base de test", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const original = vi.fn(async () => new Response("ok"));
    const guarded = guardFetch(original as unknown as typeof fetch, allowedHosts({}));
    for (const url of [
      "https://lcldekiwinggyqgbmlwc.supabase.co/rest/v1/users",
      "https://api.resend.com/emails",
      "https://api.anthropic.com/v1/messages",
      "https://panierballon.fr/",
    ]) {
      await expect(guarded(url)).rejects.toThrow("bloqué");
    }
    expect(original).not.toHaveBeenCalled();
    await guarded(`${testUrl}/rest/v1/teams`);
    expect(original).toHaveBeenCalledOnce();
  });
});

describe("evaluateBet", () => {
  const context: SimContext = {
    scope: "MATCH",
    teams: [
      { id: "bos", name: "Boston Celtics", tricode: "BOS" },
      { id: "mia", name: "Miami Heat", tricode: "MIA" },
    ],
    players: [
      { id: 1, firstName: "Jayson", familyName: "Tatum", tricode: "BOS", avg: { pts: 27, reb: 8.5, ast: 5, fg3m: 3.2 } },
      { id: 2, firstName: "Bam", familyName: "Adebayo", tricode: "MIA", avg: { pts: 18, reb: 10, ast: 4 } },
      { id: 3, firstName: "Nikola", familyName: "Jokić", tricode: "DEN", avg: { pts: 29, reb: 12, ast: 10 } },
    ],
  };
  const run = (text: string) => evaluateBet(text, context);

  it("calcule une stat de joueur, plus dure quand le seuil monte", () => {
    const easy = run("Tatum marque au moins 20 points");
    const hard = run("Jayson Tatum marque plus de 40 points");
    expect(easy).toMatchObject({ kind: "CALCULATED", stat: "pts", threshold: 20, comparison: "OVER" });
    expect(hard).toMatchObject({ kind: "CALCULATED", threshold: 40, comparison: "OVER" });
    if (easy.kind === "CALCULATED" && hard.kind === "CALCULATED") expect(easy.proba).toBeGreaterThan(hard.proba);
  });
  it("ne prend pas « à 3 points » pour un seuil", () => {
    expect(run("Tatum met 5 paniers à 3 points")).toMatchObject({ stat: "fg3m", threshold: 5 });
  });
  it("traite les duels", () => {
    expect(run("Tatum marque plus de points qu'Adebayo")).toMatchObject({ kind: "CALCULATED", category: "HEAD_TO_HEAD" });
  });
  it("signale un joueur absent du match, malgré les accents", () => {
    expect(run("Jokic fait un triple-double").kind).toBe("PLAYER_NOT_IN_MATCH");
  });
  it("demande une précision quand c'est vague", () => {
    expect(run("Plus de 10 rebonds").kind).toBe("VAGUE");
    expect(run("Tatum va être énorme").kind).toBe("VAGUE");
  });
  it("laisse le reste à l'admin", () => {
    expect(run("Un spectateur envahit le terrain").kind).toBe("ADMIN");
  });
});
