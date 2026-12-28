// Logique de la fenêtre « Inviter un ami » (components/invite/InviteFriend.tsx),
// sortie du composant pour être testée sans DOM.

export type InviteLeague = { id: string; name: string; code: string };

/** Choix « Sans ligue » : l'adresse de l'appli, sans code. */
export const NO_LEAGUE = "none";

export function inviteUrl(origin: string, code: string | null): string {
  return code === null ? origin : `${origin}/rejoindre/${encodeURIComponent(code)}`;
}

/** Ligues du serveur + celles créées depuis la fenêtre (le rafraîchissement de
 *  la page les ramène ensuite côté serveur : pas de doublon). */
export function mergeLeagues(fromServer: InviteLeague[], created: InviteLeague[]): InviteLeague[] {
  const known = new Set(fromServer.map((league) => league.id));
  return [...fromServer, ...created.filter((league) => !known.has(league.id))];
}

/** Ligue affichée : celle choisie, sinon la première. null = sans ligue
 *  (choisi, ou aucune ligue). */
export function selectedLeague(leagues: InviteLeague[], selectedId: string | null): InviteLeague | null {
  if (selectedId === NO_LEAGUE) return null;
  return leagues.find((league) => league.id === selectedId) ?? leagues[0] ?? null;
}

export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

type ShareTarget = {
  share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
  clipboard?: { writeText: (text: string) => Promise<void> };
};

export async function copyInvite(target: ShareTarget, url: string): Promise<"copied" | "failed"> {
  try {
    if (!target.clipboard) return "failed";
    await target.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}

/** Partage natif ; sans lui (ou s'il échoue), copie du lien. Fermer la feuille
 *  de partage n'est pas un échec : rien n'est copié. */
export async function shareInvite(target: ShareTarget, url: string, leagueName: string | null): Promise<ShareOutcome> {
  if (target.share) {
    try {
      const text =
        leagueName === null
          ? "Viens pronostiquer la NBA avec moi sur Panier Ballon"
          : `Rejoins ma ligue « ${leagueName} » sur Panier Ballon`;
      await target.share({ title: "Panier Ballon", text, url });
      return "shared";
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return "cancelled";
    }
  }
  return copyInvite(target, url);
}
