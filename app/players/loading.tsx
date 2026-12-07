import { PageLoader } from "@/components/ui/PageLoader";

// Annuaire -> profil joueur (/players/[userId]) : liens sans préchargement
// (prefetch={false}), le fallback s'affiche dès les premiers octets de la
// réponse au lieu d'attendre tout le rendu (perf ressentie, 07/12/2026).
export default function Loading() {
  return <PageLoader />;
}
