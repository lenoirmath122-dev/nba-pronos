# Chantier — Notifications par e-mail activées d'office (15/12/2026)

Conçu sur Opus le 15/12/2026, à exécuter sur Sonnet. Ne rien commiter ni
déployer sans accord de l'utilisateur. Branche dédiée depuis `main`, deux PR.

## Pourquoi
Le push n'arrive qu'aux joueurs qui ont installé la PWA et activé les
notifications : la plupart n'en reçoivent aucune. Les notifications partent
donc **par e-mail par défaut**, et chaque e-mail explique comment passer au
push. Un joueur dont le push est actif ne reçoit plus l'e-mail pour les
événements que le push couvre (pas de doublon).

## Décisions de l'utilisateur (15/12/2026)
- E-mails activés par défaut ; le push les remplace une fois activé.
- Événements doublés par e-mail : chat Général + ligues (récap horaire),
  messages privés (dans le récap horaire, section en tête), nouveaux matchs
  disponibles, rappels du bracket ; en plus des résultats et du rappel du
  soir qui existent déjà en e-mail.
- Spec détaillée collée par l'utilisateur : à suivre (inscription, préférences,
  désinscription, horaires, idempotence, tests). Son « hors périmètre : push »
  veut dire : ne pas toucher à l'envoi push lui-même.

## Existant à réutiliser (ne pas refaire)
- Resend via HTTP : `lib/email/send.ts` (List-Unsubscribe + Post déjà posés).
  Env : `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_UNSUBSCRIBE_SECRET`,
  `NEXT_PUBLIC_SITE_URL`, `OWNER_USER_ID`.
- Jetons HMAC + `timingSafeEqual` : `lib/email/unsubscribe.ts` ; route
  `app/api/email/unsubscribe/route.ts` (vérifier qu'elle fait GET = page de
  confirmation, POST = coupure ; sinon corriger).
- Moteur : `lib/email/run.ts` (RESULT, RELANCE, REMINDER ; dry-run,
  `only_owner`, `force`), templates `lib/email/templates.ts`, route
  `app/api/emails/route.ts` (auth `isAuthorizedCronRequest`).
- Journal `email_log` (unique `(user_id, send_date)` = 1 mail/jour : à changer).
- Préférences : `users.email_results_enabled` (déf. true),
  `users.email_reminders_enabled` (déf. false), `users.notification_preference`
  (`NONE|PUSH|EMAIL`, EMAIL jamais utilisé), `recap_enabled` (push).
