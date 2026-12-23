import { describe, expect, it } from "vitest";
import { isAdminMfaRequired, TEST_SUPABASE_HOST } from "./config";

const test = {
  NEXT_PUBLIC_TEST_ENV: "1",
  NEXT_PUBLIC_SUPABASE_URL: `https://${TEST_SUPABASE_HOST}`,
  VERCEL_ENV: "preview",
};

describe("double authentification de l'admin", () => {
  it("coupée sur le site de test seulement", () => {
    expect(isAdminMfaRequired(test)).toBe(false);
  });

  it.each([
    ["sans le mode test", { ...test, NEXT_PUBLIC_TEST_ENV: undefined }],
    ["en production", { ...test, VERCEL_ENV: "production" }],
    ["avec une autre base", { ...test, NEXT_PUBLIC_SUPABASE_URL: "https://autre.supabase.co" }],
    ["sans base", { ...test, NEXT_PUBLIC_SUPABASE_URL: undefined }],
    ["sans rien", {}],
  ])("exigée %s", (_, env) => {
    expect(isAdminMfaRequired(env)).toBe(true);
  });
});
