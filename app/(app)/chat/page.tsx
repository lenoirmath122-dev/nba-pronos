import { ShowcaseProvider } from "@/components/badges/ShowcaseProvider";
import { getRowShowcases } from "@/lib/queries/badges";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getServerClient } from "@/lib/supabase/server";
import {
  DIRECT_CHANNEL_PREFIX,
  directChannelKey,
  getChatMessages,
  getDirectPeerReadAt,
  getChatRoster,
  getDirectThreads,
  getMutedChannels,
  getRecentChatActivity,
  chatScopeKey,
  type ChatScope,
} from "@/lib/queries/chat";
import { getMyLeagues, resolveLeagueScope, toInvitableLeagues } from "@/lib/queries/leagues";
import { TeamEmailToggle } from "@/components/chat/TeamEmailToggle";
import { ChatChannelList } from "@/components/chat/ChatChannelList";
import { ChatSubscriber } from "@/components/chat/ChatSubscriber";
import { CHAT_PREFILL_MAX_LENGTH } from "@/lib/news/night";
import styles from "./page.module.css";

// Écran Chat (SPEC_CHAT_V0_1.md, addendum 27/08/2026 -- liste de canaux
// plutôt que des chips, demande explicite de l'utilisateur). `/chat` seul =
// liste (Général + une ligne par ligue) ; `/chat?canal=general` ou
// `/chat?canal=<leagueId>` = la conversation ouverte. Contrairement à
// l'ancien `?ligue=` (repli silencieux sur Général si invalide, cohérent
// avec un simple FILTRE de classement), un id de ligue invalide ici renvoie
// à LA LISTE -- ouvrir "Général" à la place serait trompeur pour un écran de
// navigation entre canaux distincts, pas un filtre. L'auth est déjà gardée
// par app/(app)/layout.tsx.

type ChatPageProps = { searchParams: Promise<{ canal?: string; citer?: string }> };