- Actions : `lib/actions/notifications.ts` (`updateEmailPreference`, RLS =
  l'utilisateur ne modifie que sa ligne), `lib/auth/guest.ts`
  (`updateEmailPreferences`).
- UI : `components/profile/NotificationSettings.tsx` (radio Email désactivé),
  `app/(app)/profile/notifications/page.tsx`, `components/publicHome/WelcomePanel.tsx`
  (cases résultats/rappels de `/bienvenue` : c'est « l'ancienne case pré-cochée »).
- Push existants à doubler : `lib/push/notifyChatMessage.ts` (synchrone),
  `lib/push/notifyNewMatches.ts` (+ `reminder_log` MATCH_AVAILABLE),
  `lib/reminders/bracketReminder.ts`, `lib/reminders/matchesReminder.ts`.
- Planification : Vercel Cron = 1 passage/jour par entrée (d'où les listes dans
  `vercel.json`) ; le sous-journalier passe par GitHub Actions
  (`.github/workflows/reminder-matches.yml` = modèle : curl Bearer
  `SYNC_SECRET` + issue `cron-failure` en cas d'échec).
- Guide PWA existant : `components/home/PushPrompt.tsx`,
  `components/onboarding/OnboardingGuide.tsx` (reprendre leurs textes).

## Règle « push actif »
Un joueur a le push actif si `notification_preference = 'PUSH'` ET au moins
une ligne `push_subscriptions`. Pour un événement couvert par le push : push
actif → pas d'e-mail ; sinon e-mail si la préférence e-mail de la catégorie est
activée. Une fonction unique `lib/email/channel.ts` (`hasActivePush(userIds)`).
Résultats : couverts par le push seulement si `recap_enabled` ; rappel du soir :
couvert par `matchesReminder`. `notification_preference = 'EMAIL'` : migrer en
`NONE` (valeur morte ; ne pas supprimer la valeur de l'enum).

## Catégories et préférences (migration `2026121x_email_notifications.sql`)
| Colonne | Défaut | Couvre |
|---|---|---|
| `email_reminders_enabled` | **true** (était false) | rappel du soir, nouveaux matchs, bracket |
| `email_results_enabled` | true | résultat du matin |
| `email_chat_enabled` (nouveau) | true | récap horaire Général + ligues + privés |
| `email_news_enabled` (nouveau) | **false** | stocké seulement |
| `email_news_opt_in_at`, `email_news_opt_in_source` | null | preuve d'opt-in volontaire |

Migration des existants :
- `email_results_enabled = false` aujourd'hui = refus explicite (case décochée
  dans `/bienvenue` ou le profil, ou `recap_enabled=false` hérité) → rappels,
  résultats et chat à false.
- Sinon rappels, résultats, chat à true. `email_news_enabled` false pour tous.
- Retour arrière : bloc SQL commenté en fin de migration (drop des colonnes
  ajoutées, défaut rappels remis à false, `email_log` restauré si vide de
  nouvelles clés). Avant `db push`, sauvegarder `select id, email_results_enabled,
  email_reminders_enabled from users` dans un fichier hors dépôt.

## Journal et idempotence
- `email_log` : ajouter `ref_key text not null default ''`, élargir le check
  `kind` (`CHAT_DIGEST`, `MATCH_AVAILABLE`, `BRACKET`), remplacer
  `unique(user_id, send_date)` par `unique(user_id, kind, ref_key)`, ajouter
  `status` (`RESERVED|SENT|DRY_RUN|FAILED`). Garder l'index relance unique.
- Clés : RESULT = date de la nuit ; REMINDER = date Paris du soir (un seul
  rappel par soir, qui liste aussi nouveaux matchs et bracket si dus) ;
  CHAT_DIGEST = heure Paris `YYYY-MM-DDTHH`.
- Réservation par INSERT avant envoi (déjà le schéma de `deliver`), ligne
  supprimée si l'envoi échoue. Pas d'adresse dans les logs (user_id seulement).
- Plafond jeu : ≤ 2 e-mails de jeu / jour (1 RESULT + 1 REMINDER). Nouveaux
  matchs et bracket ne créent pas d'e-mail à part : ils sont fusionnés dans le
  REMINDER du soir (ou dans un e-mail MATCH_AVAILABLE seulement s'il n'y a pas
  de rappel ce jour-là, max 1/jour, dans la même plage horaire).
- Chat : ≤ 1 récap / heure ; aucun entre 23h et 8h Paris (les messages de la
  nuit partent à 8h) ; plafond `CHAT_DIGEST_MAX_PER_DAY` (défaut 6).
- Budget global : Resend gratuit = 100 e-mails/jour, 3 000/mois.
  `EMAIL_DAILY_BUDGET` (défaut 90) : au-delà, priorité REMINDER > RESULT >
  privés > chat ; le reste est sauté et journalisé.

## Horaires (Europe/Paris, décidés dans le code, tick toutes les 15 min)
- Deadline d'un prono = coup d'envoi (`scheduled_at`) — **vérifier** la règle
  de verrouillage réelle dans le code des pronos avant de coder.
- Rappel : cible 20h00 si la deadline est après 21h00, sinon deadline − 3h.
  Envoi si `cible ≤ now < min(cible + 45 min, deadline)` ; sinon rien (pas de
  retard). Deadline après minuit → cible 20h la veille.
- Résultat : à partir de 9h00 quand le calcul est terminé (tous les matchs de
  la nuit finis ET toutes les prédictions non DRAFT ont `scored_at`) ; si le
  calcul finit après 9h, tick suivant ; jamais après 12h00.
- Chat : tick de minute 0 ; messages créés dans l'heure écoulée, hors auteur,
  hors fils en sourdine (`chat_muted_channels`), hors messages supprimés et
  déjà lus (`chat_read_status`). Rien de neuf → pas d'e-mail. Le push
  synchrone de `notifyChatMessage` ne change pas.
- Planif : workflow GitHub `.github/workflows/emails.yml` toutes les 15 min
  (`*/15 * * * *`) → `POST /api/emails?kind=tick`. Retirer les crons
  `/api/emails` de `vercel.json` (garder `kind=popup` dans le tick).

## Contenu
- Français, ton direct, « prono » jamais « pari ». Objets : rappel « Ton prono
  du soir t'attend 🏀 » ou l'affiche ; résultat « Tu as marqué X pts cette
  nuit » ; chat « 5 nouveaux messages dans le chat » (+ « dont 1 message
  privé »).
- Liens profonds avec `utm_source=email&utm_medium=transactional&utm_campaign=
  prono_reminder|results|chat_digest`, aucune donnée perso dans l'URL.
- Pied commun : « Tu reçois cet email parce que tu participes à Panier
  Ballon », « Gérer mes notifications » (`/profile/notifications`), lien de
  désactivation un clic de la catégorie, **bloc « Recevoir des notifications
  push à la place »** : installer l'app (iPhone : Partager → Sur l'écran
  d'accueil ; Android : menu ⋮ → Installer l'application), l'ouvrir, puis
  Profil → Notifications → Notifications push ; « les e-mails de ce type
  s'arrêtent alors d'eux-mêmes ». HTML responsive + texte brut, échappement.
- Jeton de désinscription : ajouter le scope `chat` ; vérifier que l'URL ne
  contient pas l'id seul exploitable (aujourd'hui `userId.scope.sig` : l'id
  est en clair mais inutilisable sans signature ; acceptable, à confirmer).

