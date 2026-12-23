import { TEAM_COLORS } from "@/lib/labels/teamColors";

// Couleurs d'une équipe vedette, posées sur le bandeau de la semaine et les
// boutons d'équipe (accord utilisateur du 23/12/2026). Deux teintes dérivées de
// la primaire officielle :
//  - solid : fond, assez foncé pour du texte blanc (4,5:1) ;
//  - edge  : bordure, assez claire pour se voir sur fond sombre (3:1).

/** Primaires trop claires pour être seulement assombries (argent des Spurs). */
const SOLID_OVERRIDES: Record<string, string> = { SAS: "#4F585E" };

/** Fond sombre des cartes, repère du contraste de la bordure. */
const DARK_SURFACE = "#161B26";

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Mélange vers `target` (0 = inchangé, 1 = `target`). */
function mix(hex: string, target: number, ratio: number): string {
  return `#${channels(hex)
    .map((c) => Math.round(c + (target - c) * ratio).toString(16).padStart(2, "0"))
    .join("")}`.toUpperCase();
}

function until(hex: string, target: number, ok: (color: string) => boolean): string {
  for (let step = 0; step <= 20; step++) {
    const color = mix(hex, target, step / 20);
    if (ok(color)) return color;
  }
  return mix(hex, target, 1);
}

export type ThemeColors = { solid: string; edge: string };

/** null pour une équipe inconnue : l'affichage garde alors ses couleurs. */
export function themeColors(abbreviation: string): ThemeColors | null {
  const official = TEAM_COLORS[abbreviation];
  if (!official) return null;
  const base = SOLID_OVERRIDES[abbreviation] ?? official.primary;
  const solid = until(base, 0, (c) => contrastRatio(c, "#FFFFFF") >= 4.5);
  const edge = until(solid, 255, (c) => contrastRatio(c, DARK_SURFACE) >= 3);
  return { solid, edge };
}

/** Variables CSS d'un bouton d'équipe (aucun effet hors semaine publiée). */
export function teamColorVars(abbreviation: string): Record<string, string> | undefined {
  const colors = themeColors(abbreviation);
  return colors ? { "--team-solid": colors.solid, "--team-edge": colors.edge } : undefined;
}
