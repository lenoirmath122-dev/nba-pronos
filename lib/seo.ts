import type { Metadata } from "next";

export const SITE_URL = process.env.NEXT_PUBLIC_TEST_ENV === "1" ? "https://test.panierballon.fr" : "https://panierballon.fr";
export const SITE_NAME = "Panier Ballon";
// Vocabulaire (15/12/2026, trafic publicitaire) : « prono(s) », jamais « pari(s) »,
// et la gratuité dite. Remplace la décision SEO du 05/10/2026 (« paris » voulu).
// Mention Christmas Cup datée : à retirer après le 25/12/2026.
export const TAGLINE = "Pronos NBA entre amis, jeu gratuit, sans argent réel.";
export const DEFAULT_DESCRIPTION =
  "Pronos NBA gratuits entre amis : Christmas Cup du 17 au 25/12, playoffs, bracket et classement. Jeu gratuit, sans argent réel, juste des points.";
export const HOME_TITLE = `${SITE_NAME} — Pronos NBA entre amis, jeu gratuit`;
// Titre d'onglet : seul endroit où la version de test se signale.
export const TITLE_PREFIX = process.env.NEXT_PUBLIC_TEST_ENV === "1" ? "[TEST] " : "";
export const TAB_HOME_TITLE = `${TITLE_PREFIX}${HOME_TITLE}`;

// Image d'aperçu unique, partagée par le layout racine et pageMetadata() :
// Next fusionne les métadonnées de façon SUPERFICIELLE (un `openGraph` défini
// par une page remplace tout celui du layout, `images` compris), donc chaque
// page doit les reporter. Image 1200x630 -> carte "summary_large_image".
export const OG_IMAGE = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  alt: "Panier Ballon",
};
export const TWITTER_CARD = "summary_large_image" as const;

type PageMetadataInput = {
  title: string;
  description?: string;
  path: string;
  noindex?: boolean;
};

// Métadonnées d'une page publique. `title` passe par le template du layout
// racine ("%s · Panier Ballon") ; `path` sert de canonique (neutralise les
// paramètres ?tri=/?ligue=/... du classement).
export function pageMetadata({
  title,
  description = DEFAULT_DESCRIPTION,
  path,
  noindex = false,
}: PageMetadataInput): Metadata {
  const fullTitle = `${title} · ${SITE_NAME}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: fullTitle,
      description,
      url: path,
      siteName: SITE_NAME,
      locale: "fr_FR",
      type: "website",
      images: [OG_IMAGE],
    },
    twitter: {
      card: TWITTER_CARD,
      title: fullTitle,
      description,
      images: [OG_IMAGE.url],
    },
    ...(noindex && { robots: { index: false, follow: false } }),
  };
}
