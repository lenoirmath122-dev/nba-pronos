// requestLoginLink() doit répondre pareil que l'adresse soit inscrite ou non,
// tout en gardant le message d'erreur pour une vraie panne d'envoi.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { AuthApiError } from "@supabase/supabase-js";
import { requestLoginLink } from "./guest";

const signInWithOtp = vi.fn();
const rateLimitMock = vi.fn();

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/supabase/server", () => ({ getServerClient: async () => ({ auth: { signInWithOtp } }) }));
vi.mock("@/lib/supabase/service", () => ({ getServiceClient: vi.fn() }));
vi.mock("@/lib/auth/anonRateLimit", () => ({ checkAnonRateLimit: () => rateLimitMock() }));
vi.mock("@/lib/metaPixel/mark", () => ({ markFirstPronoIfFirst: vi.fn() }));
vi.mock("@/lib/funnel/record", () => ({ currentVisitorId: vi.fn(), trackAccountCreated: vi.fn() }));
vi.mock("@/lib/push/notifyAdminsNewSignup", () => ({ notifyAdminsNewSignup: vi.fn() }));

const SEND_ERROR = "Impossible d'envoyer l'e-mail pour le moment. Réessaie dans un instant.";

function supabaseAnswers(error: AuthApiError | null) {
  signInWithOtp.mockResolvedValue({ data: { user: null, session: null }, error });
}

describe("requestLoginLink", () => {
  beforeEach(() => {
    signInWithOtp.mockReset();
    rateLimitMock.mockReset().mockResolvedValue(true);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("adresse connue : succès, sans jamais créer de compte", async () => {
    supabaseAnswers(null);

    expect(await requestLoginLink(" Joueur@Example.com ")).toEqual({ ok: true });
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: "joueur@example.com",
      options: { shouldCreateUser: false, emailRedirectTo: "http://localhost:3000/auth/callback" },
    });
  });

  it("adresse inconnue : même réponse que pour une adresse connue", async () => {
    supabaseAnswers(new AuthApiError("Signups not allowed for otp", 422, "otp_disabled"));

    expect(await requestLoginLink("inconnu@example.com")).toEqual({ ok: true });
  });

  it("deux demandes rapprochées sur une adresse connue : même réponse aussi", async () => {
    supabaseAnswers(
      new AuthApiError(
        "For security purposes, you can only request this after 42 seconds.",
        429,
        "over_email_send_rate_limit"
      )
    );

    expect(await requestLoginLink("joueur@example.com")).toEqual({ ok: true });
  });

  it.each([
    ["envoi en échec", new AuthApiError("Error sending magic link email", 500, "unexpected_failure")],
    ["quota global d'e-mails", new AuthApiError("email rate limit exceeded", 429, "over_email_send_rate_limit")],
    ["erreur sans code", new AuthApiError("Bad gateway", 502, undefined)],
  ])("vraie panne (%s) : message d'erreur conservé", async (_label, error) => {
    supabaseAnswers(error);

    expect(await requestLoginLink("joueur@example.com")).toEqual({ ok: false, error: SEND_ERROR });
  });

  it("trop de tentatives : Supabase n'est pas appelé", async () => {
    rateLimitMock.mockResolvedValue(false);

    expect((await requestLoginLink("joueur@example.com")).ok).toBe(false);
    expect(signInWithOtp).not.toHaveBeenCalled();
  });
});
