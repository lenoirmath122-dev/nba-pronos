# Reprise — NBA Pronos (18/11/2026, passation 44)
- **Perf ressentie de la navigation (07/12)** : branche `perf/navigation-instantanee` (PR à recetter sur la preview mobile). loading.tsx ajoutés (racine, `/play/*`, `/profile/*`, `/players/*`), onglet surligné dès le clic, pseudo qui pulse sur les liens joueurs sans préchargement. Piste suivante : 3 `getUser()` réseau par navigation (proxy + layout + page).
- **Messages privés admin ↔ joueur + push admin à chaque inscription (06/12)** : branche `feat/messages-prives`. Migration `20261207090000_chat_direct_messages` poussée en prod le 06/12 (historique Supabase à jour). RLS vérifiée en base (transaction annulée) ; reste recette navigateur.
- **BUG signalé le 22/11** : le récap des points de la nuit du 21 au 22 additionne deux nuits (match tôt le matin
  du 21 + match avancé le soir du 21 ; coksino 22 pts au lieu de 12 ou 10). Détail et pistes : `GAPS_OUVERTS.md` › Bugs ouverts.
- **Invité dans la vraie appli : PR #309 mergée et recettée (18/11)**. SEO : `/play` ouvert aux robots (titre d'accueil, canonique,
  sitemap ; sous-pages `/play/` toujours exclues), PR `fix/seo-play` à merger. Reste : mesurer le quota CPU Vercel (rendu dynamique de
  `/play` par les invités) d'ici quelques jours ; décider de supprimer l'ancienne accueil jouable `app/(public)/page.tsx` + `lib/publicHome/*`.
- **Migrations en prod** : `20261118090000` (anon limité aux colonnes publiques de `users`, à GARDER) ; `20261118120000` (événements funnel
  invité, gardée). Renommer le compte à pseudo e-mail (id `5b39327a…`).
- **Build local** : échoue sur `Cadrage/docs/reel-v2-pack` (gitignoré, remotion absent) ; le déplacer le temps du build. tsc/lint remontent
  aussi des erreurs dans `Cadrage/docs/reel*` (préexistantes, hors périmètre).
- **Probas** : #295 déployé, à confirmer sur un vrai pari. **Fin novembre** : mesurer les paliers 66/53/35/20 % (paris après le 12/11).
- **Autres chantiers en attente** : avatars dans le Chat (`ChatRosterEntry.avatarUrl`) ; préparation bêta Cup (04/12).
- **À tester à la main** : upload avatar/logo, `/rejoindre` en visiteur. **Sécurité** : politique `tmp_upload_instagram_recaps` à vérifier/supprimer.
- **Bouton admin import box scores** (#284) : jeton `GITHUB_DISPATCH_TOKEN` à poser dans Vercel Prod. **Aide débutants** : #274 à merger.
- **VM nba-refresh** : noyau Debian `6.1.0-55` fautif, revenue au `6.1.0-54` (détail dans GAPS_OUVERTS).
- **Pièges** : fichiers en CRLF (script Python UTF-8) ; pas d'import pendant le timer VM 12h/16h Paris ; migrations via
  `supabase db push --remote --yes` (par l'utilisateur) ; le service stats ne se redéploie pas seul. **Échéances** : GCP Free Trial 20/11 ; bêta Cup 04/12.
