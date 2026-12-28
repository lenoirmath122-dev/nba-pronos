"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { deleteChatMessageFormAction } from "@/lib/actions/chat";
import { PlayerLink } from "@/components/ui/PlayerLink";
import { ShowcaseChip } from "@/components/badges/ShowcaseProvider";
import { ReportMessageDialog } from "./ReportMessageDialog";
import { CHAT_REACTION_EMOJIS } from "@/lib/chat/reactions";
import { splitMentions } from "@/lib/chat/mentions";
import type { ReadReceipt } from "@/lib/chat/readReceipt";
import type { ChatMessage, ChatRosterEntry } from "@/lib/queries/chat";
import styles from "./ChatMessageRow.module.css";

// Une ligne de message (SPEC_CHAT_V0_1.md §5) : bouton "Supprimer" visible
// UNIQUEMENT si `canDelete` (is_admin() du joueur courant, résolu côté
// serveur) -- chat_messages_delete_admin (RLS) reste la seule autorité
// réelle, ce bouton n'est qu'un raccourci UI pour l'admin. Retrait purement
// local via `onDeleted` (pas de diffusion Realtime, cf. ChatSubscriber).
//
// Bouton "Signaler" (03/09/2026, migration 20260903130000, cadrage
// juridique §2.10 point 7) : visible sur tout message qui n'est PAS le
// sien (`!isOwn`, déjà calculé pour le style de bulle) -- se signaler
// soi-même n'a pas de sens. Contrairement à "Supprimer", visible de tous
// les joueurs, pas seulement des admins (c'est bien le point du dispositif :
// laisser un joueur alerter un admin, pas seulement un admin agir).
//
// Les deux actions vivent dans un menu "⋯" en haut à droite de la bulle
// (lisibilité : plus de liens d'action sous chaque message). Le "⋯" n'est
// rendu que s'il y a au moins une action disponible.
//
// Réactions (migration 20261022100000) : appui long sur le message pour
// ouvrir un sélecteur de 6 emojis fixes (pas de bouton dédié, pour garder la
// bulle lisible) ; pastilles (emoji + compteur) sous le texte, la sienne en
// surbrillance. Une réaction par joueur : retoucher la sienne la retire, en
// toucher une autre la remplace.

const LONG_PRESS_MS = 450;
const LONG_PRESS_MOVE_PX = 10;
// « Qui a réagi » (appui long sur une pastille) : au-delà, on coupe avec « … ».
const MAX_REACTORS_SHOWN = 3;

function formatTime(iso: string): string {
  // Fuseau fixé : sans lui le serveur (UTC) et le navigateur affichent deux
  // heures différentes (erreur React #418).
  return new Date(iso).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
}

type ChatMessageRowProps = {
  message: ChatMessage;
  isOwn: boolean;
  /** Fil privé : coche grise (distribué) ou bleue (lu) ; absente ailleurs. */
  receipt?: ReadReceipt | null;
  canDelete: boolean;
  onDeleted: (messageId: string) => void;
  onReact: (messageId: string, emoji: string | null) => void;
  currentUserId: string;
  roster: ChatRosterEntry[];
  /** Invité : lecture seule (pas de signalement). */
  readOnly?: boolean;
};

