"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { getBrowserClient } from "@/lib/supabase/browser";
import { markChatChannelSeen } from "@/lib/nav/chatSeen";
import { setChatReaction } from "@/lib/actions/chat";
import type { ChatMessage, ChatReaction, ChatRosterEntry } from "@/lib/queries/chat";
import { chatScopeKey, type ChatScope } from "@/lib/chat/channelKey";
import { chatDayKey, chatDayLabel } from "@/lib/chat/dayLabel";
import { laterReadAt, readReceiptFor } from "@/lib/chat/readReceipt";
import { ChatMessageRow } from "./ChatMessageRow";
import { ChatComposer } from "./ChatComposer";
import { GuestChatComposer } from "./GuestChatComposer";
import { useRequireAuth } from "@/components/auth/AuthGateProvider";
import styles from "./ChatSubscriber.module.css";

// Provider + rendu de la liste (SPEC_CHAT_V0_1.md §4/§5) : même patron que
// LiveSubscriber (components/play/LiveSubscriber.tsx) -- un seul canal
// Realtime pour l'écran, état seedé par le SSR (`seed`), mis à jour par les
// événements entrants. Contrairement à LiveSubscriber (UPDATE sur des lignes
// déjà connues), ici on AJOUTE des lignes (INSERT) au fil de l'eau -- ordre
// et composition de la liste changent bien, c'est le but d'un chat.
//
// DELETE volontairement PAS écouté ici : un message supprimé par un admin
// est retiré localement (onDeleted, callback simple) mais ne se propage pas
// en direct aux autres joueurs connectés -- cf. commentaire de la migration
// 20260827100000_chat.sql pour le pourquoi (REPLICA IDENTITY par défaut).

type RawChatRow = {
  id: string;
  user_id: string;
  body: string;
  created_at: string;
};

type ChatSubscriberProps = {
  seed: ChatMessage[];
  /** Fil privé : « lu » de l'autre côté au chargement (dm_peer_read_at). */
  initialPeerReadAt?: string | null;
  roster: ChatRosterEntry[];
  scope: ChatScope;
  /** null = invité : lecture seule, pas de temps réel, écriture via la modale de compte. */
  currentUserId: string | null;
  isCurrentUserAdmin: boolean;
  /** Texte pré-rempli du champ de saisie (`/chat?citer=`). */
  initialText?: string;
  /** Texte affiché tant que le canal n'a aucun message. */
  emptyText?: string;
};

/** Remplace (ou retire si `emoji` est null) la réaction d'un joueur. */
function withReaction(reactions: ChatReaction[], userId: string, emoji: string | null): ChatReaction[] {
  const others = reactions.filter((r) => r.userId !== userId);
  return emoji === null ? others : [...others, { userId, emoji }];
}

