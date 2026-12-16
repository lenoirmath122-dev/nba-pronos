import "server-only";
import { getServerClient } from "@/lib/supabase/server";

// Garde des actions admin : session + rôle (`is_admin()`, lu en base).

export type AdminSession = { supabase: Awaited<ReturnType<typeof getServerClient>>; userId: string };

export async function requireAdmin(): Promise<AdminSession | { error: string }> {
  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Tu dois être connecté." };
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return { error: "Réservé aux admins." };
  return { supabase, userId: user.id };
}

export const isFailure = (value: AdminSession | { error: string }): value is { error: string } => "error" in value;
