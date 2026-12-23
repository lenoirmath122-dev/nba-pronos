// Onglets de « Mon profil ». Hors du composant de la barre (client) : la page,
// côté serveur, appelle `parseProfileTab`.
export const PROFILE_TABS = [
  { key: "stats", label: "Stats" },
  { key: "badges", label: "Badges" },
  { key: "historique", label: "Historique" },
  { key: "palmares", label: "Palmarès" },
  { key: "ligues", label: "Ligues" },
] as const;

export type ProfileTab = (typeof PROFILE_TABS)[number]["key"];

export function parseProfileTab(value: string | undefined): ProfileTab {
  return PROFILE_TABS.find((t) => t.key === value)?.key ?? "stats";
}
