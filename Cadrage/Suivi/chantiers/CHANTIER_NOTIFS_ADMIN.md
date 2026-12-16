# Chantier — Notifications admin (push + e-mail de repli)

Cadré le 16/12/2026 (session Opus). Exécution prévue en session Sonnet, **une seule PR**
(branche `feat/admin-notifications`, depuis `main`), en 2 lots successifs dans la PR.

## But

Depuis l'admin, envoyer un message à des joueurs :
- **Usages** : annonces générales, relances, message à un joueur, incident / maintenance.
- **Ciblage** : tous, joueurs choisis (pseudo), segment « sans prono ce soir ».
- **Canal** : push si le joueur a au moins un appareil abonné (préférence « Push »), sinon e-mail (gabarit maison).
- **Garde-fous** : envoi test à soi, confirmation avec compteur, historique, envoi programmé (±15 min).

## Décisions prises

1. **Consentement push** : tout abonné push reçoit les messages admin (pas de case « Annonces » en plus).
2. **Abonnement « frais »** : `push_subscriptions.last_seen_at`, mis à jour quand l'app s'ouvre
   sur l'appareil et que `pushManager.getSubscription()` renvoie toujours le même endpoint.
   **Modifié le 16/12/2026** : plus de délai de 30 jours, tout appareil abonné reçoit le push (les abonnements morts sont purgés au premier envoi, 404/410). `last_seen_at` ne sert plus qu'à mesurer l'adoption du nouveau `sw.js`.
