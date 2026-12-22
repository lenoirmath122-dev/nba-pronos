import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";
import { isTestEnv } from "@/lib/testEnv/config";

// Zones privées et pages techniques exclues. /players n'est PAS en Disallow :
// un Disallow empêcherait le robot de lire leur `noindex` (voir leurs
// métadonnées), et une URL déjà liée pourrait être indexée sans contenu.
export default function robots(): MetadataRoute.Robots {
  if (isTestEnv()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/home",
        // "/play/" (et non "/play") : la page Jouer est ouverte aux invités et sert
        // d'accueil (`/` y redirige), ses sous-pages restent hors index.
        "/play/",
        "/profile",
        "/admin",
        "/chat",
        "/mfa-challenge",
        "/mfa-setup",
        "/api/",
        "/reset-password",
        "/verify-email",
        "/email-confirmed",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
