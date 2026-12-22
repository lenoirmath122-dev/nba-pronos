// Logique de la fenêtre « Inviter un ami » (components/invite/InviteFriend.tsx),
// sortie du composant pour être testée sans DOM.

export type InviteLeague = { id: string; name: string; code: string };

export function inviteUrl(origin: string, code: string): string {
  return `${origin}/rejoindre/${encodeURIComponent(code)}`;
}

/** Ligues du serveur + celles créées depuis la fenêtre (le rafraîchissement de
 *  la page les ramène ensuite côté serveur : pas de doublon). */
export function mergeLeagues(fromServer: InviteLeague[], created: InviteLeague[]): InviteLeague[] {
  const known = new Set(fromServer.map((league) => league.id));
  return [...fromServer, ...created.filter((league) => !known.has(league.id))];
}

/** Ligue affichée : celle choisie, sinon la première. null = aucune ligue. */
export function selectedLeague(leagues: InviteLeague[], selectedId: string | null): InviteLeague | null {
  return leagues.find((league) => league.id === selectedId) ?? leagues[0] ?? null;
}

/** Sans ligue, la fenêtre s'ouvre directement sur la création. */
export function inviteView(leagues: InviteLeague[], wantsCreate: boolean): "pick" | "create" {
  return wantsCreate || leagues.length === 0 ? "create" : "pick";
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
export async function shareInvite(target: ShareTarget, url: string, leagueName: string): Promise<ShareOutcome> {
  if (target.share) {
    try {
      await target.share({ title: "Panier Ballon", text: `Rejoins ma ligue « ${leagueName} » sur Panier Ballon`, url });
      return "shared";
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return "cancelled";
    }
  }
  return copyInvite(target, url);
}