export function ChatMessageRow({ message, isOwn, receipt = null, canDelete, onDeleted, onReact, currentUserId, roster, readOnly = false }: ChatMessageRowProps) {
  const [state, formAction, pending] = useActionState(deleteChatMessageFormAction, undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<{ timer: number; x: number; y: number } | null>(null);
  const [copied, setCopied] = useState(false);
  // Pastille dont on affiche les auteurs (appui long) ; `suppressClickRef`
  // avale le clic qui suit un appui long pour ne pas poser/retirer la réaction.
  const [whoEmoji, setWhoEmoji] = useState<string | null>(null);
  const pillPressRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const whoRef = useRef<HTMLDivElement>(null);

  // Le texte n'est pas sélectionnable (l'appui long ouvre les réactions) :
  // "Copier" du menu "⋯" prend le relais.
  async function copyBody() {
    try {
      await navigator.clipboard.writeText(message.body);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Presse-papiers refusé (contexte non sécurisé, permission) : rien à faire.
    }
  }

  useEffect(() => {
    if (!menuOpen && !pickerOpen) return;
    function close() {
      setMenuOpen(false);
      setPickerOpen(false);
    }
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || pickerRef.current?.contains(target)) return;
      close();
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, pickerOpen]);

  useEffect(() => {
    if (!whoEmoji) return;
    function onPointerDown(e: PointerEvent) {
      if (whoRef.current?.contains(e.target as Node)) return;
      setWhoEmoji(null);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [whoEmoji]);

  const rosterById = new Map(roster.map((u) => [u.id, u]));
  const bodySegments = splitMentions(
    message.body,
    roster.map((u) => ({ id: u.id, pseudo: u.pseudo }))
  );

  function reactorNames(emoji: string): string {
    const names = message.reactions
      .filter((r) => r.emoji === emoji)
      .map((r) => (r.userId === currentUserId ? "Toi" : (rosterById.get(r.userId)?.pseudo ?? "Joueur")));
    const shown = names.slice(0, MAX_REACTORS_SHOWN).join(", ");
    return names.length > MAX_REACTORS_SHOWN ? `${shown}…` : shown;
  }

  function startPillPress(emoji: string) {
    if (pillPressRef.current) window.clearTimeout(pillPressRef.current);
    pillPressRef.current = window.setTimeout(() => {
      pillPressRef.current = null;
      suppressClickRef.current = true;
      setWhoEmoji(emoji);
    }, LONG_PRESS_MS);
  }

  function endPillPress() {
    if (pillPressRef.current) window.clearTimeout(pillPressRef.current);
    pillPressRef.current = null;
  }

  function handlePillClick(emoji: string) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setWhoEmoji(null);
    react(emoji);
  }

  const myReaction = message.reactions.find((r) => r.userId === currentUserId)?.emoji ?? null;
  const counts = CHAT_REACTION_EMOJIS.map((emoji) => ({
    emoji,
    count: message.reactions.filter((r) => r.emoji === emoji).length,
  })).filter((c) => c.count > 0);

  function cancelPress() {
    if (pressRef.current) window.clearTimeout(pressRef.current.timer);
    pressRef.current = null;
  }

  // Appui long (souris ou doigt) sur la bulle : ouvre le sélecteur. Annulé si
  // le pointeur bouge (défilement, sélection de texte) ou se relève avant.
  function handlePressStart(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button, form, a")) return;
    cancelPress();
    pressRef.current = {
      x: e.clientX,
      y: e.clientY,
      timer: window.setTimeout(() => {
        pressRef.current = null;
        setMenuOpen(false);
        setPickerOpen(true);
      }, LONG_PRESS_MS),
    };
  }

  function handlePressMove(e: React.PointerEvent<HTMLDivElement>) {
    const press = pressRef.current;
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > LONG_PRESS_MOVE_PX) cancelPress();
  }

  useEffect(
    () => () => {
      cancelPress();
      endPillPress();
    },
    []
  );

  function react(emoji: string) {
    setPickerOpen(false);
    onReact(message.id, emoji === myReaction ? null : emoji);
  }

  useEffect(() => {
    if (state && !state.error) onDeleted(message.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <div className={isOwn ? styles.rowOwn : styles.row}>
      <div
        className={styles.bubble}
        onPointerDown={handlePressStart}
        onPointerMove={handlePressMove}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className={styles.meta}>
          <span className={styles.pseudo}>
            <PlayerLink userId={message.userId} pseudo={message.pseudo} className={styles.pseudoLink} />
            <ShowcaseChip userId={message.userId} />
            {message.isAdmin && <span className={styles.adminTag}>admin</span>}
          </span>
          <span className={styles.time}>
            {formatTime(message.createdAt)}
            {receipt && (
              <svg
                className={receipt === "read" ? styles.receiptRead : styles.receiptSent}
                viewBox="0 0 16 16"
                width="12"
                height="12"
                role="img"
                aria-label={receipt === "read" ? "Lu" : "Distribué"}
              >
                <path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </span>
          <div className={styles.tools} ref={menuRef}>
            <div className={styles.menu}>
              <button
                type="button"
                className={styles.menuTrigger}
                onClick={() => {
                  setPickerOpen(false);
                  setMenuOpen((open) => !open);
                }}
                aria-label="Actions sur ce message"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                ⋯
              </button>
              {menuOpen && (
                <div className={styles.menuList} role="menu">
                  <button type="button" role="menuitem" className={styles.menuItem} onClick={copyBody}>
                    {copied ? "Copié ✓" : "Copier"}
                  </button>
                  {!isOwn && !readOnly && (
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      onClick={() => {
                        setMenuOpen(false);
                        setReportOpen(true);
                      }}
                    >
                      Signaler
                    </button>
                  )}
                  {canDelete && (
                    <form action={formAction} className={styles.deleteForm}>
                      <input type="hidden" name="messageId" value={message.id} />
                      <button
                        type="submit"
                        role="menuitem"
                        disabled={pending}
                        className={`${styles.menuItem} ${styles.menuItemDanger}`}
                      >
                        Supprimer
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        {pickerOpen && (
          <div className={isOwn ? styles.pickerOwn : styles.picker} ref={pickerRef} role="group" aria-label="Choisir une réaction">
            {CHAT_REACTION_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className={emoji === myReaction ? styles.pickerEmojiActive : styles.pickerEmoji}
                onClick={() => react(emoji)}
                aria-pressed={emoji === myReaction}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
        <p className={styles.body}>
          {bodySegments.map((segment, index) =>
            segment.type === "everyone" ? (
              <strong key={index} className={styles.mentionEveryone}>
                {segment.text}
              </strong>
            ) : segment.type === "mention" ? (
              <PlayerLink
                key={index}
                userId={segment.userId}
                pseudo={segment.text}
                className={segment.userId === currentUserId ? styles.mentionMe : styles.mention}
              />
            ) : (
              <span key={index}>{segment.text}</span>
            )
          )}
        </p>
        {counts.length > 0 && (
          <div className={styles.reactions}>
            {counts.map(({ emoji, count }) => (
              <button
                key={emoji}
                type="button"
                className={emoji === myReaction ? styles.pillMine : styles.pill}
                onClick={() => handlePillClick(emoji)}
                onPointerDown={() => startPillPress(emoji)}
                onPointerUp={endPillPress}
                onPointerLeave={endPillPress}
                onPointerCancel={endPillPress}
                aria-pressed={emoji === myReaction}
                aria-label={`${emoji} ${count} : ${reactorNames(emoji)}`}
              >
                <span aria-hidden="true">{emoji}</span> {count}
              </button>
            ))}
            {whoEmoji && (
              <div className={styles.who} ref={whoRef} role="status">
                <span aria-hidden="true">{whoEmoji}</span> {reactorNames(whoEmoji)}
              </div>
            )}
          </div>
        )}
      </div>
      {!isOwn && !readOnly && (
        <ReportMessageDialog messageId={message.id} isOpen={reportOpen} onClose={() => setReportOpen(false)} />
      )}
      {state?.error && (
        <p role="alert" className={styles.error}>
          {state.error}
        </p>
      )}
    </div>
  );
}
