import { notFound } from "next/navigation";
import { DraftWizard } from "@/components/admin/drafts/DraftWizard";
import { getDraft, getDraftContext } from "@/lib/queries/admin-drafts";

// Parcours de création d'une compétition (chantier création de compétition,
// lot B). Le brouillon n'est lisible que par un admin (RLS).

export default async function DraftPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ etape?: string }>;
}) {
  const [{ id }, { etape }] = await Promise.all([params, searchParams]);
  const draft = await getDraft(id);
  if (!draft) notFound();
  return <DraftWizard draft={draft} context={await getDraftContext()} initialStep={etape} />;
}
