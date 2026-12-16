"use client";

import { useState, useTransition } from "react";
import { cancelBroadcast } from "@/lib/actions/admin-notifications";
import { CHANNELS_LABEL, KIND_LABEL, type BroadcastTarget } from "@/lib/admin-notify";
import { parisDateTimeLabel } from "@/lib/dates/paris";
import type { HistoryItem } from "@/lib/queries/admin-notifications";
import styles from "./Notifications.module.css";

const STATUS_LABEL: Record<string, string> = {
  draft: "Brouillon",
  scheduled: "Programmé",
  sending: "Envoi en cours",
  sent: "Envoyé",
  cancelled: "Annulé",
  failed: "Échec",
};

type Props = {
  items: HistoryItem[];
  players: { id: string; pseudo: string }[];
  competitions: { id: string; name: string }[];
};

export function BroadcastHistory({ items, players, competitions }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function describe(target: BroadcastTarget): string {
    if (target.type === "all") return "tous";
    if (target.type === "segment") return "sans prono ce soir";
    if (target.type === "competition") return competitions.find((c) => c.id === target.ids[0])?.name ?? "une compétition";
    if (target.ids.length > 3) return `${target.ids.length} joueurs`;
    return target.ids.map((id) => players.find((p) => p.id === id)?.pseudo ?? "?").join(", ");
  }

  function cancel(id: string) {
    if (!window.confirm("Annuler cet envoi programmé ?")) return;
    setError(null);
    startTransition(async () => {
      const result = await cancelBroadcast(id);
      if (!result.success) setError(result.error);
    });
  }

  if (items.length === 0) return <p className={styles.meta}>Aucun envoi pour l&apos;instant.</p>;

  return (
    <>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <ul className={styles.list}>
        {items.map((item) => {
          const c = item.counts;
          const when = item.sentAt ?? item.scheduledAt ?? item.createdAt;
          return (
            <li key={item.id} className={styles.item}>
              <p className={styles.itemTitle}>{item.title}</p>
              <p className={styles.meta}>
                {STATUS_LABEL[item.status] ?? item.status} · {parisDateTimeLabel(when)} · {KIND_LABEL[item.kind]}
                {item.isTest ? " · test" : ` · ${describe(item.target)}`} · {CHANNELS_LABEL[item.channels]}
              </p>
              <p className={styles.meta}>{item.body}</p>
              {item.status !== "scheduled" && item.status !== "cancelled" && (
                <p className={styles.meta}>
                  Push {c.push_sent ?? 0} (reçus {c.push_acked ?? 0}) · e-mail {c.email_sent ?? 0}
                  {c.email_fallback ? ` dont rattrapage ${c.email_fallback}` : ""} · désinscrits {c.skipped_optout ?? 0} ·
                  injoignables {c.unreachable ?? 0}
                  {c.errors ? ` · erreurs ${c.errors}` : ""}
                </p>
              )}
              {item.status === "scheduled" && (
                <div className={styles.actions}>
                  <button type="button" className={styles.danger} disabled={isPending} onClick={() => cancel(item.id)}>
                    Annuler l&apos;envoi
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
