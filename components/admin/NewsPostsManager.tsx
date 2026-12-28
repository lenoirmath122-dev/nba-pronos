"use client";

import { useState, useTransition } from "react";
import {
  publishNewsPost,
  removeNewsPost,
  setNewsPostPinned,
  updateNewsPost,
  type NewsPostResult,
} from "@/lib/actions/admin-news-posts";
import { parisDateTimeLabel } from "@/lib/dates/paris";
import { NEWS_BODY_MAX, NEWS_TITLE_MAX, NEWS_VISIBLE_DAYS, type NewsPost } from "@/lib/newsPosts";
import popupStyles from "@/components/adminPopup/AdminPopup.module.css";
import styles from "@/components/admin/notifications/Notifications.module.css";

// Rédaction et gestion des infos de l'Actualité. Le même formulaire sert à
// publier et à modifier (`editing`).

const EMPTY = { title: "", body: "", url: "" };

export function NewsPostsManager({ posts }: { posts: NewsPost[] }) {
  const [form, setForm] = useState(EMPTY);
  const [pinned, setPinned] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const complete = form.title.trim() !== "" && form.body.trim() !== "";

  function reset() {
    setForm(EMPTY);
    setPinned(false);
    setEditing(null);
  }

  function run(task: () => Promise<NewsPostResult>, onSuccess?: () => void) {
    setFeedback(null);
    startTransition(async () => {
      const result = await task();
      setFeedback(result.success ? { ok: true, text: result.message } : { ok: false, text: result.error });
      if (result.success) onSuccess?.();
    });
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (editing) {
      run(() => updateNewsPost(editing, form), reset);
      return;
    }
    if (!window.confirm("Publier cette info ? Tous les joueurs connectés la verront sur l'Actualité.")) return;
    run(() => publishNewsPost(form, pinned), reset);
  }

  return (
    <>
      <section className={styles.card}>
        <h3 className={styles.sectionTitle}>{editing ? "Modifier l'info" : "Nouvelle info"}</h3>
        <p className={styles.meta}>
          Épinglée : en haut de l&apos;Actualité tant que tu ne la désépingles pas. Sinon : sous la dernière nuit, pendant{" "}
          {NEWS_VISIBLE_DAYS} jours. Ni push ni e-mail.
        </p>
        <form className={styles.form} onSubmit={submit}>
          <label className={styles.field}>
            <span className={styles.fieldHead}>
              <span className={styles.label}>Titre</span>
              <span className={styles.hint}>
                {form.title.length}/{NEWS_TITLE_MAX}
              </span>
            </span>
            <input
              className={styles.input}
              value={form.title}
              maxLength={NEWS_TITLE_MAX}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </label>

          <label className={styles.field}>
            <span className={styles.fieldHead}>
              <span className={styles.label}>Texte</span>
              <span className={styles.hint}>
                {form.body.length}/{NEWS_BODY_MAX}
              </span>
            </span>
            <textarea
              className={styles.input}
              rows={6}
              value={form.body}
              maxLength={NEWS_BODY_MAX}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
            />
          </label>

          <label className={styles.field}>
            <span className={styles.label}>Lien « Voir » (facultatif)</span>
            <input
              className={styles.input}
              placeholder="/play"
              value={form.url}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
            />
            <span className={styles.hint}>Une page de Panier Ballon.</span>
          </label>

          {!editing && (
            <label className={styles.check}>
              <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
              Épingler en haut de l&apos;Actualité
            </label>
          )}

          <div className={styles.actions}>
            <button type="submit" className={styles.primary} disabled={isPending || !complete}>
              {isPending ? "En cours…" : editing ? "Enregistrer" : "Publier"}
            </button>
            {editing && (
              <button type="button" className={styles.secondary} disabled={isPending} onClick={reset}>
                Annuler
              </button>
            )}
          </div>
          {feedback && (
            <p className={feedback.ok ? styles.success : styles.error} role="status">
              {feedback.text}
            </p>
          )}
        </form>
      </section>

      <section className={styles.card}>
        <h3 className={styles.sectionTitle}>Infos publiées</h3>
        {posts.length === 0 ? (
          <p className={styles.meta}>Aucune info pour l&apos;instant.</p>
        ) : (
          <ul className={styles.list}>
            {posts.map((post) => (
              <li key={post.id} className={styles.item}>
                <span className={styles.hint}>
                  {post.pinnedAt ? "📌 Épinglée · " : ""}
                  {parisDateTimeLabel(post.createdAt)}
                </span>
                <p className={styles.itemTitle}>{post.title}</p>
                <p className={popupStyles.body}>{post.body}</p>
                {post.url && <span className={styles.hint}>Lien : {post.url}</span>}
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={isPending}
                    onClick={() => run(() => setNewsPostPinned(post.id, post.pinnedAt === null))}
                  >
                    {post.pinnedAt ? "Désépingler" : "Épingler"}
                  </button>
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={isPending}
                    onClick={() => {
                      setFeedback(null);
                      setEditing(post.id);
                      setForm({ title: post.title, body: post.body, url: post.url ?? "" });
                      window.scrollTo({ top: 0 });
                    }}
                  >
                    Modifier
                  </button>
                  <button
                    type="button"
                    className={styles.danger}
                    disabled={isPending}
                    onClick={() => {
                      if (!window.confirm("Retirer cette info de l'Actualité ?")) return;
                      run(
                        () => removeNewsPost(post.id),
                        () => {
                          if (editing === post.id) reset();
                        }
                      );
                    }}
                  >
                    Retirer
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
