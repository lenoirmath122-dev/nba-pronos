// Permet à Node d'exécuter les modules TypeScript de l'appli hors de Next :
// alias « @/ », extensions implicites, et bouchons pour server-only / next/cache.
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const STUBS = {
  "server-only": "export {};",
  "next/headers": "export const cookies = () => { throw new Error(\"hors Next\"); }; export const headers = cookies;",
  "next/navigation": "export const redirect = () => { throw new Error(\"hors Next\"); };",
  "next/cache": "export const unstable_cache = (fn) => fn; export const revalidateTag = () => {}; export const revalidatePath = () => {};",
};

function withExtension(base) {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
    if (path.extname(candidate) && existsSync(candidate)) return pathToFileURL(candidate).href;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, next) {
    // Le calcul des badges lit la base par la session du joueur : ici, par le client de réinitialisation.
    if (specifier === "@/lib/supabase/server" && context.parentURL?.endsWith("/lib/queries/badges.ts")) {
      return { url: `data:text/javascript,${encodeURIComponent("export const getServerClient = async () => globalThis.__testEnvDb;")}`, shortCircuit: true };
    }
    if (specifier in STUBS) return { url: `data:text/javascript,${encodeURIComponent(STUBS[specifier])}`, shortCircuit: true };
    let base = null;
    if (specifier.startsWith("@/")) base = path.join(ROOT, specifier.slice(2));
    else if (specifier.startsWith(".") && context.parentURL?.startsWith("file:") && !context.parentURL.includes("node_modules")) {
      base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    }
    const url = base && withExtension(base);
    return url ? { url, shortCircuit: true } : next(specifier, context);
  },
});
