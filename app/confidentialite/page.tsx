import { ConsentSettingsLink } from "@/components/consent/ConsentSettingsLink";
import { getServerClient } from "@/lib/supabase/server";
import { ScreenShell } from "@/components/nav/ScreenShell";
import { BackButton } from "@/components/ui/BackButton";
import styles from "./page.module.css";
import { pageMetadata } from "@/lib/seo";

// Politique de confidentialité — route physique unique, hors des route
// groups (public)/(app), même patron que /regles (T6a §3.2/§8.1) : visiteur
// ou joueur connecté, contenu identique. Contenu sourcé sur le cadrage
// juridique complet (Cadrage/Juridique/conseils_juridiques_deploiement_
// application.md §9 registre des traitements + Cadrage/Juridique/
// politique_confidentialite.md, chantier RGPD du 02-03/09/2026).
export const metadata = pageMetadata({
  title: "Politique de confidentialité",
  path: "/confidentialite",
  description: "Comment Panier Ballon traite tes données personnelles.",
});

export default async function ConfidentialitePage() {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <ScreenShell authenticated={user !== null}>
      <div className={`${styles.page} photo-page`}>
        <div className={`${styles.header} glass-card`}>
          <BackButton />
          <p className={styles.title}>Politique de confidentialité</p>
          <p className={styles.intro}>Ce que Panier Ballon fait de vos données, et comment les contrôler.</p>
          <p className={styles.intro}>Mise à jour le 24/11/2026.</p>
        </div>

        <section className={`${styles.section} glass-card`} aria-label="Qui est responsable de vos données">
          <h2 className={styles.sectionTitle}>1. Qui est responsable de vos données ?</h2>
          <p className={styles.body}>
            Panier Ballon est édité par Mathieu Lenoir, particulier, en nom propre — voir les mentions légales
            pour les coordonnées complètes. C&apos;est cette personne qui est responsable du traitement de vos
            données au sens du RGPD.
          </p>
          <p className={styles.body}>
            Panier Ballon est un service <strong>gratuit</strong>. <strong>Une déclaration d&apos;âge est
            demandée à l&apos;inscription</strong> (certifier avoir 15 ans ou plus) : le service n&apos;est pas
            accessible en dessous de ce seuil, mais reste, au-delà, ouvert aux mineurs de 15 à 17 ans comme aux
            majeurs (voir §7 &quot;Mineurs&quot; ci-dessous).
          </p>
        </section>

        <section className={`${styles.section} glass-card`} aria-label="Données collectées">
          <h2 className={styles.sectionTitle}>2. Quelles données on collecte, pourquoi, et combien de temps</h2>
          <p className={styles.body}>Voici toutes les données que Panier Ballon collecte à ce jour :</p>
          <ul className={styles.list}>
            <li className={styles.listItem}>
              <span>
                <strong>Pseudo et e-mail</strong> — pour créer votre compte et vous authentifier (exécution du
                contrat), conservés tant que votre compte est actif. Votre pseudo, vos points et votre rang
                apparaissent dans le classement et le bracket, consultables sans compte et pouvant être
                référencés par les moteurs de recherche ; votre e-mail n&apos;est jamais affiché.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Bio, équipe favorite, préférences d&apos;affichage</strong> — pour personnaliser votre
                profil (exécution du contrat), conservés tant que votre compte est actif.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Vos pronostics</strong> (pronos de match, pronos perso, résultats, statuts) — le cœur du service (exécution du
                contrat), conservés tant que votre compte est actif.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Le texte libre de vos pronos personnalisés</strong> — structuré automatiquement par une
                intelligence artificielle (Anthropic/Claude) pour calculer une probabilité (exécution du
                contrat), conservé tant que votre compte est actif.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Le texte hebdomadaire humoristique</strong> — chaque semaine, une intelligence artificielle
                (Anthropic/Claude) rédige un court texte à partir du texte de certains pronos et du pseudo des
                joueurs concernés ; un administrateur le relit avant publication (intérêt légitime : animer le
                jeu). Vous pouvez demander à ne pas y être cité depuis votre profil : l&apos;effet est
                rétroactif, vous y apparaissez alors comme « un joueur discret ». Si vous supprimez votre compte,
                vous n&apos;y êtes plus nommé (« un ancien joueur »). Les textes de pronos retenus pour la
                rédaction sont conservés tant que votre compte est actif ; le texte publié est conservé sans
                lien vers vous une fois votre compte supprimé.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Vos messages de chat</strong> — pour les échanges entre membres d&apos;une ligue ou du
                canal général (exécution du contrat / intérêt légitime), conservés tant que votre compte est
                actif.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Participation à une opération avec lots</strong> (par exemple les cartes cadeaux de la NBA
                Cup) — votre pseudo, votre bracket et vos pronos servent à établir les classements et à désigner
                les gagnants, uniquement au classement (exécution du règlement de l&apos;opération). Si vous
                gagnez, on vous contacte et on vous envoie votre carte cadeau par l&apos;e-mail de votre compte ; aucune
                adresse postale n&apos;est obligatoire. Les échanges avec les gagnants et la preuve d&apos;envoi sont
                supprimés 6 mois après la remise du lot. Votre pseudo de gagnant peut être annoncé sur Instagram et
                dans l&apos;appli ; vous pouvez le refuser sans perdre votre lot. Le détail figure dans le règlement de
                chaque opération.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Vos signalements de bug</strong> — pour le support technique (intérêt légitime),
                conservés tant que votre compte est actif.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Abonnement aux notifications push</strong> — si vous les activez (votre consentement),
                conservé tant que l&apos;abonnement est actif.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>E-mails de jeu</strong> — rappels de pronos, résultats du matin et récap du chat, envoyés
                à l&apos;adresse de votre compte tant que vous n&apos;avez pas activé les notifications push (qui
                les remplacent) ou désactivé ces e-mails. Vous les réglez dans Profil › Notifications, ou en un
                clic depuis le lien présent dans chaque e-mail. Les annonces de nouvelles compétitions ne sont
                envoyées que si vous les avez demandées, et nous conservons la date de cette demande. Nous
                gardons un journal des envois (sans l&apos;adresse), pour ne jamais envoyer deux fois le même
                e-mail.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Actions des administrateurs</strong> (validation de pronos, changements de rôle...) —
                traçabilité des décisions (intérêt légitime), conservées tant que le compte concerné est actif.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Confirmation d&apos;avoir 15 ans ou plus</strong> (case cochée à l&apos;inscription,
                horodatée) — vérifier votre éligibilité à l&apos;inscription (obligation légale), conservée tant
                que votre compte est actif.
              </span>
            </li>
          </ul>
          <p className={styles.note}>
            Ce qu&apos;on ne collecte pas : date de naissance précise (nous ne demandons qu&apos;une confirmation
            du seuil de 15 ans, jamais votre date de naissance), adresse postale, données professionnelles,
            adresse IP.
          </p>
          <p className={styles.body}>
            Panier Ballon ne supprime aujourd&apos;hui aucune donnée automatiquement — vos données restent tant
            que votre compte existe, et sont supprimées seulement si vous en faites la demande (voir §5, &quot;Vos
            droits&quot;). C&apos;est un choix assumé, adapté à la taille actuelle du service, pas un oubli — il
            sera revu si le service s&apos;ouvre plus largement.
          </p>
        </section>

        <section className={`${styles.section} glass-card`} aria-label="Prestataires">
          <h2 className={styles.sectionTitle}>3. Qui a accès à vos données (nos prestataires)</h2>
          <p className={styles.body}>
            Nous faisons appel aux prestataires suivants pour faire fonctionner Panier Ballon. Aucun d&apos;eux
            n&apos;est autorisé à utiliser vos données pour son propre compte.
          </p>
          <ul className={styles.list}>
            <li className={styles.listItem}>
              <span>
                <strong>Supabase</strong> — hébergement de la base de données, authentification. Toutes vos
                données de compte et d&apos;activité.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Vercel</strong> — hébergement technique de l&apos;application. Vos requêtes lorsque vous
                utilisez l&apos;application.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Anthropic (Claude)</strong> — structuration automatique par IA du texte de vos pronos
                personnalisés, et rédaction du texte hebdomadaire humoristique. Le texte que vous saisissez pour
                un prono personnalisé, et, pour le texte hebdomadaire, votre pseudo avec le texte de certains de
                vos pronos (sauf si vous avez demandé à ne pas être cité).
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Resend</strong> — envoi des e-mails de jeu (rappels, résultats, récap du chat). Votre
                adresse e-mail et le contenu de l&apos;e-mail.
              </span>
            </li>
            <li className={styles.listItem}>
              <span>
                <strong>Service de notification push de votre navigateur</strong> (Google, Mozilla ou Apple
                selon le cas) — relais technique des notifications, si vous les activez.
              </span>
            </li>
          </ul>
          <p className={styles.note}>
            Anthropic est une société américaine — le texte de vos pronos personnalisés lui est transmis pour être
            analysé, ce qui constitue un transfert hors de l&apos;Union européenne. Ce transfert est encadré par
            les clauses contractuelles types (SCC) de la Commission européenne, intégrées par défaut aux
            conditions commerciales d&apos;Anthropic.
          </p>
          <p className={styles.body}>
            Nous ne faisons appel à aucun service externe de mesure d&apos;audience, de publicité, ni de paiement.
            Nous mesurons en interne, de façon anonyme, la fréquentation du site (une visite par appareil et
            par jour) et le parcours des visiteurs de la page d&apos;accueil (match choisi, pronos ajoutés,
            inscription), ainsi que la source de la visite (paramètres du lien
            suivi, site d&apos;origine) et le type de navigateur utilisé (par exemple celui d&apos;Instagram), sans
            enregistrer votre adresse IP ni votre User-Agent. Les mesures conservées ne contiennent aucun
            identifiant de compte ; seul l&apos;identifiant de visiteur est gardé temporairement avec votre
            inscription en cours, pour relier la validation de votre e-mail à votre visite, puis supprimé à la
            validation (ou avec le compte en attente non validé). Ces mesures sont conservées 25 mois au plus.
          </p>
        </section>

        <section id="cookies" className={`${styles.section} glass-card`} aria-label="Cookies">
          <h2 className={styles.sectionTitle}>4. Cookies</h2>
          <p className={styles.body}>
            <strong>Sans votre accord</strong>, Panier Ballon n&apos;utilise que des cookies et technologies
            nécessaires au service : un cookie de session pour vous garder connecté, un cookie technique lié
            à la vérification anti-robot à l&apos;inscription, un identifiant aléatoire de visiteur (13 mois) et la source du lien d&apos;arrivée (30 jours) servant à cette
            mesure d&apos;audience interne, une préférence d&apos;affichage et votre choix sur les cookies,
            enregistrés localement sur votre appareil (jamais transmis à nos serveurs).
          </p>
          <p className={styles.body}>
            <strong>Avec votre accord</strong> (case à cocher à l&apos;arrivée depuis une de nos publicités, ou bouton
            « Accepter » de « Gérer les cookies »), nous utilisons le pixel de{" "}
            <strong>Meta Platforms Ireland</strong> (Facebook, Instagram) pour mesurer l&apos;efficacité de nos
            publicités : il enregistre les pages vues, la création d&apos;un compte et le premier prono. Aucun
            e-mail, pseudo ni mot de passe ne lui est transmis ; Meta reçoit en revanche les informations
            techniques de votre navigateur (adresse IP, type d&apos;appareil) et dépose ses propres cookies
            (_fbp, jusqu&apos;à 90 jours). Pour cette collecte, Meta et Panier Ballon sont responsables
            conjoints ; Meta traite ensuite ces données selon sa propre politique, éventuellement hors de
            l&apos;Union européenne. Si vous ne cochez pas la case ou si vous refusez, rien n&apos;est envoyé à Meta.
          </p>
          <p className={styles.body}>
            Votre choix est gardé 6 mois. Vous pouvez le changer ou retirer votre accord à tout
            moment : <ConsentSettingsLink className={styles.inlineButton} />.
          </p>
        </section>

        <section className={`${styles.section} glass-card`} aria-label="Vos droits">
          <h2 className={styles.sectionTitle}>5. Vos droits</h2>
          <p className={styles.body}>
            Conformément au RGPD, vous disposez d&apos;un droit d&apos;accès, de rectification, d&apos;effacement
            et de portabilité de vos données, ainsi que du droit de vous opposer à certains traitements.
          </p>
          <p className={styles.body}>
            Depuis le menu « Profil » (en bas de l&apos;écran), vous pouvez à tout moment télécharger une copie de vos
            données personnelles (« Mes données ») ou supprimer définitivement votre compte (« Supprimer mon
            compte »), sans passer par une demande manuelle.
            Pour toute autre demande (rectification, opposition...), contactez
            panier.ballon.pronos@gmail.com.
          </p>
          <p className={styles.body}>
            Vous disposez également du droit d&apos;introduire une réclamation auprès de la CNIL (www.cnil.fr) si
            vous estimez que vos droits ne sont pas respectés.
          </p>
        </section>

        <section className={`${styles.section} glass-card`} aria-label="Sécurité">
          <h2 className={styles.sectionTitle}>6. Sécurité</h2>
          <p className={styles.body}>
            Nous mettons en œuvre des mesures de sécurité proportionnées à la nature du service : séparation des
            rôles administrateur/joueur, restrictions d&apos;accès à la base de données, protection des secrets
            techniques.
          </p>
        </section>

        <section className={`${styles.section} glass-card`} aria-label="Mineurs">
          <h2 className={styles.sectionTitle}>7. Mineurs</h2>
          <p className={styles.body}>
            Depuis le 03/09/2026, l&apos;inscription nécessite de certifier avoir 15 ans ou plus (case à cocher,
            déclarative, sans justificatif demandé) — en dessous de ce seuil, la création de compte est refusée,
            faute de mécanisme de consentement parental actuellement en place. Ce seuil suit la règle retenue par
            la CNIL : en France, un mineur de 15 ans ou plus peut consentir seul à un traitement de données
            reposant sur le consentement ; en dessous, le consentement du titulaire de l&apos;autorité parentale
            est requis en plus de celui du mineur. Si vous avez entre 15 et 17 ans et utilisez Panier Ballon, vos
            données sont traitées selon les mêmes règles que celles décrites ci-dessus.
          </p>
        </section>

        <section className={`${styles.section} glass-card`} aria-label="Modification de cette politique">
          <h2 className={styles.sectionTitle}>8. Modification de cette politique</h2>
          <p className={styles.body}>
            Cette politique de confidentialité peut évoluer, notamment si le service change de modèle économique
            ou s&apos;ouvre à un public plus large. Toute modification substantielle vous sera communiquée.
          </p>
        </section>
      </div>
    </ScreenShell>
  );
}
