import "server-only";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { INTERNAL_COOKIE } from "@/lib/funnel/events";
import {
  PIXEL_EVENTS_COOKIE,
  PIXEL_EVENTS_COOKIE_MAX_AGE,
  parsePixelEvents,
  type PixelEvent,
} from "./events";

/**
 * Note un événement Meta à envoyer par le navigateur (voir events.ts).
 * À appeler dans une server action ou un route handler, après le succès.
 * Ne lève jamais : la mesure ne doit rien bloquer.
 */
export async function markPixelEvent(event: PixelEvent): Promise<void> {
  try {
    const store = await cookies();
    if (store.get(INTERNAL_COOKIE)) return;
    const events = parsePixelEvents(store.get(PIXEL_EVENTS_COOKIE)?.value);
    if (!events.includes(event)) events.push(event);
    store.set(PIXEL_EVENTS_COOKIE, events.join(","), {
      path: "/",
      maxAge: PIXEL_EVENTS_COOKIE_MAX_AGE,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      // Lu puis effacé par le navigateur (components/consent/MetaPixel.tsx).
      httpOnly: false,
    });
  } catch (e) {
    console.error("meta pixel : marquage en échec —", e instanceof Error ? e.message : e);
  }
}

/**
 * FirstProno : après un enregistrement de `justValidated` pronos VALIDATED,
 * si le joueur n'en a pas d'autres, ce sont ses premiers.
 */
export async function markFirstPronoIfFirst(
  client: SupabaseClient,
  userId: string,
  justValidated: number,
): Promise<void> {
  if (justValidated <= 0) return;
  try {
    const { count, error } = await client
      .from("match_predictions")
      .select("match_id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "VALIDATED");
    if (error || count === null) return;
    if (count <= justValidated) await markPixelEvent("FirstProno");
  } catch (e) {
    console.error("meta pixel : FirstProno en échec —", e instanceof Error ? e.message : e);
  }
}
