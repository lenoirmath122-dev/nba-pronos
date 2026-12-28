import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerClient } from "@/lib/supabase/server";
import { pageMetadata } from "@/lib/seo";
import { getInvitedLeagueName } from "@/lib/queries/invitedLeague";
import styles from "@/components/auth/AuthScreen.module.css";

// Lien d'invitation d'une ligue (/rejoindre/<code>), partagé depuis la
// pop-up « Créer une ligue » du Chat. Connecté : on rejoint la ligue (RPC
// join_league, mêmes garde-fous que le formulaire du profil) et on ouvre son
// canal de chat. Visiteur : on affiche le nom de la ligue (et rien d'autre) et
// on l'envoie créer son compte ; le code est repris à la 1re connexion
// (lib/auth/pendingLeague.ts).

export const metadata = pageMetadata({ title: "Rejoindre une ligue", path: "/rejoindre", noindex: true });

export default async function JoinLeaguePage({ params }: { params: Promise<{ code: string }> }) {
  const { code: rawCode } = await params;
  const code = decodeURIComponent(rawCode).trim();

  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const { data, error } = await supabase.rpc("join_league", { p_code: code }).single<{ id: string; name: string }>();
    if (data && !error) redirect(`/chat?canal=${data.id}`);
    return (
      <main className={`${styles.page} photo-page force-photo`}>
        <p>{error?.message ?? "Code de ligue invalide."}</p>
        <Link href="/profile?tab=ligues">Aller à mes ligues</Link>
      </main>
    );
  }

  const leagueName = await getInvitedLeagueName(code);

  return (
    <main className={`${styles.page} photo-page force-photo`}>
      <div className={`${styles.card} glass-card`}>
        <h1 className={styles.cardTitle}>
          {leagueName ? <>Tu es invité dans « {leagueName} »</> : "On t'invite dans une ligue"}
        </h1>
        <p className={styles.hint}>Pronostique les matchs NBA avec tes amis. C&apos;est gratuit.</p>
        <a className={styles.submit} style={LINK_BUTTON} href={`/rejoindre/${encodeURIComponent(code)}/commencer`}>
          Créer mon compte et rejoindre
        </a>
        <a
          className={styles.secondary}
          style={LINK_BUTTON}
          href={`/rejoindre/${encodeURIComponent(code)}/commencer?vers=login`}
        >
          J&apos;ai déjà un compte
        </a>
        <p className={styles.hint}>
          Code de la ligue : <strong>{code}</strong>
        </p>
      </div>
    </main>
  );
}

// Les styles de bouton d'AuthScreen visent des <button> : centrage pour un lien.
const LINK_BUTTON = { display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" } as const;
