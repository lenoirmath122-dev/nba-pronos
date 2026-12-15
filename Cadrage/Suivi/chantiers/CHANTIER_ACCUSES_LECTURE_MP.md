# Chantier — Accusés de lecture dans les messages privés

Demande (15/12/2026) : coche grise quand le message est distribué, bleue quand
il est lu. **Messages privés uniquement** (scope `DIRECT`, canal `dm-<joueur>`).

## Ce qui existe déjà
- Fils privés admin ↔ joueur : `chat_messages.scope_type = 'DIRECT'`, `peer_id`
  = le joueur ; tous les admins partagent le fil (migration 20261207090000).
- État « lu » en base : `chat_read_status(user_id, channel, last_read_at)`,
  RPC `mark_chat_channel_read`, déjà dans `supabase_realtime`.
  `ChatSubscriber.tsx:149` marque le fil lu à l'ouverture et à chaque message
  reçu pendant qu'il est à l'écran.
- Pas d'envoi optimiste (`ChatComposer` = server action) : un message affiché
  est déjà enregistré → « distribué » = présent à l'écran.
- Blocage : la RLS `chat_read_status_all` ne laisse lire **que ses propres**
  lignes → impossible de connaître la lecture de l'autre.

## Règles
- Coche affichée seulement sous **mes** messages d'un fil `DIRECT`.
- Grise (✓) : message enregistré. Bleue (✓ bleue) : lu par l'autre côté.
- « L'autre côté » :
  - message d'un admin → lu si `last_read_at` du joueur (`user_id = peer_id`)
    ≥ `created_at` du message ;
  - message du joueur → lu si **un** admin a `last_read_at` ≥ `created_at`
    (boîte équipe). Ne jamais révéler quel admin.
- Un admin voit les coches de tous les messages admin du fil (pas seulement
  les siens) : c'est une boîte partagée. À trancher si gênant.
- Une seule coche (pas de double coche façon WhatsApp), couleur = état.

## Étapes
1. **Migration** `supabase/migrations/<ts>_chat_dm_read_receipts.sql` :
   fonction `SECURITY DEFINER` `dm_peer_read_at(p_peer uuid) returns timestamptz`
   qui renvoie, si l'appelant participe au fil (`auth.uid() = p_peer` ou
   `is_admin()`), le `last_read_at` de l'autre côté (joueur → max des admins ;
   admin → celui du joueur), sinon null. Préférer la fonction à une policy
   SELECT élargie : n'expose pas les lignes des admins (autres canaux, ids).
2. **Temps réel** : la Realtime respecte la RLS, donc l'autre ne reçoit pas
   l'UPDATE de `chat_read_status`. Options : (a) diffuser via Realtime
   Broadcast sur le canal `dm-<peer>` après `markChatChannelSeen` (client) ;
   (b) re-poll de `dm_peer_read_at` à la réception d'un événement du fil et
   toutes les ~20 s tant que le fil est ouvert. Recommandé : (a) + appel
   initial à la fonction au chargement.
3. **Lecture serveur** : `lib/queries/chat.ts` — charger `peerReadAt` pour un
   scope `DIRECT` et le passer à `ChatSubscriber`.
4. **UI** : `components/chat/ChatMessageRow.tsx` — prop `receipt?: "sent" | "read"`
   calculée dans `ChatSubscriber` (mes messages, scope DIRECT). Icône ✓ à côté
   de l'heure, gris `--text-muted`, bleu (token existant si présent) ;
   `aria-label` « Distribué » / « Lu ».
5. **Tests** : unitaire du calcul de l'état (pur, dans `lib/chat/`), test RLS
   de la fonction dans `test/integration/rls.test.ts` (Docker → demander
   avant de lancer).

## Risques
- Fuite : la fonction ne doit rien renvoyer à un joueur tiers → test RLS.
- Migration : merger ≠ déployer, vérifier `supabase migration list` après merge.
- `last_read_at = now()` côté serveur : un message envoyé juste après une
  lecture reste gris, c'est correct.

## Critère de fin
Admin écrit à un joueur → ✓ grise ; le joueur ouvre le fil → ✓ bleue chez
l'admin sans recharger. Inverse vérifié. Aucune coche dans Général / ligues.
Lint, typecheck, tests unitaires verts ; PR ouverte (branche dédiée).
