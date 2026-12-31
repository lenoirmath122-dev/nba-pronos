"use client";

import { formatUnreadCount, useUnreadChatCounts, type ChatChannelKey } from "@/lib/nav/chatSeen";
import type { ChatActivity } from "@/lib/queries/chat";
import styles from "./ChatChannelList.module.css";

// Pastille de messages non lus en bout de ligne d'un canal (p3-7). Composant
// client isolé pour que ChatChannelList reste un composant serveur : seul le
// repère « lu » (localStorage) exige le navigateur.

type ChatUnreadBadgeProps = {
  /** Un canal, ou plusieurs dont on affiche le total. */
  channel: ChatChannelKey | ChatChannelKey[];
  activity: ChatActivity[];
};

export function ChatUnreadBadge({ channel, activity }: ChatUnreadBadgeProps) {
  const counts = useUnreadChatCounts(activity);
  const count = [channel].flat().reduce((total, key) => total + (counts?.get(key) ?? 0), 0);
  if (count === 0) return null;

  return (
    <span className={styles.unread}>
      <span aria-hidden="true">{formatUnreadCount(count)}</span>
      <span className={styles.srOnly}>
        {` ${count} message${count > 1 ? "s" : ""} non lu${count > 1 ? "s" : ""}`}
      </span>
    </span>
  );
}
