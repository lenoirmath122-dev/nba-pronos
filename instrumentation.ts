import * as Sentry from "@sentry/nextjs";
import { assertTestIsolation, isTestEnv } from "@/lib/testEnv/config";
import { installOutboundGuard } from "@/lib/testEnv/outbound";

// Convention Next.js "instrumentation.js" (stable depuis 15.0, cf.
// node_modules/next/dist/docs/.../instrumentation.md -- vérifié avant
// d'écrire ce fichier, cf. AGENTS.md). register() charge la config Sentry
// propre à chaque runtime ; onRequestError capture toute erreur serveur
// (Server Components, Route Handlers, Server Actions), y compris celles
// jamais remontées jusqu'à app/error.tsx.
export async function register() {
  if (isTestEnv()) {
    // Version de test : base vérifiée, sorties réseau coupées, pas de Sentry.
    assertTestIsolation(process.env);
    installOutboundGuard();
    return;
  }
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;