export default async function ChatPage({ searchParams }: ChatPageProps) {
  const { canal, citer } = await searchParams;
  // « Répondre » depuis l'Actualité (13/11/2026) : texte pré-rempli, borné.
  const initialText = typeof citer === "string" ? citer.slice(0, CHAT_PREFILL_MAX_LENGTH) : undefined;

  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Invité (18/11/2026) : lecture du seul canal Général, sans ligues ni
  // sourdines ; écrire passe par la modale de compte (GuestChatComposer).
  if (!user) {
    if (canal !== "general") redirect("/chat?canal=general");
    const [guestRoster, guestMessages] = await Promise.all([getChatRoster(), getChatMessages({ type: "GLOBAL" })]);
    const guestShowcases = Object.fromEntries(
      await getRowShowcases([...new Set(guestMessages.map((m) => m.userId))], 1).catch(() => new Map())
    );
    return (
      <div className={`${styles.page} photo-page`}>
        <div className={`${styles.header} glass-card`}>
          <h1 className={styles.title}>Général</h1>
        </div>
        <ShowcaseProvider showcases={guestShowcases}>
          <ChatSubscriber
            key="GLOBAL"
            seed={guestMessages}
            roster={guestRoster}
            scope={{ type: "GLOBAL" }}
            currentUserId={null}
            isCurrentUserAdmin={false}
          />
        </ShowcaseProvider>
      </div>
    );
  }

  const [myLeagues, roster, muted] = await Promise.all([getMyLeagues(), getChatRoster(), getMutedChannels()]);
  const isCurrentUserAdmin = roster.find((u) => u.id === user.id)?.isAdmin ?? false;

  if (!canal) {
    // Relue ici plutôt que reprise du layout : celui-ci n'est pas relu à
    // chaque navigation, la liste doit montrer les messages arrivés depuis.
    const [activity, threads, invitableLeagues] = await Promise.all([
      getRecentChatActivity(),
      getDirectThreads(),
      toInvitableLeagues(myLeagues),
    ]);
    // Fils privés (06/12/2026) : un admin voit le pseudo du joueur ; le joueur
    // voit « Équipe Panier Ballon » (au plus un fil, le sien).
    const rosterById = new Map(roster.map((u) => [u.id, u]));
    const directThreads = threads.map((thread) => {
      const peer = rosterById.get(thread.peerId);
      return isCurrentUserAdmin
        ? { peerId: thread.peerId, label: peer?.pseudo ?? "Joueur", avatarUrl: peer?.avatarUrl ?? null }
        : { peerId: thread.peerId, label: "Équipe Panier Ballon", avatarUrl: null };
    });
    const openThreads = new Set(threads.map((t) => t.peerId));
    const newDirectCandidates = isCurrentUserAdmin
      ? roster
          .filter((u) => !u.isAdmin && !openThreads.has(u.id))
          .map((u) => ({ id: u.id, pseudo: u.pseudo }))
          .sort((a, b) => a.pseudo.localeCompare(b.pseudo, "fr"))
      : undefined;
    return (
      <div className={`${styles.page} photo-page`}>
        <div className={`${styles.header} glass-card`}>
          <h1 className={styles.title}>Chat</h1>
        </div>
        <ChatChannelList
          myLeagues={myLeagues}
          muted={muted}
          activity={activity}
          directThreads={directThreads}
          newDirectCandidates={newDirectCandidates}
          invitableLeagues={invitableLeagues}
          showTeamEntry={!isCurrentUserAdmin && threads.length === 0}
        />
      </div>
    );
  }

  // « Écrire à l'équipe » (Aide, liste des canaux) : le fil privé du joueur.
  if (canal === "equipe") redirect(`/chat?canal=${directChannelKey(user.id)}`);

  let scope: ChatScope;
  let channelName: string;
  if (canal === "general") {
    scope = { type: "GLOBAL" };
    channelName = "Général";
  } else if (canal.startsWith(DIRECT_CHANNEL_PREFIX)) {
    // Fil privé : un admin ouvre celui de n'importe quel joueur (non admin) ;
    // un joueur n'ouvre que le sien, qu'il peut commencer lui-même.
    const peerId = canal.slice(DIRECT_CHANNEL_PREFIX.length);
    const peer = roster.find((u) => u.id === peerId);
    if (!peer || peer.isAdmin) redirect("/chat");
    if (!isCurrentUserAdmin && peerId !== user.id) redirect("/chat");
    scope = { type: "DIRECT", peerId };
    channelName = isCurrentUserAdmin ? `Privé · ${peer.pseudo}` : "Équipe Panier Ballon";
  } else {
    const resolved = await resolveLeagueScope(supabase, canal);
    if (!resolved) redirect("/chat");
    scope = { type: "LEAGUE", leagueId: resolved.id };
    channelName = resolved.name;
  }

  const [messages, peerReadAt] = await Promise.all([
    getChatMessages(scope),
    scope.type === "DIRECT" ? getDirectPeerReadAt(scope.peerId) : Promise.resolve(null),
  ]);
  const showcases = Object.fromEntries(
    await getRowShowcases([...new Set(messages.map((m) => m.userId))], 1).catch(() => new Map())
  );
  // Fil du joueur avec l'équipe : accueil et case « me prévenir par e-mail ».
  const isTeamThread = scope.type === "DIRECT" && !isCurrentUserAdmin;
  const { data: emailPref } = isTeamThread
    ? await supabase.from("users").select("email_chat_enabled").eq("id", user.id).maybeSingle<{ email_chat_enabled: boolean }>()
    : { data: null };

  return (
    <div className={`${styles.page} photo-page`}>
      <div className={`${styles.header} glass-card`}>
        <Link href="/chat" className={styles.back} aria-label="Retour aux canaux">
          ←
        </Link>
        <h1 className={styles.title}>{channelName}</h1>
      </div>

      {emailPref && <TeamEmailToggle initialEnabled={emailPref.email_chat_enabled} />}

      <ShowcaseProvider showcases={showcases}>
      <ChatSubscriber
        key={chatScopeKey(scope)}
        seed={messages}
        initialPeerReadAt={peerReadAt}
        roster={roster}
        scope={scope}
        currentUserId={user!.id}
        isCurrentUserAdmin={isCurrentUserAdmin}
        initialText={initialText}
        emptyText={isTeamThread ? "Salut ! Pose ta question ici, on te répond dès que possible." : undefined}
      />
      </ShowcaseProvider>
    </div>
  );
}