## UI
- Inscription (`AuthGateModal`, `RegisterForm`, `SignupForm`) : micro-texte
  exact sous le bouton « Tu recevras tes rappels de pronos et tes résultats
  par email. Désactivable à tout moment. » Aucun autre changement de flux ;
  ne pas toucher aux événements CompleteRegistration / FirstProno.
- `/bienvenue` (`WelcomePanel`) : retirer les deux cases ; garder le bouton
  « Je préfère en push ».
- Profil › Notifications : section « Notifications par email » avec 4
  interrupteurs (`role="switch"`, labels, clavier, `role="status"` « Enregistré »)
  — Rappels de pronos / Résultats et classement / Messages du chat (« Un
  récap par heure au plus, jamais la nuit ») / Nouvelles compétitions (off ;
  son activation remplit opt_in_at + source `profile`). Indiquer « Push
  actif : ces emails sont remplacés par le push » quand c'est le cas.
  Retirer le radio Email mort. Validation zod côté serveur.
- `/confidentialite` : paragraphe e-mails de jeu + désactivation, sans
  inventer d'information légale (texte à faire valider).

## Lots / PR
1. **Lot 1** — migration, préférences, UI profil, inscription, `/bienvenue`,
   journal + idempotence, nouveaux horaires RESULT/REMINDER, tick 15 min,
   règle push actif, pied de page avec procédure push.
2. **Lot 2** — récap chat horaire (Général, ligues, privés), fusion nouveaux
   matchs + bracket dans le rappel, budget global.

## Tests (vitest, `--exclude ".claude/**"`)
Défauts et migration (refus respecté, aucun opt-in news créé) ; autorisation
(préférences d'un autre refusées) ; jeton valide / falsifié / bonne catégorie ;
rappel : déjà pronostiqué, préférence coupée, push actif, inactif ; résultat :
pas joué, calcul non fini, après 12h ; relance du tick = 0 envoi ; horaires :
deadline après minuit, à 19h, passage heure d'hiver/été ; chat : rien de neuf,
sourdine, déjà lu, nuit, plafond. Puis `npm run lint`, `npx tsc --noEmit`,
`npm test -- --exclude ".claude/**"`, `npm run build` (échec connu sur
`Cadrage/docs/reel-v2-pack` : le signaler, pas le corriger). Pas de Docker ni
e2e sans accord. Aucun e-mail réel : dry-run uniquement.

## Risques
- **Resend bloqué en prod depuis le 26/10** (clé refusée, `email_log` vide,
  GAPS_OUVERTS) : rien ne partira tant que la clé et `EMAIL_FROM` sur domaine
  vérifié (SPF/DKIM/DMARC de panierballon.fr) ne sont pas corrigés par
  l'utilisateur.
- Quota gratuit Resend (100/jour) vite atteint avec le chat : budget global.
- Mail de la popup hebdo envoyé à tous en ignorant les cases (PR #252) : le
  rattacher à `email_results_enabled` ou le laisser, à signaler.
- `.env.local` pointe sur la base de PROD : aucun script d'essai en écriture.
- Migrations : merger ≠ déployer (`npx supabase db push`, puis `migration list`).

## Critère de fin
Tests/lint/typecheck verts, dry-run `only_owner=1` montrant les e-mails dus,
résumé final au format demandé par la spec (fichiers, règles, env, planif,
procédure de test, manuel restant, retour arrière). Puis passation.

## Avancement
- **Lot 1 codé le 15/12/2026** sur la branche `claude/serene-stonebraker-1b9191` (non poussé, non déployé).
  Migration `20261218090000_email_notifications.sql` à déployer par l'utilisateur
  (`npx supabase db push`, puis `migration list`), après sauvegarde des préférences.
  Reste manuel : clé Resend + `EMAIL_FROM`, secret GitHub `SYNC_SECRET` (déjà utilisé
  par `reminder-matches.yml`), validation du texte `/confidentialite`.
