import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// LISTE BLANCHE : seule base que les scripts de ce dossier ont le droit d'écrire.
// Toute autre ref (production comprise) arrête le script avant la moindre requête.
export const ALLOWED_REFS: readonly string[] = ["oagqjpkcfzosinsslcga"];

export function refOf(url: string): string {
  const match = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(url);
  return match?.[1] ?? "";
}

export function assertAllowedTarget(url: string, serviceKey: string): void {
  const ref = refOf(url);
  if (!ALLOWED_REFS.includes(ref)) {
    throw new Error(`ARRÊT : la base « ${ref || "inconnue"} » n'est pas dans la liste blanche. Rien n'a été écrit.`);
  }
  // La clé doit appartenir à la même base (la ref est inscrite dans le jeton).
  const payload = serviceKey.split(".")[1];
  if (payload) {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { ref?: string };
    if (claims.ref !== ref) throw new Error("ARRÊT : la clé de service n'appartient pas à la base de test. Rien n'a été écrit.");
  }
}

export const ENV_FILE = path.resolve(import.meta.dirname, "../../.env.test-env.local");

/** Lit uniquement le fichier de la version de test, jamais `.env.local`. */
export function readTestEnv(): Record<string, string> {
  if (!existsSync(ENV_FILE)) throw new Error(`Fichier absent : ${ENV_FILE}`);
  return Object.fromEntries(
    readFileSync(ENV_FILE, "utf8")
      .split(/\r?\n/)
      .map((line) => /^([A-Z0-9_]+)=(.*)$/.exec(line))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => [m[1], m[2].replace(/^"(.*)"$/, "$1")]),
  );
}
