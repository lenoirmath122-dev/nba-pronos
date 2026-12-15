# Chantier — Mails d'activation des notifications

Décidé le 15/12/2026. Constat : 20 comptes actifs sur 37 ont le push ; en
décembre, 1 inscrit sur 6. La carte `PushPrompt` de l'Accueil ne suffit plus.

## Périmètre

1. **Mail « active tes notifs » le lendemain de l'inscription**
   - Tâche planifiée du matin (avec les envois de `/api/emails`, 10h Paris).
   - Cible : comptes ACTIVE inscrits la veille (Paris), sans aucune ligne
     `push_subscriptions`. Un seul envoi dans la vie du compte.
   - Contenu : iPhone → Partager, « Sur l'écran d'accueil », ouvrir l'app
     depuis l'icône, puis le bouton de l'Accueil ; Android / ordinateur →
     bouton « Activer les notifications » de l'Accueil. Lien vers l'app.
   - Exclure les comptes sans aucun mail activé (`email_results_enabled` et
     `email_reminders_enabled` à false).
2. **Mail « X t'a écrit dans le chat »**
   - Appelé depuis `notifyNewChatMessage` (lib/push/notifyChatMessage.ts),
     fils privés (DIRECT) uniquement, non bloquant comme le push.
   - Si le destinataire n'a aucun abonnement push : mail avec pseudo de
     l'auteur, aperçu du message (140 car.), lien vers le fil, rappel de la
     procédure d'activation.
   - Au plus un mail par 24 h par destinataire.

## Fichiers

- Migration : table `notif_help_email_log (user_id, kind 'WELCOME'|'CHAT',
  provider_id, sent_at)` ; index unique partiel sur `user_id` pour WELCOME ;
  RLS activée sans policy (comme `weekly_popup_email_log`). Journal à part :
  `email_log` impose un mail par jour et bloquerait ces envois.
- `lib/email/templates.ts` : `notifHelpEmail`, `chatMessageEmail` (réutiliser
  `layout`, échappement HTML).
- `lib/email/notifHelp.ts` : envoi WELCOME (réserver la ligne, envoyer,
  supprimer si échec — même schéma que `deliver` dans `lib/email/run.ts`).
- `lib/push/notifyChatMessage.ts` : branche mail dans `notifyDirect`.
- Route / cron : ajouter le kind à `/api/emails` ou un cron dédié (vercel.json).
- Tests unitaires des modèles et du filtrage (pas de test Docker sans accord).

## Risques

- Migration : merger ≠ déployer, vérifier `supabase migration list` après merge.
- Lien de désinscription : scope `results` ou nouveau scope à décider.
- Ne pas tester en envoyant à de vrais joueurs : `onlyUserId` / dry-run.

## Critère de fin

Dry-run en prod listant les bons destinataires, un envoi réel reçu sur le
compte admin pour chacun des deux mails, tests verts, PR ouverte.

## Hors chantier (fait à la main le 15/12/2026)

Relance ponctuelle par mail des joueurs actifs sans push (variante « message
dans le chat » pour Mael0312 et Yn510).
