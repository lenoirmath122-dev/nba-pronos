import "server-only";
import { getServiceClient } from "@/lib/supabase/service";
import { sendPushToSubscriptions, type PushSubscriptionRow } from "@/lib/push/send";

// Notification push aux ADMINS à chaque nouveau compte (demande de
// l'utilisateur, 06/12/2026). Appelée là où un compte est créé, à côté de
// trackAccountCreated() : formulaire d'inscription (lib/auth/actions.ts),
// inscription invitée (lib/auth/guest.ts) et premier retour Google
// (app/auth/callback/route.ts). Le clic ouvre le fil privé avec le nouveau
// joueur, pour l'accueillir.

type NewSignup = {
  userId: string;
  /** null pour Google : le pseudo se choisit à l'étape suivante. */
  pseudo: string | null;
  method: "email" | "guest" | "google";
};

const METHOD_LABEL: Record<NewSignup["method"], string> = {
  email: "inscription",
  guest: "inscription depuis l'accueil invité (lien à valider)",
  google: "connexion Google (pseudo pas encore choisi)",
};

/** Ne lève jamais : une notif ratée ne doit pas bloquer l'inscription. */
export async function notifyAdminsNewSignup(signup: NewSignup): Promise<void> {
  try {
    const supabase = getServiceClient();
    const { data: admins } = await supabase.from("users").select("id").eq("role", "ADMIN").eq("status", "ACTIVE");
    const adminIds = (admins ?? []).map((r) => r.id as string).filter((id) => id !== signup.userId);
    if (adminIds.length === 0) return;

    const { data: subsData } = await supabase
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh_key, auth_key")
      .in("user_id", adminIds);
    const subscriptions = (subsData ?? []) as PushSubscriptionRow[];
    if (subscriptions.length === 0) return;

    const { deadSubscriptionIds } = await sendPushToSubscriptions(subscriptions, {
      title: "Nouvel inscrit 🏀",
      body: `${signup.pseudo ?? "Un nouveau joueur"} vient d'arriver (${METHOD_LABEL[signup.method]}).`,
      url: `/chat?canal=dm-${signup.userId}`,
    });

    if (deadSubscriptionIds.length > 0) {
      await supabase.from("push_subscriptions").delete().in("id", deadSubscriptionIds);
    }
  } catch (error) {
    console.error("notifyAdminsNewSignup: échec non bloquant", error);
  }
}
