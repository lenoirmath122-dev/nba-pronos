// RLS du fil privé « Équipe Panier Ballon » (migration
// 20261224090000_chat_direct_player_opens.sql) : un joueur actif ouvre SON fil,
// personne d'autre ne le lit ni n'y écrit, les droits admin ne changent pas.

import { type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSignedInTestUser, newRunId, purgeLeftoverTestUsers, serviceClient } from "./fixtures";

const RUN_ID = newRunId();
const DOMAIN = "@chatdm-test.local";

type TestUser = { id: string; client: SupabaseClient };

let player: TestUser;
let other: TestUser;
let disabled: TestUser;
let admin: TestUser;

const post = (author: TestUser, peerId: string, body: string, userId = author.id) =>
  author.client.from("chat_messages").insert({ scope_type: "DIRECT", peer_id: peerId, user_id: userId, body });

const read = async (reader: TestUser, peerId: string) => {
  const { data, error } = await reader.client.from("chat_messages").select("body").eq("scope_type", "DIRECT").eq("peer_id", peerId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => row.body as string);
};

/** `chat_messages.user_id` n'a pas de cascade : les messages des comptes de test
 *  partent d'abord, sinon leur suppression échoue en silence. */
async function purge() {
  const { data } = await serviceClient.auth.admin.listUsers({ perPage: 200 });
  const ids = (data?.users ?? []).filter((u) => u.email?.endsWith(DOMAIN)).map((u) => u.id);
  if (ids.length > 0) {
    const { error } = await serviceClient.from("chat_messages").delete().in("user_id", ids);
    if (error) throw new Error(`Purge des messages de test : ${error.message}`);
  }
  await purgeLeftoverTestUsers(DOMAIN);
}

beforeAll(async () => {
  await purge();
  player = await createSignedInTestUser("dmp", RUN_ID, DOMAIN);
  other = await createSignedInTestUser("dmo", RUN_ID, DOMAIN);
  disabled = await createSignedInTestUser("dmd", RUN_ID, DOMAIN);
  admin = await createSignedInTestUser("dma", RUN_ID, DOMAIN);
  const promoted = await serviceClient.from("users").update({ role: "ADMIN" }).eq("id", admin.id);
  const banned = await serviceClient.from("users").update({ status: "DISABLED" }).eq("id", disabled.id);
  if (promoted.error || banned.error) throw new Error("Préparation des comptes de test échouée");
});

afterAll(async () => {
  await purge();
});

describe("fil privé avec l'équipe", () => {
  it("un joueur actif écrit le premier message de son fil et le relit", async () => {
    expect((await post(player, player.id, "bonjour")).error).toBeNull();
    expect(await read(player, player.id)).toEqual(["bonjour"]);
  });

  it("un autre joueur ne lit pas ce fil et ne peut pas y écrire", async () => {
    expect(await read(other, player.id)).toEqual([]);
    expect((await post(other, player.id, "intrus")).error).not.toBeNull();
  });

  it("un joueur ne signe pas à la place d'un autre", async () => {
    expect((await post(other, player.id, "usurpé", player.id)).error).not.toBeNull();
  });

  it("un compte non actif est refusé", async () => {
    expect((await post(disabled, disabled.id, "non")).error).not.toBeNull();
  });

  it("admin : voit le fil ouvert par le joueur, répond, écrit à n'importe qui", async () => {
    expect(await read(admin, player.id)).toContain("bonjour");
    expect((await post(admin, player.id, "réponse")).error).toBeNull();
    expect((await post(admin, other.id, "bienvenue")).error).toBeNull();
    expect(await read(player, player.id)).toContain("réponse");
  });

  it("admin : toujours pas de fil avec lui-même", async () => {
    expect((await post(admin, admin.id, "moi")).error).not.toBeNull();
  });
});
