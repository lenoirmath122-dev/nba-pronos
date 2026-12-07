import { PageLoader } from "@/components/ui/PageLoader";

// Navigation entre deux sous-pages du profil : le layout profile/ est partagé,
// donc seul un fallback placé sous lui s'affiche au clic (perf ressentie,
// 07/12/2026).
export default function Loading() {
  return <PageLoader />;
}
