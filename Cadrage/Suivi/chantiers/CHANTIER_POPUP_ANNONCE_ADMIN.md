# Chantier : popup d'annonce libre depuis l'admin (24/12/2026)

## Besoin (Mathieu)
Rédiger un message dans l'admin et l'afficher en popup dans l'appli. Version minimale : à tous les
joueurs connectés, avec une date de fin.

**Hors périmètre** : ciblage, invités, programmation du début, image, modèles, statistiques de vues,
lien avec l'envoi push/e-mail (on peut envoyer les deux séparément).

## Comportement
- Admin, `/admin/notifications` : nouvelle carte « Popup dans l'appli » : titre (60 car.), texte
  (500 car., retours à la ligne gardés), lien facultatif (page interne), date de fin (heure de Paris).
  Aperçu, puis « Publier » avec confirmation. Popup en cours affichée avec un bouton « Retirer ».
- Joueur : s'affiche une fois à l'ouverture de l'appli, jusqu'à la date de fin. Fermer (croix, fond,
  Échap, bouton) = vue. Bouton « Voir » si un lien est fourni, sinon « OK ».
- Une seule popup à la fois : seule la DERNIÈRE ligne créée compte. Publier remplace la précédente ;
  retirer la dernière n'en fait pas réapparaître une ancienne.
- « Vu » en `localStorage` (par appareil, règle habituelle) : un joueur la revoit s'il change d'appareil.
- Pas de modification après publication : retirer et republier (nouvel id, donc revue par tous).

## Étapes
1. **Migration** `supabase/migrations/<horodatage>_admin_popups.sql` (horodatage après 20261223120000) :
   table `admin_popups` : `id`, `created_by` (users, on delete set null), `created_at`, `title`, `body`,
   `url` null, `ends_at` not null, `retracted_at` null. RLS activée, aucune policy (service_role
   seulement), index sur `created_at desc`, retour arrière en commentaire.
2. **Logique pure** `lib/adminPopup/index.ts` + tests : schéma zod, `isPopupActive(row, now)`, clé
   `admin-popup:seen:<id>`, coupe-circuit `admin-popup:disabled`. Réutiliser `normalizeInternalUrl`
   (`lib/admin-notify`) et `parisLocalToUtcIso` (`lib/dates/paris`). Date de fin passée : refusée.
3. **Actions admin** `lib/actions/admin-popup.ts` : `publishAdminPopup`, `retractAdminPopup`
   (`requireAdmin`, écriture service_role, `logAdminAction` sans le texte), sur le modèle de
   `lib/actions/admin-notifications.ts`.
4. **Lecture joueur** `lib/actions/my-admin-popup.ts` : `getMyAdminPopup()` vérifie la session, lit la
   dernière ligne en service_role, renvoie seulement `id`, `title`, `body`, `url` si active. Erreur
   ou table absente : `null`.
5. **Affichage** `components/adminPopup/AdminPopupWatcher.tsx`, sur le modèle de `WeeklyPopupWatcher`
   (800 ms, relecture au retour au premier plan, `ModalDialog`). Texte en nœuds React, jamais de HTML.
6. **Ordre des popups** : Journal, NBA Cup / Christmas Cup, **annonce**, popup hebdo, récap, badges.
   Elle attend aussi « Pari validé », le guide d'arrivée et la visite guidée.
   - `WeeklyPopupProvider.tsx` : contexte `adminPopupOpen` (vrai au montage), ajouté au OU de
     `OpenContext` pour que récap et badges attendent.
   - `WeeklyPopupWatcher.tsx` : attend aussi `adminPopupOpen`.
   - `app/(app)/layout.tsx` : monter le watcher, branche connectée uniquement.
7. **Carte admin** `components/admin/notifications/AdminPopupCard.tsx`, montée dans la page
   Notifications. Sa lecture est séparée de `getAdminNotificationsData` : si la migration manque, seule
   la carte est indisponible.
8. **E2e** : ajouter `admin-popup:disabled` dans `e2e/fixtures.ts` (le fond avale les clics).
9. Vitest (logique, ordre d'affichage, vue une seule fois), tsc, lint. Pas de test Docker sans accord.

## Risques
- **File bloquée** : si le watcher ne repasse pas `adminPopupOpen` à faux (erreur, rien à montrer,
  coupe-circuit), hebdo, récap et badges ne s'affichent plus. À couvrir par un test.
- **Migration non poussée** : merger ne déploie pas. Vérifier `npx supabase migration list` après merge.
- **Publication réelle** : visible par tous dès l'ouverture. Ne rien publier en prod pour tester.

## Critère de fin
PR ouverte, tests verts : une annonce publiée s'affiche une fois au joueur connecté, à sa place dans
l'ordre ; elle disparaît après la date de fin ou le retrait ; sans annonce, les autres popups
se comportent comme avant.
