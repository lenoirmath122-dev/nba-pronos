import Link from "next/link";
import type { MyLeague } from "@/lib/queries/leagues";
import { directChannelKey, type ChatActivity, type MutedChannels } from "@/lib/queries/chat";
import { ChatNotificationToggle } from "./ChatNotificationToggle";
import { ChatUnreadBadge } from "./ChatUnreadBadge";
import { CreateLeagueCard } from "./CreateLeagueCard";
import { InviteFriend } from "@/components/invite/InviteFriend";
import type { InviteLeague } from "@/lib/invite/invite";
import styles from "./ChatChannelList.module.css";

// Liste de canaux (addendum SPEC_CHAT_V0_1.md, 27/08/2026 -- demande
// explicite de l'utilisateur : liste de haut en bas plutôt que des chips,
// clic pour ouvrir, bouton de notif en bout de ligne). Général toujours en
// 1er, puis une ligne par ligue dont le joueur est membre (getMyLeagues(),
// déjà utilisé ailleurs -- lib/queries/leagues.ts). Le lien (navigation) et
// le bouton de notif (ChatNotificationToggle) sont FRÈRES, jamais imbriqués
// -- un <button> dans un <a> est invalide en HTML.
// Admin (31/12/2026) : les fils privés sont regroupés dans un bloc replié sous
// Général, avec le total des non-lus, pour ne plus repousser les canaux.

type ChatChannelListProps = {
  myLeagues: MyLeague[];
  muted: MutedChannels;
  /** Messages récents des autres joueurs, pour les pastilles de non-lus (p3-7). */
  activity: ChatActivity[];
  /** Fils privés admin ↔ joueur (06/12/2026), du plus récent au plus ancien. */
  directThreads: DirectThreadRow[];
  /** Admin seulement : joueurs à qui ouvrir un nouveau fil privé. */
  newDirectCandidates?: { id: string; pseudo: string }[];
  invitableLeagues: InviteLeague[];
  /** Joueur sans fil avec l'équipe : ligne « Équipe Panier Ballon » pour
   *  l'ouvrir. S'il en a un, il figure déjà dans `directThreads`. */
  showTeamEntry: boolean;
};

export type DirectThreadRow = { peerId: string; label: string; avatarUrl: string | null };

export function ChatChannelList({ myLeagues, muted, activity, directThreads, newDirectCandidates, invitableLeagues, showTeamEntry }: ChatChannelListProps) {
  // Liste fournie aux seuls admins (page.tsx), même vide.
  const isAdmin = newDirectCandidates !== undefined;
  return (
    <div className={styles.list}>
      <div className={`${styles.row} glass-card`}>
        <Link href="/chat?canal=general" className={styles.rowLink}>
          Général
          <ChatUnreadBadge channel="general" activity={activity} />
        </Link>
        <ChatNotificationToggle scope={{ type: "GLOBAL" }} initialEnabled={!muted.generalMuted} />
      </div>
      {isAdmin ? (
        <details className={`${styles.group} glass-card`}>
          <summary className={styles.groupSummary}>
            Conversations privées
            <span className={styles.groupCount}>{directThreads.length}</span>
            <ChatUnreadBadge channel={directThreads.map((thread) => directChannelKey(thread.peerId))} activity={activity} />
          </summary>
          <div className={styles.groupBody}>
            {newDirectCandidates && newDirectCandidates.length > 0 && (
              // Formulaire GET natif : /chat?canal=dm-<joueur> ouvre le fil (vide si nouveau).
              <form action="/chat" method="get" className={`${styles.row} ${styles.newDirect}`}>
                <label htmlFor="new-direct" className={styles.srOnly}>
                  Joueur à qui écrire en privé
                </label>
                <select id="new-direct" name="canal" required defaultValue="" className={styles.newDirectSelect}>
                  <option value="" disabled>
                    Écrire en privé à…
                  </option>
                  {newDirectCandidates.map((player) => (
                    <option key={player.id} value={directChannelKey(player.id)}>
                      {player.pseudo}
                    </option>
                  ))}
                </select>
                <button type="submit" className={styles.newDirectButton}>
                  Ouvrir
                </button>
              </form>
            )}
            {directThreads.map((thread) => (
              <DirectThreadLink key={thread.peerId} thread={thread} activity={activity} showTag={false} />
            ))}
          </div>
        </details>
      ) : (
        directThreads.map((thread) => (
          <div key={thread.peerId} className={`${styles.row} glass-card`}>
            <DirectThreadLink thread={thread} activity={activity} />
          </div>
        ))
      )}
      <InviteFriend leagues={invitableLeagues} />
      {myLeagues.map((league) => (
        <div key={league.id} className={`${styles.row} glass-card`}>
          <Link href={`/chat?canal=${league.id}`} className={styles.rowLink}>
            {league.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={league.logoUrl} alt="" width={32} height={32} className={styles.logo} />
            )}
            {league.name}
            <ChatUnreadBadge channel={league.id} activity={activity} />
          </Link>
          <ChatNotificationToggle
            scope={{ type: "LEAGUE", leagueId: league.id }}
            initialEnabled={!muted.mutedLeagueIds.has(league.id)}
          />
        </div>
      ))}
      {showTeamEntry && (
        <div className={`${styles.row} glass-card`}>
          <Link href="/chat?canal=equipe" className={styles.rowLink}>
            <span className={styles.teamLabel}>
              Équipe Panier Ballon
              <small>Une question, un souci ? Écris-nous</small>
            </span>
          </Link>
        </div>
      )}
      <CreateLeagueCard />
    </div>
  );
}

type DirectThreadLinkProps = { thread: DirectThreadRow; activity: ChatActivity[]; showTag?: boolean };

function DirectThreadLink({ thread, activity, showTag = true }: DirectThreadLinkProps) {
  const channel = directChannelKey(thread.peerId);
  return (
    <Link href={`/chat?canal=${channel}`} className={styles.rowLink}>
      {thread.avatarUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thread.avatarUrl} alt="" width={32} height={32} className={styles.avatar} />
      )}
      <span className={styles.directLabel}>
        {showTag && <span className={styles.directTag}>Privé</span>}
        {thread.label}
      </span>
      <ChatUnreadBadge channel={channel} activity={activity} />
    </Link>
  );
}
