"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { login } from "@/lib/auth/actions";
import { registerPronos, requestLoginLink } from "@/lib/auth/guest";
import { BASKET_KEY, parseBasket, type BasketItem } from "@/lib/publicHome/basket";
import { PSEUDO_MAX_LENGTH } from "@/lib/pseudo/rules";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { OpenInBrowserNotice } from "@/components/auth/OpenInBrowserNotice";
import styles from "@/components/auth/AuthScreen.module.css";
import { SIGNUP_EMAIL_NOTICE } from "@/lib/email/preferences";

import gate from "./AuthGateModal.module.css";

// Modale du mode invité. Premier écran : « Créer un compte » ou « J'ai déjà un
// compte ».
// - Inscription : chemin unique registerPronos (compte PENDING + lien magique) ;
//   l'e-mail déjà connu reçoit un lien de connexion, sans fuite sur qui est inscrit.
// - Connexion : Google ou e-mail + mot de passe (action login). Les comptes créés
//   par lien magique n'ont pas de mot de passe : repli « Recevoir un lien ».

type View = "choice" | "signup" | "login" | "link";

function readBasket(): BasketItem[] {
  try {
    return parseBasket(window.localStorage.getItem(BASKET_KEY));
  } catch {
    return [];
  }
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <p className={styles.linkLine}>
      <button type="button" className={gate.switch} onClick={onClick}>
        ← Retour
      </button>
    </p>
  );
}

function SignupView({ onSent }: { onSent: (email: string) => void }) {
  const [pseudo, setPseudo] = useState("");
  const [email, setEmail] = useState("");
  const [age, setAge] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await registerPronos({ pseudo, email, ageConfirmed: age, items: readBasket() });
      if (result.ok) onSent(email.trim());
      else setError(result.error);
    });
  }

  return (
    <>
      <form onSubmit={submit} className={styles.form}>
        <div className={styles.field}>
          <label htmlFor="gate-pseudo" className={styles.fieldLabel}>
            Pseudo
          </label>
          <input
            id="gate-pseudo"
            type="text"
            required
            maxLength={PSEUDO_MAX_LENGTH}
            autoComplete="nickname"
            value={pseudo}
            onChange={(e) => setPseudo(e.target.value)}
            className={styles.input}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="gate-email" className={styles.fieldLabel}>
            Email
          </label>
          <input
            id="gate-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={styles.input}
          />
        </div>
        <div className={styles.checkboxField}>
          <input
            id="gate-age"
            type="checkbox"
            checked={age}
            onChange={(e) => setAge(e.target.checked)}
            className={styles.checkbox}
          />
          <label htmlFor="gate-age" className={styles.checkboxLabel}>
            J&apos;ai 15 ans ou plus
          </label>
        </div>
        {error ? (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={pending} className={styles.submit}>
          {pending ? "Envoi…" : "Créer mon compte"}
        </button>
        <p className={styles.hint}>{SIGNUP_EMAIL_NOTICE}</p>
      </form>
      <p className={styles.separator}>ou</p>
      <GoogleButton />
      <OpenInBrowserNotice />
    </>
  );
}

function LoginView({ onForgot }: { onForgot: () => void }) {
  const [state, formAction, pending] = useActionState(login, undefined);

  return (
    <>
      <GoogleButton />
      <OpenInBrowserNotice />
      <p className={styles.separator}>ou</p>
      <form action={formAction} className={styles.form}>
        <div className={styles.field}>
          <label htmlFor="gate-login-email" className={styles.fieldLabel}>
            Email
          </label>
          <input
            id="gate-login-email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className={styles.input}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="gate-login-password" className={styles.fieldLabel}>
            Mot de passe
          </label>
          <input
            id="gate-login-password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
            className={styles.input}
          />
        </div>
        {state?.error ? (
          <p role="alert" className={styles.error}>
            {state.error}
          </p>
        ) : null}
        <button type="submit" disabled={pending} className={styles.submit}>
          {pending ? "Connexion…" : "Se connecter"}
        </button>
      </form>
      <p className={styles.linkLine}>
        <button type="button" className={gate.switch} onClick={onForgot}>
          Pas de mot de passe ? Recevoir un lien
        </button>
      </p>
    </>
  );
}

function LinkView({ onSent }: { onSent: (email: string) => void }) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await requestLoginLink(email);
      if (result.ok) onSent(email.trim());
      else setError(result.error);
    });
  }

  return (
    <form onSubmit={submit} className={styles.form}>
      <div className={styles.field}>
        <label htmlFor="gate-link-email" className={styles.fieldLabel}>
          Email
        </label>
        <input
          id="gate-link-email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={styles.input}
        />
      </div>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={styles.submit}>
        {pending ? "Envoi…" : "Recevoir le lien"}
      </button>
    </form>
  );
}

const TITLES: Record<View, string> = {
  choice: "Crée ton compte pour continuer",
  signup: "Créer un compte",
  login: "Connexion",
  link: "Reçois un lien de connexion",
};

export function AuthGateModal({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<View>("choice");
  const [sentTo, setSentTo] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog ref={dialogRef} className={gate.dialog} onClose={onClose} aria-labelledby="gate-title">
      <div className={gate.content}>
        <button type="button" onClick={() => dialogRef.current?.close()} className={gate.close} aria-label="Fermer">
          ×
        </button>
        {sentTo ? (
          <>
            <h2 id="gate-title" className={styles.cardTitle}>
              Vérifie ta boîte mail
            </h2>
            <p className={styles.hint}>
              On t&apos;a envoyé un lien : un clic et tu reprends là où tu en étais. Rien reçu ? Regarde les spams.
            </p>
          </>
        ) : (
          <>
            <h2 id="gate-title" className={styles.cardTitle}>
              {TITLES[view]}
            </h2>
            {view === "choice" ? (
              <>
                <button type="button" className={styles.submit} onClick={() => setView("signup")}>
                  Créer un compte
                </button>
                <button type="button" className={styles.secondary} onClick={() => setView("login")}>
                  J&apos;ai déjà un compte
                </button>
              </>
            ) : null}
            {view === "signup" ? <SignupView onSent={setSentTo} /> : null}
            {view === "login" ? <LoginView onForgot={() => setView("link")} /> : null}
            {view === "link" ? <LinkView onSent={setSentTo} /> : null}
            {view !== "choice" ? <BackButton onClick={() => setView(view === "link" ? "login" : "choice")} /> : null}
          </>
        )}
      </div>
    </dialog>
  );
}
