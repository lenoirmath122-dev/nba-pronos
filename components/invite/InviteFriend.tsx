"use client";

import { useState, useTransition } from "react";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { createLeagueAction } from "@/lib/actions/leagues";
import {
  copyInvite,
  inviteUrl,
  inviteView,
  mergeLeagues,
  selectedLeague,
  shareInvite,
  type InviteLeague,
} from "@/lib/invite/invite";
import styles from "./InviteFriend.module.css";

// Bouton « Inviter un ami » (Classement, Chat, Profil) : choix de la ligue,
// lien /rejoindre/<code> à copier ou partager, création d'une ligue dans la
// même fenêtre. Les codes viennent du serveur sous RLS (membres seulement).

export function InviteFriend({ leagues }: { leagues: InviteLeague[] }) {
  const [open, setOpen] = useState(false);
  const [wantsCreate, setWantsCreate] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [created, setCreated] = useState<InviteLeague[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<"copied" | "failed" | null>(null);
  const [pending, startTransition] = useTransition();

  const all = mergeLeagues(leagues, created);
  const league = selectedLeague(all, selectedId);
  const view = inviteView(all, wantsCreate);

  function close() {
    setOpen(false);
    setWantsCreate(false);
    setName("");
    setError(null);
    setFeedback(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await createLeagueAction(name);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCreated((previous) => [...previous, { id: result.id, name: result.name, code: result.code }]);
      setSelectedId(result.id);
      setWantsCreate(false);
      setName("");
      setFeedback(null);
    });
  }

  async function copy(url: string) {
    setFeedback(await copyInvite(navigator, url));
  }

  async function share(url: string, leagueName: string) {
    const outcome = await shareInvite(navigator, url, leagueName);
    if (outcome === "copied" || outcome === "failed") setFeedback(outcome);
  }

  // La fenêtre n'existe qu'après un clic : window est disponible.
  const url = open && league ? inviteUrl(window.location.origin, league.code) : "";

  return (
    <>
      <button type="button" className={`${styles.trigger} glass-card`} onClick={() => setOpen(true)}>
        <span className={styles.plus} aria-hidden="true">
          +
        </span>
        <span className={styles.triggerText}>
          Inviter un ami
          <small>Envoie-lui un lien, il rejoint ta ligue</small>
        </span>
      </button>
      {open && (
        <ModalDialog title={view === "create" ? "Créer une ligue" : "Inviter un ami"} onClose={close}>
          <div className={styles.body}>
            {view === "create" ? (
              <form onSubmit={submit} className={styles.form}>
                {all.length === 0 && <p className={styles.note}>Pour inviter un ami, crée d&apos;abord ta ligue.</p>}
                <label htmlFor="invite-league-name">Nom de la ligue</label>
                <input
                  id="invite-league-name"
                  className={styles.input}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={40}
                  required
                />
                {error && (
                  <p role="alert" className={styles.error}>
                    {error}
                  </p>
                )}
                <button type="submit" className={styles.primary} disabled={pending || name.trim().length === 0}>
                  {pending ? "Création…" : "Créer"}
                </button>
                {all.length > 0 && (
                  <button type="button" className={styles.secondary} onClick={() => setWantsCreate(false)}>
                    Retour
                  </button>
                )}
              </form>
            ) : (
              league && (
                <>
                  <p className={styles.note}>Dans quelle ligue ?</p>
                  <div className={styles.pills}>
                    {all.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`${styles.pill} ${item.id === league.id ? styles.pillOn : ""}`}
                        aria-pressed={item.id === league.id}
                        onClick={() => {
                          setSelectedId(item.id);
                          setFeedback(null);
                        }}
                      >
                        {item.name}
                      </button>
                    ))}
                    <button type="button" className={`${styles.pill} ${styles.pillNew}`} onClick={() => setWantsCreate(true)}>
                      + Créer une ligue
                    </button>
                  </div>
                  <p className={styles.link}>{url.replace(/^https?:\/\//, "")}</p>
                  <div className={styles.actions}>
                    <button type="button" className={styles.secondary} onClick={() => copy(url)}>
                      {feedback === "copied" ? "Lien copié" : "Copier le lien"}
                    </button>
                    <button type="button" className={styles.primary} onClick={() => share(url, league.name)}>
                      Partager
                    </button>
                  </div>
                  <p role="status" className={styles.note}>
                    {feedback === "failed" ? "Copie impossible : sélectionne le lien ci-dessus." : ""}
                  </p>
                </>
              )
            )}
          </div>
        </ModalDialog>
      )}
    </>
  );
}
