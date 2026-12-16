import Link from "next/link";
import { getPendingValidationBets, getAutoValidatedBets } from "@/lib/queries/admin-validation";
import { ValidationBetCard } from "@/components/admin/ValidationBetCard";
import { AutoValidatedBetCard } from "@/components/admin/AutoValidatedBetCard";
import { QueueNav } from "@/components/admin/QueueNav";
import { parsePos, pickQueueIndex, queueUrl } from "@/lib/admin/queue";
import styles from "./page.module.css";

// File de validation admin (SPEC_ECRAN_ADMIN_VALIDATION_V0_1, VALIDÉ) —
// deuxième écran du lot Admin. Composant serveur, aucun "use client" (les
// <select> des cartes fonctionnent nativement, sans JS).
//
// 2e section ajoutée le 21/08/2026 (Phase 5 Data NBA) : les paris
// auto-validés par l'IA ne passent plus par la file ci-dessus (voir
// update_bet_structuration) -- listés séparément, seule action possible :
// corriger la difficulté après coup.
//
// Une carte à la fois (CHANTIER_REFONTE_ADMIN, lot 3) : après une décision, le
// pari suivant prend la place. La liste auto-validée, repliée, garde sa
// pagination (`pav`, p1-22).

type SearchParams = {
  validationError?: string;
  validationNotice?: string;
  noticeKind?: string;
  betId?: string;
  pos?: string;
  pav?: string;
};

export default async function AdminValidationPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const pavPage = Math.max(1, Number(sp.pav) || 1);
  const [{ bets, hasMore }, { bets: autoValidatedBets, hasMore: autoHasMore }] = await Promise.all([
    getPendingValidationBets(),
    getAutoValidatedBets(pavPage),
  ]);

  const index = pickQueueIndex(bets.map((bet) => bet.betId), sp.betId, parsePos(sp.pos));
  const current = bets[index];
  const onCurrent = current !== undefined && sp.betId === current.betId;
  const pavLink = (targetPage: number) =>
    queueUrl("/admin/validation", { pos: index, pav: targetPage > 1 ? targetPage : undefined });
  const autoOpen = pavPage > 1 || autoValidatedBets.some((bet) => bet.betId === sp.betId);

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Validation des paris</h1>
      {sp.validationNotice && !sp.betId && (
        <p className={sp.noticeKind === "failure" ? styles.noticeFailure : styles.noticeSuccess} role="status">
          {sp.noticeKind === "failure" ? "✗ " : "✓ "}
          {sp.validationNotice}
        </p>
      )}

      {!current ? (
        <p className={styles.empty}>Rien à valider pour le moment.</p>
      ) : (
        <>
          <QueueNav index={index} total={bets.length} nextHref={queueUrl("/admin/validation", { pos: index + 1 })} />
          {hasMore && <p className={styles.empty}>D&apos;autres paris attendent après ceux-ci.</p>}
          <ul className={styles.list}>
            {/* key : les champs saisis ne suivent pas d'un pari au suivant. */}
            <ValidationBetCard
              key={current.betId}
              bet={current}
              pos={index}
              highlighted={onCurrent}
              error={onCurrent ? sp.validationError : undefined}
              notice={onCurrent ? sp.validationNotice : undefined}
              noticeKind={sp.noticeKind === "success" ? "success" : "failure"}
            />
          </ul>
        </>
      )}

      {autoValidatedBets.length > 0 && (
        <details className={styles.autoDetails} open={autoOpen}>
          <summary className={styles.autoSummary}>Auto-validés par l&apos;IA</summary>
          <ul className={styles.list}>
            {autoValidatedBets.map((bet) => (
              <AutoValidatedBetCard
                key={bet.betId}
                bet={bet}
                error={sp.betId === bet.betId ? sp.validationError : undefined}
              />
            ))}
          </ul>

          {(pavPage > 1 || autoHasMore) && (
            <nav className={styles.pagination} aria-label="Pagination des paris auto-validés">
              {pavPage > 1 ? (
                <Link href={pavLink(pavPage - 1)} className={styles.pageLink}>
                  ← Précédent
                </Link>
              ) : (
                <span />
              )}
              <span className={styles.pageNum}>Page {pavPage}</span>
              {autoHasMore ? (
                <Link href={pavLink(pavPage + 1)} className={styles.pageLink}>
                  Suivant →
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </details>
      )}
    </div>
  );
}