export function ChatSubscriber({ seed, initialPeerReadAt = null, roster, scope, currentUserId, isCurrentUserAdmin, initialText, emptyText }: ChatSubscriberProps) {
  const isGuest = currentUserId === null;
  const requireAuth = useRequireAuth();
  const [messages, setMessages] = useState<ChatMessage[]>(seed);
  const scopeKey = chatScopeKey(scope);
  const isDirect = scope.type === "DIRECT";
  const [peerReadAt, setPeerReadAt] = useState<string | null>(initialPeerReadAt);
  const channelRef = useRef<ReturnType<ReturnType<typeof getBrowserClient>["channel"]> | null>(null);

  // Pas de resynchro `seed` -> état ici : le parent (app/(app)/chat/page.tsx)
  // pose `key={scopeKey}` sur ce composant, donc un changement de canal le
  // démonte/remonte entièrement -- `useState(seed)` repart déjà à neuf.

  // `roster` LU via une ref, PAS dans les deps de l'effet ci-dessous : posté
  // en conditions réelles, l'auteur d'un message perdait la réception de son
  // PROPRE message (Realtime) car chaque Server Action (poster/supprimer)
  // déclenche un refresh de la page côté Next.js -> nouvelle référence
  // `roster` (même contenu) -> effet re-déclenché -> canal fermé PUIS
  // rouvert juste au moment où l'événement Realtime du message qu'on vient
  // de poster arrivait, donc raté (pas de rejeu des événements manqués à la
  // resouscription). Confirmé par scripts/_check_chat.mjs (échec reproductible
  // uniquement pour l'AUTEUR du message, jamais pour un simple lecteur).
  const rosterRef = useRef(roster);
  useEffect(() => {
    rosterRef.current = roster;
  }, [roster]);

  useEffect(() => {
    // Invité : pas de canal Realtime (une connexion par visiteur anonyme).
    if (isGuest) return;
    const supabase = getBrowserClient();
    const filter =
      scope.type === "GLOBAL"
        ? "scope_type=eq.GLOBAL"
        : scope.type === "LEAGUE"
          ? `league_id=eq.${scope.leagueId}`
          : `peer_id=eq.${scope.peerId}`;
    const channelName = `chat-${scopeKey}`;

    function applyInsert(payload: { new: RawChatRow }) {
      const row = payload.new;
      const rosterById = new Map(rosterRef.current.map((u) => [u.id, u]));
      const author = rosterById.get(row.user_id) ?? { id: row.user_id, pseudo: "Joueur", avatarUrl: null, isAdmin: false };
      setMessages((prev) => {
        if (prev.some((m) => m.id === row.id)) return prev; // déjà présent (propre message déjà rendu localement ? -- garde-fou, cf. ChatComposer)
        return [
          ...prev,
          {
            id: row.id,
            userId: row.user_id,
            pseudo: author.pseudo,
            avatarUrl: author.avatarUrl,
            isAdmin: author.isAdmin,
            body: row.body,
            createdAt: row.created_at,
            reactions: [],
          },
        ];
      });
    }

    // Réactions : une par (message, joueur). Idempotent, donc l'écho Realtime
    // d'une réaction déjà posée en optimiste ne change rien. Les réactions
    // d'un autre canal (pas de filtre possible côté table) ne trouvent aucun
    // message à modifier et sont ignorées.
    function applyReaction(payload: { new: { message_id: string; user_id: string; emoji: string } }) {
      const { message_id, user_id, emoji } = payload.new;
      setMessages((prev) =>
        prev.map((m) => (m.id === message_id ? { ...m, reactions: withReaction(m.reactions, user_id, emoji) } : m))
      );
    }
    function removeReaction(payload: { old: { message_id?: string; user_id?: string } }) {
      const { message_id, user_id } = payload.old;
      if (!message_id || !user_id) return;
      setMessages((prev) =>
        prev.map((m) => (m.id === message_id ? { ...m, reactions: withReaction(m.reactions, user_id, null) } : m))
      );
    }

    // Accusés de lecture (MP) : la RLS empêche l'autre côté de voir mon repère,
    // donc je préviens par Broadcast une fois mon « lu » enregistré ; le
    // récepteur ne se fie pas au message et relit la valeur faisant foi via
    // dm_peer_read_at (RPC réservée aux participants du fil).
    function refreshPeerReadAt() {
      if (scope.type !== "DIRECT") return;
      void supabase.rpc("dm_peer_read_at", { p_peer: scope.peerId }).then(({ data, error }) => {
        if (error) console.error("dm_peer_read_at", error.message);
        else setPeerReadAt((prev) => laterReadAt(prev, (data as string | null) ?? null));
      });
    }

    const channel = supabase
      .channel(channelName)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages", filter }, applyInsert)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_message_reactions" }, applyReaction)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_message_reactions" }, applyReaction)
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "chat_message_reactions" }, removeReaction)
      .on("broadcast", { event: "dm-read" }, refreshPeerReadAt)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") refreshPeerReadAt();
      });
    channelRef.current = channel;

    return () => {
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
    // scopeKey résume déjà (type, leagueId) -- pas besoin des 2 séparément ;
    // roster lu via rosterRef, volontairement absent des deps (cf. commentaire
    // au-dessus).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey]);

  // Conversation ouverte = lue jusqu'au dernier message affiché, y compris
  // ceux reçus en direct pendant qu'elle reste à l'écran (pastilles p3-7).
  const latestAt = messages.at(-1)?.createdAt;
  useEffect(() => {
    if (isGuest || !latestAt) return;
    markChatChannelSeen(scopeKey, latestAt, () => {
      if (isDirect) void channelRef.current?.send({ type: "broadcast", event: "dm-read", payload: {} });
    });
  }, [scopeKey, latestAt, isGuest, isDirect]);

  // Ouverture au dernier message (page-scroll, cf. ChatSubscriber.module.css) :
  // saut instantané en bas au montage, puis défilement doux à chaque nouveau
  // message si le lecteur était déjà proche du bas (ou en est l'auteur), pour
  // ne pas l'arracher à un historique qu'il est en train de relire.
  const messageCount = messages.length;
  const lastUserId = messages.at(-1)?.userId;
  const prevCountRef = useRef<number | null>(null);
  useEffect(() => {
    const el = document.documentElement;
    const prev = prevCountRef.current;
    prevCountRef.current = messageCount;
    if (prev === null) {
      window.scrollTo({ top: el.scrollHeight });
      return;
    }
    if (messageCount <= prev) return;
    const nearBottom = el.scrollHeight - window.scrollY - window.innerHeight < 300;
    if (nearBottom || (!isGuest && lastUserId === currentUserId)) {
      window.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messageCount, lastUserId, currentUserId, isGuest]);

  function handleDeleted(messageId: string) {
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
  }

  // Mise à jour optimiste ; si l'action échoue on rétablit l'état précédent
  // de la réaction du joueur.
  function handleReact(messageId: string, emoji: string | null) {
    if (currentUserId === null) {
      requireAuth({ type: "react", returnUrl: "/chat?canal=general" });
      return;
    }
    const previous =
      messages.find((m) => m.id === messageId)?.reactions.find((r) => r.userId === currentUserId)?.emoji ?? null;
    const apply = (value: string | null) =>
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, reactions: withReaction(m.reactions, currentUserId, value) } : m))
      );
    apply(emoji);
    void setChatReaction(messageId, emoji).then((result) => {
      if (!result.success) apply(previous);
    });
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.list} aria-live="polite">
        {messages.length === 0 ? (
          <p className={styles.empty}>{emptyText ?? "Aucun message pour l'instant. Lance la discussion !"}</p>
        ) : (
          messages.map((message, index) => (
            <Fragment key={message.id}>
              {(index === 0 || chatDayKey(messages[index - 1].createdAt) !== chatDayKey(message.createdAt)) && (
                <p className={styles.daySeparator} suppressHydrationWarning>
                  {chatDayLabel(message.createdAt)}
                </p>
              )}
              <ChatMessageRow
                message={message}
                isOwn={!isGuest && message.userId === currentUserId}
                receipt={readReceiptFor({
                  isDirect,
                  isOwn: !isGuest && message.userId === currentUserId,
                  isTeamMessage: isCurrentUserAdmin && message.isAdmin,
                  createdAt: message.createdAt,
                  peerReadAt,
                })}
                canDelete={isCurrentUserAdmin}
                onDeleted={handleDeleted}
                onReact={handleReact}
                currentUserId={currentUserId ?? ""}
                roster={roster}
                readOnly={isGuest}
              />
            </Fragment>
          ))
        )}
      </div>
      {currentUserId === null ? (
        <GuestChatComposer />
      ) : (
        <ChatComposer scope={scope} roster={roster} currentUserId={currentUserId} initialText={initialText} />
      )}
    </div>
  );
}
