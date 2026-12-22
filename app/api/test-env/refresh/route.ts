import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { invalidateAllCommonData } from "@/lib/cache/commonData";
import { TEAM_INSIGHTS_TAG } from "@/lib/queries/teamInsights";
import { isTestEnv } from "@/lib/testEnv/config";

// Version de test seulement : vide les caches après `npm run test:reset`.
// Protégée par la garde d'accès (proxy.ts) ; inexistante en production.
export const runtime = "nodejs";

export async function POST(): Promise<Response> {
  if (!isTestEnv()) return new NextResponse(null, { status: 404 });
  invalidateAllCommonData();
  revalidateTag(TEAM_INSIGHTS_TAG, { expire: 0 });
  revalidateTag("teams", { expire: 0 });
  return NextResponse.json({ refreshed: true });
}
