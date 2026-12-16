import { verifyAckToken } from "@/lib/admin-notify/ackToken";
import { getServiceClient } from "@/lib/supabase/service";

// Accusé de réception d'un push admin, appelé par public/sw.js. Sans session
// (le service worker peut tourner app fermée) : le jeton HMAC désigne la
// livraison et ne permet rien d'autre que la marquer reçue.
export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.EMAIL_UNSUBSCRIBE_SECRET;
  const body = (await request.json().catch(() => null)) as { d?: unknown } | null;
  const deliveryId = secret && typeof body?.d === "string" ? verifyAckToken(body.d, secret) : null;
  if (!deliveryId) return new Response(null, { status: 400 });

  const { error } = await getServiceClient()
    .from("admin_broadcast_deliveries")
    .update({ status: "acked", acked_at: new Date().toISOString() })
    .eq("id", deliveryId)
    .eq("channel", "push")
    .in("status", ["pending", "sent"]);
  return new Response(null, { status: error ? 500 : 204 });
}
