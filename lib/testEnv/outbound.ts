import { TEST_SITE_URL, TEST_SUPABASE_HOST } from "./config";

// Coupe-circuit des sorties réseau du serveur : seules la base de test et la
// version de test elle-même sont joignables. Highlightly, Resend, Anthropic,
// Cloud Run, GitHub, Sentry, TrashTalk et la base de production sont refusés.

function hostOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value.includes("://") ? value : `https://${value}`).hostname;
  } catch {
    return null;
  }
}

// Cache de données de Vercel (unstable_cache) : commun à TOUTES les préversions du
// projet, or les autres lisent la base de production. Volontairement refusé, sans
// trace dans les journaux ; Next lit alors la base à chaque fois (cf. cacheMaxMemorySize).
const SHARED_CACHE = /(^|\.)suspense-cache\.vercel-infra\.com$/;

export function allowedHosts(env: Record<string, string | undefined> = process.env): Set<string> {
  const hosts = [
    TEST_SUPABASE_HOST,
    hostOf(TEST_SITE_URL),
    "localhost",
    "127.0.0.1",
    // Le site qui s'appelle lui-même (rendu après une redirection).
    hostOf(env.VERCEL_URL),
    hostOf(env.VERCEL_BRANCH_URL),
  ];
  return new Set(hosts.filter((h): h is string => h !== null));
}

export function isAllowedOutbound(url: string, allowed: Set<string>): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "data:" || parsed.protocol === "blob:") return true;
    return allowed.has(parsed.hostname);
  } catch {
    return false;
  }
}

export function guardFetch(original: typeof fetch, allowed: Set<string>): typeof fetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!isAllowedOutbound(url, allowed)) {
      const host = hostOf(url) ?? "adresse invalide";
      // Hôte seul : jamais l'URL complète (jetons possibles).
      if (!SHARED_CACHE.test(host)) console.warn(`[test-env] sortie bloquée vers ${host}`);
      throw new Error(`Version de test : appel vers ${host} bloqué.`);
    }
    return original(input, init);
  };
}

export function installOutboundGuard(): void {
  const g = globalThis as typeof globalThis & { __testOutboundGuard?: boolean };
  if (g.__testOutboundGuard) return;
  g.__testOutboundGuard = true;
  globalThis.fetch = guardFetch(globalThis.fetch.bind(globalThis), allowedHosts());
}
