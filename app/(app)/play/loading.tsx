import { PageLoader } from "@/components/ui/PageLoader";

// Navigation entre /play et ses sous-pages (résultats, bracket, nouveau pari) :
// le loading.tsx de (app) est au-dessus du segment partagé et ne s'affiche
// pas, d'où ce fallback dédié (perf ressentie, 07/12/2026).
export default function Loading() {
  return <PageLoader />;
}
