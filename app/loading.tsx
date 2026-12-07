import { PageLoader } from "@/components/ui/PageLoader";

// Filet de sécurité (perf ressentie, 07/12/2026) : sur une navigation
// cliente, Next ne re-rend que sous le layout partagé par les deux pages.
// Entre deux routes de premier niveau (ex. Classement -> Jouer, où le layout
// (app) attend session + profil + pastilles avant de rendre quoi que ce
// soit), le seul layout commun est la racine : sans ce fichier, l'ancienne
// page restait figée jusqu'à la fin du rendu serveur.
export default function Loading() {
  return <PageLoader />;
}
