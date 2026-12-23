// Version de test (branche `test-utilisateurs`, test.panierballon.fr).
// Tout est conditionné à NEXT_PUBLIC_TEST_ENV=1 : sans cette variable, l'appli
// se comporte exactement comme en production. Voir
// Cadrage/Suivi/chantiers/CHANTIER_VERSION_TEST.md.

/** Seule base que la version de test a le droit de joindre. */
export const TEST_SUPABASE_REF = "oagqjpkcfzosinsslcga";
export const TEST_SUPABASE_HOST = `${TEST_SUPABASE_REF}.supabase.co`;
export const TEST_BRANCH = "test-utilisateurs";
export const TEST_SITE_URL = "https://test.panierballon.fr";

export function isTestEnv(): boolean {
  return process.env.NEXT_PUBLIC_TEST_ENV === "1";
}

export type GuardEnv = {
  [name: string]: string | undefined;
  NEXT_PUBLIC_TEST_ENV?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  VERCEL_ENV?: string;
  VERCEL_GIT_COMMIT_REF?: string;
};

/** Arrête le build ou le démarrage si la version de test n'est pas isolée.
 *  Refuse aussi le mode test sur un déploiement de production. */
export function assertTestIsolation(env: GuardEnv): void {
  const flagged = env.NEXT_PUBLIC_TEST_ENV === "1";
  const onTestBranch = env.VERCEL_GIT_COMMIT_REF === TEST_BRANCH;
  if (!flagged && !onTestBranch) return;
  if (env.VERCEL_ENV === "production") {
    throw new Error("Version de test : interdite sur un déploiement de production.");
  }
  if (!flagged) {
    throw new Error("Branche de test : NEXT_PUBLIC_TEST_ENV=1 est obligatoire.");
  }
  let host: string | null = null;
  try {
    host = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "").host;
  } catch {
    // URL absente ou invalide : refusée ci-dessous.
  }
  if (host !== TEST_SUPABASE_HOST) {
    throw new Error("Version de test : la base configurée n'est pas la base de test. Arrêt.");
  }
}

/** Double authentification de l'admin. Coupée le 23/12/2026 sur le SITE DE TEST
 *  seulement (demande de l'utilisateur, le temps des essais) ; à remettre avant
 *  d'inviter les vrais testeurs, et à ne jamais reporter hors de
 *  `test-utilisateurs`. Exigée dès qu'un des trois critères manque. */
export function isAdminMfaRequired(env: GuardEnv = process.env): boolean {
  if (env.NEXT_PUBLIC_TEST_ENV !== "1" || env.VERCEL_ENV === "production") return true;
  try {
    return new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "").host !== TEST_SUPABASE_HOST;
  } catch {
    return true;
  }
}
