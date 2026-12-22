# Version de test (tests utilisateurs par IA)

Mise en place le 22/12/2026. Branche `test-utilisateurs` : **ne jamais fusionner dans main**.

- Adresse : `https://test.panierballon.fr` (lien d'accès complet dans `.env.test-comptes.local`, ignoré par Git).
- Base : projet Supabase `nba-pronos-test` (ref `oagqjpkcfzosinsslcga`), même schéma que la production.
- Remise à zéro : `npm run test:reset` depuis le dossier de cette branche (`C:\dev\nba-pronos-test`), environ 10 s.
- E-mails interceptés : page `/boite-test`.

## Accès
1. Protection Vercel des préversions, franchie par un lien partageable (`_vercel_share`), révocable dans Vercel.
2. Clé du site (`?cle=`), gardée 30 jours dans un cookie. Sans elle : page « Accès réservé » (401).
Aucun compte Vercel requis. `noindex` partout, `robots.txt` ferme tout.

## Différences avec la production
- Titre d'onglet `[TEST]`.
- E-mails écrits dans `/boite-test`, push jamais envoyés, tâches planifiées refusées (401 ; Vercel ne les lance qu'en production).
- Sentry, pixel Facebook, synchronisation des matchs et services externes coupés ; `lib/testEnv/outbound.ts` n'autorise que la base de test et le site lui-même.
- Évaluation des bonus simulée (statistiques figées, coût nul) : `lib/testEnv/simulateBet*.ts`.
- Turnstile : clés de test Cloudflare. Bouton Google visible, connexion non fonctionnelle.
- Aucun cache serveur (celui de Vercel est commun aux préversions, dont certaines lisent la production) : pages et validations plus lentes, environ 4 s pour valider un prono.
- Matchs figés entre deux remises à zéro : le match en cours n'avance pas, les bonus en attente ne se résolvent pas.
- Compétition de type playoffs : bracket verrouillé pour les nouveaux inscrits, popup NBA Cup non testée.

## Mettre à jour depuis main
Fusionner main dans `test-utilisateurs`, appliquer les nouvelles migrations à la base de test uniquement
(option `--remote=oagqjpkcfzosinsslcga` de la CLI Supabase), pousser, puis `npm run test:reset`.
Attention : dans `C:\dev\nba-pronos`, la CLI Supabase est liée à la PRODUCTION.

## Tout supprimer
1. Supabase : supprimer le projet `nba-pronos-test`.
2. Vercel : retirer le domaine `test.panierballon.fr` et les 16 variables « Preview » limitées à `test-utilisateurs`.
3. Gandi : supprimer l'enregistrement `test`.
4. Git : `git worktree remove C:\dev\nba-pronos-test`, puis supprimer la branche locale et distante.