3. **Accusé de réception** : à la réception d'un push, `sw.js` appelle `POST /api/push/ack`
   (id de livraison signé, sans session). Un joueur ciblé en push **sans accusé après 15 min**
   reçoit l'e-mail (rattrapage par le cron des 15 min). Couvre le cas d'Apple qui garde un
   abonnement mort sans répondre 410.
   **Le rattrapage part désactivé** (constante `ADMIN_PUSH_EMAIL_FALLBACK = false`). On l'active quand au moins
   80 % des appareils actifs envoient des accusés avec la nouvelle `sw_version` (à afficher dans l'historique admin).
4. **E-mail et préférences** : la catégorie dépend du *type* de message choisi par l'admin :
   - `annonce` → `email_news_enabled` (opt-in, faux par défaut : peu de destinataires, c'est voulu) ;
   - `relance` → `email_reminders_enabled` ;
   - `important` (incident / compte) → **passe outre** les préférences (case explicite + avertissement).
   Lien de désinscription + `List-Unsubscribe` sur tout sauf `important`.
   Ajouter le scope `news` à `UnsubscribeScope` (absent aujourd'hui).
5. **Choix du canal** (sélecteur à 3 options) : « Automatique » (push si appareil abonné, sinon e-mail), « Push + e-mail » (les deux, par ex. pour un incident), « E-mail seulement » (par ex. inciter ceux sans push à l'activer). Dans tous les cas, les préférences e-mail sont respectées ; seul le type `important` passe outre les désinscriptions (RGPD + délivrabilité, décidé le 16/12/2026).
6. **E-mail** : gabarit maison (`lib/email/templates.ts::layout`) avec titre, texte, bouton vers le lien,
   et un **texte e-mail libre facultatif** plus long que le texte du push.
7. **Programmation** : cron **GitHub Actions** toutes les 15 min (comme les autres : `curl` + `SYNC_SECRET`).
   Pas de cron Vercel (le projet n'utilise que des crons quotidiens côté Vercel).

## Modèle de données (une migration)

`supabase/migrations/2026121909xxxx_admin_notifications.sql` (horodatage > 20261218090000) :

- `alter table push_subscriptions add column last_seen_at timestamptz not null default now()`.
  Pour les lignes existantes, initialiser à `created_at` (on ne présume pas qu'elles sont fraîches).
- `admin_broadcasts` : id, created_by, created_at, kind (`annonce|relance|important`), title, body,
  email_body (null), url, target (jsonb : `{type:'all'|'users'|'competition'|'segment', ids?, segment?}`),
  channels (`auto|both|email`), scheduled_at (null = immédiat), status
  (`draft|scheduled|sending|sent|cancelled|failed`), sent_at, counts (jsonb : push_sent, push_acked,
  email_sent, email_fallback, skipped_optout, unreachable, errors), is_test bool.
- `admin_broadcast_deliveries` : broadcast_id, user_id, channel (`push|email`), status
  (`sent|acked|failed|skipped`), sent_at, acked_at, fallback_done bool. Unique (broadcast_id, user_id, channel).
  Sert à l'idempotence (rejouer un envoi ne double rien), au rattrapage et à l'historique.
- `admin_broadcast_templates` (lot 2) : id, name, kind, title, body, email_body, url.
- RLS : aucune politique pour `authenticated` (tout passe par service_role derrière `requireAdmin`).
  Rollback commenté en bas de la migration, comme les autres.

## Fichiers

**Lot 1**
- `lib/push/send.ts` : réutiliser `sendPushToSubscriptions` ; ajouter `deliveryId` au payload.
- `public/sw.js` : dans `push`, `fetch('/api/push/ack', {method:'POST', body:{d: deliveryId}})` dans
  le `waitUntil` (sans faire échouer l'affichage si le fetch échoue).
- `app/api/push/ack/route.ts` : vérifie le jeton HMAC (même principe que `lib/email/unsubscribe.ts`),
  passe la livraison en `acked`. Pas de session requise.
- `lib/push/client.ts` + appel au démarrage de l'app (ex. `components/home/PushPrompt.tsx` ou le
  layout `(app)`) : server action `touchPushSubscription(endpoint)` qui met à jour `last_seen_at`
  (max une fois par jour par appareil, mémorisé en localStorage).
- `lib/admin-notify/` (module pur, testé) : `resolveRecipients(target)`, `pickChannel(user, subs, now, kind, channels)`,
  `emailCategory(kind)`, construction du payload et de l'e-mail.
- `lib/admin-notify/run.ts` (server-only) : exécute un envoi (idempotent sur deliveries), met à jour `counts`.
- `lib/actions/admin-notifications.ts` : `previewBroadcast` (compteurs push / e-mail / opt-out / injoignables),
  `sendTestBroadcast` (à l'admin connecté seulement, `is_test=true`), `sendBroadcast`, `cancelBroadcast`.
  Garde : réutiliser le `requireAdmin` de `lib/actions/admin-weekly-popup.ts` (l'extraire dans un module partagé si besoin).
- `app/(admin)/admin/notifications/page.tsx` (+ `.module.css`, composants dans `components/admin/notifications/`) :
  formulaire (type, cible, titre + compteur de caractères, texte, lien en liste déroulante : /play,
  classement, compétition, URL interne libre ; texte e-mail facultatif ; sélecteur de canal Automatique / Push + e-mail / E-mail seulement),
  bouton « M'envoyer un test », modale de confirmation avec le détail du compteur, historique en dessous.
- `lib/admin/navigation.ts` + page d'accueil admin : entrée « Notifications ».
- `lib/email/unsubscribe.ts` / `send.ts` / page de désinscription : scope `news`.
- `lib/email/templates.ts` : `adminBroadcastEmail(...)`.
- Ciblage par compétition : reporté (voir « État »).

**Lot 2**
- `app/api/cron/admin-broadcasts/route.ts` (Bearer `SYNC_SECRET`) : envoie les messages `scheduled` dus,
  puis fait le **rattrapage e-mail** des push non accusés depuis plus de 15 min (une seule fois, via `fallback_done`).
- `.github/workflows/admin-broadcasts.yml` : `*/15 * * * *` + alerte issue en cas d'échec (copier `reminder-matches.yml`).
- Segment « sans prono ce soir » : réutiliser la logique de `lib/reminders/matchesReminder.ts`.
- Programmation dans le formulaire (date/heure, fuseau Europe/Paris affiché) + annulation d'un envoi programmé.
- Modèles : CRUD simple + « Partir d'un modèle ».
- Aperçu visuel iPhone / Android (purement CSS, approximatif, avec la troncature indicative).

Note : le rattrapage e-mail dépend du cron du lot 2. Tant que le lot 2 n'est pas fait, il n'y a pas de rattrapage ;
c'est acceptable puisque les deux lots partent dans la même PR.

## Étapes

1. Migration + types ; `supabase migration list` après le merge (cf. mémoire « merger ≠ déployer »).
2. `last_seen_at` : touch côté client + action serveur.
3. Module pur `lib/admin-notify` + tests (choix du canal, opt-out par type, fraîcheur, dédoublonnage).
4. Accusé de réception : `sw.js` + `/api/push/ack` + tests du jeton.
5. Actions serveur + page admin (lot 1) + e-mail + scope `news`.
6. Lot 2 : cron, workflow, segment, programmation, modèles, aperçu.
7. `npm run lint`, typecheck, tests unitaires. **Pas** d'e2e / Docker sans accord.
8. Vérification réelle : *uniquement* l'« envoi test à moi » en prod après déploiement (push + e-mail),
   jamais un envoi réel à tous (cf. mémoire « pas de test irréversible en prod »).

## Risques

- **iOS / `sw.js` en cache** : l'accusé n'existera qu'une fois le nouveau SW actif sur chaque appareil.
  Les appareils restés sur l'ancien SW n'enverront jamais d'accusé et tomberont donc tous en rattrapage e-mail.
  Atténuation : rattrapage seulement si le joueur a un e-mail autorisé pour ce type, et noter `sw_version`
  dans l'accusé pour mesurer l'adoption. Option : désactiver le rattrapage par une constante tant que l'adoption est faible.
- **Quota / débit Resend** : un envoi à tous peut dépasser le débit (≈ 2 req/s) ou le quota mensuel.
  Utiliser l'API batch de Resend (100 par appel) ou une file avec pause ; afficher le volume e-mail dans la confirmation.
- **Durée d'exécution** : gros envoi > 60 s ? Envoyer par tranches ; le statut `sending` + l'idempotence
  des deliveries permettent au cron de reprendre.
- **Abus / erreur humaine** : double confirmation pour la cible « tous » et pour le type `important`.
  Rien n'est envoyé sans passer par la modale.
- **Lien de destination** : n'accepter que des chemins internes (commençant par `/`) ou le domaine du site (pas de redirection ouverte).
- **RGPD** : le type `important` ne sert pas à du promotionnel. Le rappeler dans l'UI.

## Critère de fin

- Un admin envoie un test à lui-même et le reçoit en push (appareil abonné), ou par e-mail sinon.
- Un envoi ciblé affiche avant validation le détail push / e-mail / opt-out / injoignables, puis apparaît dans l'historique avec ses compteurs.
- Un envoi programmé part dans les 15 min ; un push non accusé déclenche un e-mail unique.
- Tests unitaires verts, lint et typecheck propres, PR ouverte (non mergée).

## État (16/12/2026)

- Lots 1 et 2 mergés (PR #359, 16/12) ; migration `20261219090000` appliquée en prod et déploiement en ligne le 16/12.
- Reste : test « M'envoyer un test » en prod (push puis e-mail) ; activer `ADMIN_PUSH_EMAIL_FALLBACK` à 80 % d'appareils à jour.
- Cible « compétition » **retirée** (demande de l'utilisateur, 16/12) : pour l'instant « Tous » vise tous les inscrits.
  À réintroduire plus tard (pas de table d'inscrits : il faudra définir qui participe).
- Validés par l'utilisateur : segment « sans prono ce soir » sur 18 h, pas de nouvel essai après un échec,
  push réservé aux joueurs dont la préférence est « Push ».
