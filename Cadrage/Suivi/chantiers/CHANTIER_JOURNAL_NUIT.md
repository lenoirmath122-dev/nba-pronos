# Chantier — Le Journal de la nuit (Lot 0 : audit et plan, 18/12/2026)

Spec source : Google Drive `spec-journal-nuit-claude-code.md` + `exemple-journal-nuit-2026-12-18.md` (18/12/2026).
Statut : **Lot 0 validé (18/12/2026). Lot 1a fait (PR 370), contrat partagé (PR 371), Lot 1b fait (PR 372), Lot 2 fait (PR 373), Lot 3 fait (PR à merger). Lot 1c fait (PR à merger, migration NON appliquée)** : rien migré, rien déployé.

## 1. Existant réutilisable

| Besoin spec | Existant | Verdict |
|---|---|---|
| Fenêtre « nuit » | `lib/recaps/period.ts` : veille 10h → jour 10h Paris (`dailyPeriod`, `pastDailyPeriod`) | Réutiliser (pas midi-midi). Le 25/12 tient dans une seule fenêtre (25 10h → 26 10h). |
| Faits communs du récap | `lib/recaps/load.ts` + `build.ts` (`loadCompetitionRecap`, `personalRecap`, `topScorers`, `bestBet`, `craziestLostBet`) | Réutiliser la lecture, **pas** le calcul des points (voir §3). |
| Prochain match | `loadUpcomingMatches` (filtre déjà les matchs du jour non publiés) | Réutiliser tel quel. |
| Push de récap | `lib/recaps/sendRecaps.ts` via `/api/recaps` (crons Vercel 8/9/10/11h UTC + GitHub Actions) ; dédup `recap_log (user, kind, recap_date)` ; texte `lib/recaps/text.ts` | Enrichir : texte + URL profonde. Pas de second envoi. |
| E-mail de résultats | `lib/email/run.ts` (kind `RESULT`), dédup `email_log.ref_key`, remplacé par le push si push actif et `recap_enabled` (`lib/email/channel.ts`) | Enrichir (titre + lien), pas de second e-mail. |
| Génération IA + journal | Popup hebdo : `lib/weeklyPopup/*` (preselect, prompts, schemas Zod, validate, verdicts, fallback, tokens `{{u:uuid}}`, edit, ensure dans `after()`), `lib/ai/claudeJson.ts` (statut explicite, jamais de throw), `lib/ai/retry.ts`, `lib/ai/usageTracking.ts` (`ai_usage_logs`, plafond `POPUP_DAILY_COST_CAP_USD = 1`) | Réutiliser le patron entier ; ajouter une abstraction fournisseur (Claude / Gemini). |
| Mentions refusées, comptes supprimés | `users.popup_mentions_opt_out` + jetons `{{u:uuid}}` résolus à l'affichage (`lib/weeklyPopup/tokens.ts`, `mentions.ts`) | Réutiliser tel quel. |
| Comptes test | `users.is_test` (en prod depuis 20261221/20261223) | Exclure des mises en avant et des dénominateurs. |
| Vue par joueur en base | `weekly_popup_views` (PK popup+user, insert own), RPC `current_weekly_popup()` security definer | Même patron pour le Journal. |
| Orchestration des popups | `WeeklyPopupProvider` (contextes ouvert/fermé : Pari validé → NBA/Xmas Cup → hebdo → récap « depuis ta dernière visite » → badges), `ModalDialog` | Ajouter le Journal dans cette file. |
| Habillage Christmas | `components/xmasCupPopup/*` (styles, `LottieLayer`) | Source pour le thème `christmas`. |
| Admin | `/admin/popup` (popup hebdo : statuts, éditeur, essai, régénérer, publier, retirer), `/admin/notifications` (broadcasts) | Nouvelle page sœur `/admin/journal` sur le même modèle. |
| Annonce libre | `admin_broadcasts` (+ deliveries, templates) = push/e-mail, pas popup | Lot 5 : réutiliser ciblage + programmation ; l'affichage popup reste à créer. |

**Pas trouvé** : aucun `theme_key` de compétition, aucun réglage global (pas de table `app_settings`), aucun client Gemini.

## 2. Sémantique des points (vérifiée)

- `match_predictions.points_awarded` = colonne générée `winner_points + margin_bonus_points`.
- `user_scores` (vue, dernière version `20261215100000`) :
  - `matches_points = sum(points_awarded)` → **inclut déjà l'écart** ;
  - `margin_bonus_points` = sous-total d'information, **déjà compris** dans `matches_points` ;
  - `total_points = matches_points + bracket_points + bets_points + bonus_points` (combo de Noël).
- Laurie la win : 13 (dont 3 d'écart) + 9 = 22. ✔ Ne jamais additionner `margin_bonus_points`.
- Brouillons : `match_predictions.status = 'DRAFT'` jamais scorés ; `bets.status` utile = `WON/LOST` (+ `VALIDATED` = en attente, `REJECTED` public ?).
- **Points de la nuit** : le récap actuel fait « total actuel − dernier snapshot » → bug ouvert (deux nuits additionnées, GAPS 22/11). Le Journal calculera **par élément** : `points_awarded` des pronos des matchs de la nuit + `points_awarded` des bonus rattachés (`bets.match_id`) à ces matchs + `competition_bonuses` si calculé. Rang après = `assignRanks` sur `user_scores` ; rang avant = `assignRanks` sur `total − points de la nuit`. Contrôle croisé avec le snapshot → avertissement si écart.

## 3. Modèle de données proposé (une migration, timestamp > 20261223090000)

1. `competitions.theme_key text not null default 'default'` check in (`default`,`christmas`,`nba_cup`,`playoffs`) — Christmas Cup mise à `christmas` dans la migration.
2. `competitions.night_journal boolean default false` (interrupteur, comme `weekly_popup`) + `competitions.night_journal_settings jsonb` (auto-publication, validation obligatoire, ton, catégories, durée, texte de notif, plafond mensuel).
3. `night_journal_editions` : `id, competition_id, recap_date, version, status (GENERATING|DRAFT|BLOCKED|SCHEDULED|PUBLISHED|EXPIRED|ARCHIVED|SUPERSEDED), theme_key, publish_at, auto_until, expires_at, published_at, published_by, facts_snapshot jsonb, generated_content jsonb, content jsonb (titre, chapeau, intro, mot de Mathieu, rubriques[] avec position/hidden/locked), warnings jsonb, attempts jsonb, featured_user_ids uuid[], provider, model, prompt_version, generation_id, created_at, updated_at`. Index unique partiel `(competition_id, recap_date) where status not in ('SUPERSEDED','ARCHIVED')`. **Rubriques en JSONB** (comme la popup hebdo et son éditeur) plutôt qu'une table `sections` : moins de jointures, verrouillage par rubrique dans le JSON.
4. `night_journal_user_editions` : `(edition_id, user_id)` PK, `scenario_key, headline, deck, intro, verdict, facts jsonb, generation_status (AI|TEMPLATE|FAILED|PENDING), model, prompt_version`.
5. `night_journal_views` : `(edition_id, user_id)` PK, `first_seen_at, last_seen_at, closed_at, league_tab_seen_at, all_pronos_opened_at, cta_clicked_at, seen_count, source ('auto'|'push'|'email'|'history')`.
6. RLS : éditions et éditions perso **lecture admin seule** ; lecture joueur uniquement par RPC security definer `current_night_journal(p_edition uuid default null)` qui renvoie le contenu publié + SA ligne perso (jamais snapshot ni avertissements) ; vues : select/insert/update own. Écritures = service_role.
7. `ai_usage_logs` : `+ provider text, + billing_tier text ('free'|'paid')` nullables.
8. `delete_account_data` : purge vues + éditions perso (featured résolu par jeton).
9. Pas de nouvelle table de notif : `recap_log` et `email_log` suffisent (la dédup existe déjà par joueur+jour).

## 4. Gemini gratuit — faisabilité (doc lue le 18/12/2026, aistudio.google.com/docs)

- Niveau gratuit : modèles Flash / Flash-Lite éligibles (liste à relire dans AI Studio le jour du test). Quotas **par projet** (pas par clé), RPD remis à zéro à minuit heure du Pacifique ; tableau par modèle visible seulement dans le tableau de bord AI Studio.
- Sortie structurée : JSON contraint par schéma (sous-ensemble JSON Schema ; SDK `@google/genai` accepte Zod). Intégration serveur simple, clé `GEMINI_API_KEY` côté serveur.
- **Bloquant 1 — conditions (effectives au 23/03/2026)** : les services gratuits ne doivent **pas** recevoir de données personnelles ; contenus utilisés pour améliorer les produits Google et lisibles par des relecteurs humains.
- **Bloquant 2** : une application mise à disposition d'utilisateurs de l'EEE, du Royaume-Uni ou de Suisse doit utiliser les **services payants**. Panier Ballon cible des joueurs français → **le gratuit ne peut pas servir en production**, seulement en banc d'essai hors application.
- Conséquence : test gratuit = script local `run_essai` (comme `Cadrage/Fonctionnel/popup_hebdo/essai_v2/`), **pseudos anonymisés** (« Joueur A »…), aucun appel depuis l'app déployée. Choix de prod ensuite : Gemini payant (ordre de grandeur Flash 0,75 $/3,75 $ par M tokens jusqu'au 31/12/2026, doublé ensuite), Claude actuel, ou gabarits.

## 5. Lots

- **Lot 1a — Faits (sans IA)** : porter en TypeScript testé le prototype `Cadrage/Fonctionnel/journal_nuit/essai_v1/facts.mjs` (vérifié sur les 3 nuits : 22/21/20 le 18/12, contrôle snapshot vs éléments qui révèle le bug des deux nuits sur le 09/12). `lib/nightJournal/facts.ts` (nuit, points par élément, rangs avant/après avec ex aequo, dénominateurs, prochain match), `select.ts` (catégories déterministes + pénalité mémoire 7 éditions), `warnings.ts`, gabarits de repli, fixture 18/12 et tests. Pur, testable sans base.
- **Lot 1b — Banc d'essai IA** : abstraction `lib/ai/provider.ts` (Claude / Gemini), prompts + schémas Zod (ligue + lot de 5–10 joueurs), validateur de chiffres et pseudos, script d'essai anonymisé, rapport comparatif Gemini gratuit vs Claude actuel.
- **Lot 1c — Migration + génération en base** : migration §3 (revue `reviewer` opus), `ensureNightJournalDraft` appelé par `/api/recaps` dans `after()`, idempotence, versions.
- **Lot 2 — Popup joueur** : composant article, onglets, thèmes, file d'attente du Provider, affichage unique, lien profond `/journal/[date]`, liste « tous les pronos », accessibilité.
- **Lot 3 — Admin** `/admin/journal` : liste, éditeur + verrous, aperçus par profil (mêmes composants), publier/programmer/dépublier/archiver, réglages, stats.
- **Lot 4 — Notification** : texte + URL dans `sendRecaps` et e-mail `RESULT`, publication auto conditionnelle, alerte admin.
- **Lot 5 — Annonce libre** et finitions.

## 6bis. Décisions de Mathieu (18/12/2026)

- Heure : 11h provisoire, Mathieu la redécalera ; le Journal suit `RECAP_SEND_HOUR`, sans heure en dur.
- Popup « depuis ta dernière visite » masquée quand un Journal est en attente.
- Bonus hors match : avertissement non bloquant, jamais mis en avant automatiquement.
- `recap_enabled` ne pilote que la notification ; la popup du Journal reste visible pour tous.
- Gemini : Mathieu veut essayer l'API Google payante. Les crédits Google Cloud existants ne couvrent pas l'API Gemini (doc Billing). Passage payant = prépaiement de 10 $ minimum, réservé à Gemini, valable 12 mois ; solde à 0 → clés coupées. Banc d'essai gratuit anonymisé d'abord, puis payant pour la prod.
- Comparatif de coût (18/12, tarifs publics, ≈ 4 appels/nuit, 20k tokens en entrée, 5k en sortie) : Claude Haiku 5.5 ≈ 0,005 $/nuit (déjà branché), Mistral Small 4 ≈ 0,006 $ (UE), DeepSeek V4 Flash ≈ 0,01 $ (données en Chine, tarifs instables : écarté), Gemini Flash ≈ 0,03 $ (doublé au 01/01/2027), Claude Sonnet 5.5 ≈ 0,09 $. Proposition : banc d'essai Haiku 5.5 / Sonnet 5.5 / Mistral Small / Gemini gratuit anonymisé.
- 18/12 : Mistral abandonné (offre gratuite non activable). Banc d'essai lancé (`Cadrage/Fonctionnel/journal_nuit/essai_v1/`) sur Sonnet 5.5, Haiku 5.5, Gemini 3.5 Flash et Gemini 3.1 Flash-Lite (gratuits). Gemini 3.8 Flash ne répondait pas en 40 s sur le gratuit.
- Résultat de l'essai v1 (24/24 appels réussis, 2 relances, 0,32 $ Claude) : Gemini Flash perd les accents (nuit du 18/12 quasi sans accents), Flash-Lite perd les apostrophes et parle de « Christmas Day » le 18/12 (faux) ; les deux emploient pari/miser/mise. Sonnet : meilleurs titres, un « misé ». Haiku : propre et exact, plus plat. Notation à l'aveugle par Mathieu en attente (`results/rapport_aveugle.md`).
- **Choix de Mathieu (18/12) : version D = Claude Haiku 5.5** (« plat mais factuel, on ajustera plus tard »). Fournisseur déjà branché : pas de Gemini, pas de prépaiement Google. Coût visé ≈ 0,02 $/nuit. L'abstraction fournisseur reste, sans client Gemini à livrer.
- **Vocabulaire : « pari », « parier », « miser » sont autorisés** dans l'appli (contredit la spec §8.1, décision de Mathieu). Retirer la règle des consignes ; garder l'interdit sur l'argent réel (euros, cagnotte).
- Point à reprendre au Lot 1b : le modèle a calculé « quatre places gagnées » lui-même → fournir l'évolution de rang toute calculée dans le paquet.

## 6ter. Lot 1a — réalisé (18/12/2026)

`lib/nightJournal/` : `types.ts`, `facts.ts` (points par élément, rangs avant/après via `assignRanks`, évolution de rang, scénarios, collectif), `select.ts` (7 catégories, 5 max, 2 citations/joueur, pénalité mémoire 7 éditions pondérée par la fraîcheur), `warnings.ts` (8 codes, `bloquant`), `templates.ts` (repli titre/chapeau/intro/chute), `index.ts` (`buildNightJournalFacts(input, memory)`). Tests sur les 3 nuits réelles anonymisées + cas synthétiques (46 tests).

Écarts et points à reprendre :
- Rangs sur les **seuls totaux** (assignRanks avec départages à 0) : le départage officiel (bons vainqueurs, écarts exacts, bracket) n'est pas dans les entrées du Lot 1a. Au Lot 1c, soit fournir ces champs, soit lire le rang officiel. Un ex aequo de total peut donc différer du classement de l'appli.
- Entrées : `standingsBefore` = snapshot (ou total − points de la nuit) et `standingsAfter` = `user_scores`, fournis par l'appelant ; `subjectInMatch` (bonus sur joueur absent) à calculer en amont (Lot 1c), sinon pas d'avertissement.
- Sont ignorés pour les points : bonus sans `match_id` ou hors matchs de la nuit, statuts DRAFT/CANCELLED/REJECTED.
- Le 09/12 (deux nuits additionnées) sort bien en avertissement bloquant `ecart_total`.
- Fixtures de test copiées dans `lib/nightJournal/fixtures/nights.json`.


## 6quater. Lot 1b — rédacteur IA réalisé (18/12/2026)

`lib/nightJournal/writer/` : `createNightJournalWriter(options)` implémente `NightJournalWriter` (contrat `content.ts` inchangé). `provider.ts` (abstraction + fournisseur Anthropic, sortie structurée `output_config.format`, Haiku 5.5 par défaut, `JOURNAL_LLM_MODEL` pour changer), `prompts.ts` (consignes du banc d'essai, `PROMPT_VERSION = journal-v2`, schémas Zod + JSON Schema), `anonymize.ts` (codes « Joueur NN », uuid et pseudos retirés du paquet, jetons `{{u:uuid}}` remis en sortie), `checks.ts` (chiffres du paquet, nombres en lettres, codes autorisés, pseudos, argent réel, « Christmas Day » hors 25/26/12, longueurs), `index.ts` (appels, relances, plafond, repli). Changements de consignes : pari/parier/miser permis, argent réel interdit, évolution de rang fournie (`evolution`) et recopiée.

Comportement : une relance sur JSON/schéma invalide ou erreur réseau ; texte refusé = gabarit pour ce texte seulement (rubrique, titre, chapeau, intro, bilan ou édition d'un joueur), compté dans `log.fallbacks` + avertissement non bloquant (`journal_texte_refuse`, `journal_ia_erreur`, `journal_plafond`). Lots « Ma nuit » équilibrés de 5 à 10 joueurs (défaut 8). Plafond `JOURNAL_DAILY_COST_CAP_USD = 0,50 $` (`lib/ai/usageTracking.ts`, nouveau scope `journal`, échoue fermé, lu AVANT chaque appel ; `structuration` exclut désormais aussi `journal%`). `ai_usage_logs` : call sites `journalLigue` et `journalPerso`.

Écarts et points pour le Lot 1c :
- **Verrous** : le contrat de `writeLeague` ne reçoit pas l'article existant ; il passe par l'option `existingLeague` de `createNightJournalWriter` (à fournir à la régénération). Sections `locked`, `lockedFields` et `motDeMathieu` conservés tels quels ; les catégories verrouillées ne sont pas demandées au modèle. Le drapeau `hidden` des sections non verrouillées n'est PAS repris (à gérer par 1c).
- Mémoire : `deja_publie` reprend titres, chutes, catégories et titres perso (jetons → codes) ; les nombres de la mémoire ne comptent pas parmi les chiffres autorisés.
- Un chiffre refusé fait retomber le texte entier sur le gabarit (pas de relance ciblée) ; le contrôle des nombres en lettres (« deux »… « cent ») peut refuser une tournure idiomatique, à surveiller sur les premières nuits réelles.
- Joueur opt-out : aucun code dans l'article collectif, pseudo en clair refusé ; son édition « Ma nuit » est possible.
- Essai réel NON lancé : `lib/nightJournal/writer/essai.manual.test.ts` (ignoré sauf `JOURNAL_ESSAI_REEL=1` et clé), à lancer avec l'accord de Mathieu.

## 6quinquies. Lot 2 — popup joueur, réalisé (18/12/2026)

`components/nightJournal/` : `NightJournalPopup` (article sans cartes, onglets Ma nuit / La nuit de la ligue, pied fixe, thèmes par variables CSS `--j-*` clair/sombre), `MyNight`, `LeagueTab`, `AllPronos` (plein écran, filtres), `NightJournalWatcher` (source injectable, `sampleSource` par défaut), `JournalPreview` + page `/admin/journal/apercu` (admins, données d'exemple, thème forçable). File des popups : `WeeklyPopupProvider` reçoit une phase du Journal (`pending/showing/closed/none`) ; NBA/Xmas Cup, hebdo et badges attendent, le récap « depuis ta dernière visite » est remplacé pour la session. Désactivé par défaut : `NIGHT_JOURNAL_ENABLED=1` (`lib/nightJournal/flag.ts`) ; à brancher sur la RPC au Lot 1c (`NightJournalSource.load/markSeen`). Captures : `Cadrage/Suivi/chantiers/journal-nuit-lot2/`.

Écarts et points à reprendre :
- **Contrat : pas de noms pour les `userId`** (podium, `allPronos`) : `NightJournalView` n'a pas de table des pseudos. Contournement : la popup reçoit `names` (uuid → pseudo) à côté de la vue (`NightJournalPayload`). **Décision (18/12/2026) : la RPC du Lot 1c renvoie la table `names`** (filtrée : comptes supprimés, refus d'être cité), à côté de la vue ; le contrat `content.ts` reste inchangé.
- `PersonalFigures.rang.total` est le total de points du joueur, pas le nombre de participants : le bandeau affiche donc « Classement » sans « sur N ».
- Tests de composants : ajout de `jsdom`, `@testing-library/react`, `@testing-library/dom` (devDependencies) ; environnement jsdom par docblock `// @vitest-environment jsdom`.
- Le Journal attend « Pari validé », visite guidée et guide d'arrivée ; il passe avant NBA/Xmas Cup, hebdo, récap, badges.
- Pas de relecture du Journal au retour au premier plan (un seul chargement par montage), à voir au Lot 1c.


## 6sexies. Lot 1c — migration + génération, réalisé (18/12/2026)

Migration `20261223100000_night_journal.sql` (**NON appliquée** : à pousser par Mathieu avec `npx supabase db push --remote`, puis vérifier `migration list --remote`). Code : `lib/nightJournal/{load,generate,ensure,view}.ts`, `lib/actions/night-journal.ts`, `components/nightJournal/rpcSource.ts`, branchement dans `app/api/recaps/route.ts` (`ensureNightJournal` dans `after()`).

- **Base** : `competitions.theme_key / night_journal / night_journal_settings` ; `night_journal_editions` (index unique partiel = une édition courante par `(competition_id, recap_date)`), `night_journal_user_editions`, `night_journal_views` ; RLS lecture admin (vues : soi-même) sans policy d'écriture ; RPC `night_journal_reserve` (service_role, atomique, version + SUPERSEDED), `current_night_journal` et `mark_night_journal_seen` (authenticated) ; `delete_account_data` purge vues, éditions perso, jetons et faits.
- **Chargement** : départage identique à l'appli (`assignRanks` : total, bons vainqueurs, écarts exacts, bracket) ; `subjectInMatch` faux seulement pour la résolution « joueur absent de la feuille ». Le bracket de l'« avant » vient de `user_scores` (les snapshots ne le stockent pas).
- **Génération** : idempotente, régénération = nouvelle version (l'ancienne en SUPERSEDED, verrous passés au rédacteur, `hidden` repris), édition bloquée = `BLOCKED` sans appel IA, brouillon par défaut (`night_journal_settings.autoPublish`), ne lève jamais. Échec : nouvelle nuit → ligne supprimée (retry au passage suivant) ; régénération → `BLOCKED` avec avertissement. Le paquet de faits stocké a ses pseudos remplacés par des jetons.
- **Activation** : exige `competitions.night_journal = true` (SQL tant que l'admin du Lot 3 n'existe pas) **et** `NIGHT_JOURNAL_ENABLED=1` (côté joueur).

Écarts et points pour la suite :
- `night_journal_user_editions.content` est un jsonb (`PersonalEdition`) au lieu des colonnes headline/deck/… du §3.4.
- Pas de colonnes `provider`/`billing_tier` dans `ai_usage_logs` (Gemini abandonné, §6bis).
- `after()` : la génération part après la réponse, donc après l'envoi du récap ; le Lot 4 (lien notification → Journal) devra séquencer.
- `autoShow` : fenêtre de 48 h codée dans la RPC.
- Régénérer une édition déjà PUBLISHED est refusé (à gérer au Lot 3 : dépublier d'abord).
- Relecture au retour au premier plan non faite.
- SQL **jamais exécuté** (pas de Docker ni de base locale, accord de Mathieu requis) : les tests Vitest utilisent un client Supabase simulé (`fakeSupabase.ts`) ; la RPC de réservation y est répliquée en JS. Premier vrai passage : sur la base après `db push`.
- Aucun appel IA réel.
- Revue opus (migration) : 6 points corrigés (réservation limitée aux statuts non publiés, interrupteur `night_journal` appliqué à la RPC, joueurs non actifs absents de `names`, `autoShow` bornée par `expires_at`, `attempts` dans la purge, thème validé).

## 6septies. Publication commune et partage des Lots 3 / 4 (18/12/2026)

`lib/nightJournal/publish.ts` (PR à part, à ne modifier que dans une PR dédiée) : seul point d'écriture du statut d'une édition déjà générée. `planTransition` (pur) + `applyEditionTransition` (mise à jour conditionnelle sur le statut lu, `conflict` sinon), `publishEdition`, `publishDueEditions` (cron). Table : publish DRAFT|SCHEDULED|BLOCKED(force) → PUBLISHED ; schedule DRAFT|BLOCKED(force) → SCHEDULED ; unschedule SCHEDULED → DRAFT ; unpublish PUBLISHED → DRAFT (vues gardées) ; archive → ARCHIVED. La génération garde GENERATING → DRAFT|BLOCKED|PUBLISHED et SUPERSEDED.

Partage des fichiers (sessions parallèles) :
- **Lot 3 (admin)** : `app/admin/journal/**` (hors `apercu` existant, réutilisable), `lib/nightJournal/admin/**`, actions serveur admin, édition du contenu et des verrous, régénération (dépublier d'abord), réglage `autoPublish` et `competitions.night_journal` / `theme_key`, statistiques de lecture.
- **Lot 4 (notification)** : `lib/recaps/**`, `app/api/recaps/route.ts`, `lib/nightJournal/ensure.ts`, gabarit e-mail RESULT, appel de `publishDueEditions`, règle de publication automatique dans `generate.ts` (et ses réglages éventuels dans `parseNightJournalSettings`), séquencement génération → envoi, alerte admin.
- Migration : chacun la sienne si besoin, timestamps distincts (Lot 3 : `20261223110000`, Lot 4 : `20261223120000`), poussées par Claude au merge.

## 6octies. Lot 3 — admin `/admin/journal`, réalisé (18/12/2026)

`app/(admin)/admin/journal/page.tsx` (liste + réglages) et `[editionId]/page.tsx` (détail : statut, avertissements lisibles, actions, aperçu joueur, éditeur, lecture) ; `lib/nightJournal/admin/{edit,settings,present,queries}.ts` ; `lib/actions/admin-night-journal.ts` (`saveNightJournalEdit`, `transitionNightJournalEdition`, `regenerateNightJournal`, `saveNightJournalSettings`) ; `components/admin/nightJournal/*`. Lien dans la rubrique Jeu (`lib/admin/navigation.ts`). Aucune migration, `publish.ts` / `generate.ts` / fichiers du Lot 4 non touchés.

- Retouche : écrit dans `content` (jamais `generated_content`), pseudos `@pseudo` retokenisés, champ retouché → `lockedFields` / rubrique `locked` + `source: "manual"`. Masquer et réordonner ne verrouillent pas (le rédacteur reprend `hidden` ; l'ordre est celui du JSON, une régénération le recalcule). Éditable : DRAFT, BLOCKED, SCHEDULED, PUBLISHED (confirmation si publiée). Le mot de Mathieu n'a pas de verrou (déjà conservé par le rédacteur).
- Actions : toutes via `applyEditionTransition` ; publier une bloquée = case « relue » + `force`. Régénérer : confirmation côté interface ET paramètre `confirmed` côté serveur, refusée si PUBLISHED/SCHEDULED, limitée à la compétition active et à DRAFT/BLOCKED. Réglages : fusion du jsonb (seul `autoPublish` écrit).
- Audit : `NIGHT_JOURNAL_EDIT | PUBLISH | SCHEDULE | UNSCHEDULE | UNPUBLISH | ARCHIVE | REGENERATE | SETTINGS` (codes et compteurs, jamais de texte).
- Écarts : l'aperçu montre les textes ENREGISTRÉS (pas les retouches non sauvegardées) ; « Ma nuit » n'est pas éditable (texte IA/gabarit par joueur, hors périmètre) ; la source des vues est celle de la première ouverture ; pas de vérification visuelle dans le navigateur (pas de base locale ni de connexion admin) ; pas de test de composants React du Lot 3.

## 6novies. Lot 4 — notification, réalisé (18/12/2026)

Code : `lib/nightJournal/{ensure,generate,notice,notifyText,alert}.ts`, `lib/recaps/sendRecaps.ts`, `lib/email/{run,templates}.ts`, `app/api/recaps/route.ts`, lien profond dans `NightJournalWatcher`. Migration `20261223120000_night_journal_admin_alert.sql` (colonne `admin_alert_state`, **NON appliquée** ; le code tolère son absence : alerte sans dédoublonnage).

- **Séquencement (choix : génération anticipée + attente bornée à l'envoi).** Crons Vercel `/api/recaps` à 8/9/10/11 h UTC (GitHub Actions 9h/10h UTC en secours, souvent en retard). Fin de nuit 10h Paris = 9h UTC en hiver, 8h UTC en été ; envoi 11h Paris = 10h/9h UTC. Un passage tombe donc entre les deux : il lance la génération dans `after()` (« pré »), l'édition est prête au passage d'envoi. Au passage d'envoi (`now ≥ recapSendIso`, ou `force`), si l'édition manque (RECAP_SEND_HOUR ramené à 10h, cron manqué, génération échouée) ou est BLOCKED pour une raison transitoire, la génération est attendue **synchrone mais bornée** (`JOURNAL_WAIT_MS` = 120 s sur les 300 s de la route) ; au-delà, le récap part sans lien et le travail continue dans `after()`. Aucune heure en dur (`recapBoundaryIso` / `recapSendIso`).
- **Reprise des blocages transitoires** : `generateNightJournal(..., { retryBlocked: true })` regénère une édition BLOCKED dont tous les blocages sont transitoires (`match_non_termine`, `prono_non_calcule`, `ecart_total`, `generation_echec`) ; sans appel IA tant qu'elle reste bloquée.
- **Publication** : `publishDueEditions` appelée à chaque passage (avant `ensure`). Règle automatique (`decidePublication`, pur) : brouillon par défaut ; `autoPublish` publie seulement sans avertissement bloquant, **sans bonus en attente** (`holdOnProvisional`, défaut vrai) et avec **au plus `maxFallbacks` textes de repli** (défaut 2). Un brouillon retenu porte l'avertissement non bloquant `publication_auto_retenue`. Ces deux réglages vivent dans `competitions.night_journal_settings` (jsonb) ; **le Lot 3 doit conserver les clés qu'il ne connaît pas** en écrivant les réglages.
- **Push** : édition PUBLISHED (non expirée) → titre « Le Journal de la nuit », corps = titre perso (sinon titre de la ligue) puis récap habituel, URL `/home?journal=push`. Même un joueur sans pronos reçoit le titre de la ligue. Récap hebdomadaire inchangé. Sans édition publiée (éteint, brouillon, bloquée, en retard) : récap d'avant.
- **E-mail RESULT** : objet « Le Journal de la nuit : <titre> », paragraphe + bouton « Lire le Journal de la nuit » (`/home?journal=email&utm…`), lien de jeu en texte. L'e-mail (cron GitHub toutes les 15 min, plage 9h–12h Paris) **attend** l'heure d'envoi du récap quand le Journal est actif, puis au plus 30 min si l'édition peut encore arriver (`journalEmailHold`), puis part sans lien. Pas d'attente si l'heure d'envoi sort de la plage 9h–12h.
- **Lien profond** : le Watcher lit `?journal=push|email` une fois, retire le paramètre, ouvre le Journal (même déjà vu ou hors fenêtre de 48 h) et marque la vue avec la source.
- **Alerte admin** (`alert.ts`, push aux admins, patron de la popup hebdo) à partir de l'heure d'envoi : BLOCKED, DRAFT non publié, génération périmée, ou échec sans ligne ; dédoublonnée par état. Pas d'e-mail admin.
- Dédup d'envoi : `recap_log` / `email_log` inchangés ; `recap_enabled` ne gouverne que la notification.

Écarts et points à reprendre :
- Une édition publiée **après** l'envoi (admin ou programmation tardive) n'envoie pas de push de rattrapage : la popup s'affiche, mais le récap est déjà parti sans lien.
- Le récap hebdomadaire (lundi, `weekly_ranking` inactif) ne porte pas de lien Journal.
- L'attente de génération consomme jusqu'à 120 s du budget de 300 s partagé avec la popup hebdo (`deadlineFrom`) : sans conséquence tant que les deux ne tombent pas le même jour lent.
- Tests de composants : dans ce worktree (`.claude/worktrees`), `@testing-library/react` se résout dans le dossier parent et charge un second React : `queue.test.tsx` y échouait déjà avant le Lot 4. `deepLink.test.tsx` passe avec un alias React temporaire (config non commitée) et une popup simulée ; à relancer dans le dépôt principal.
- Aucun appel IA, aucun envoi réel, rien en base ; SQL de la migration jamais exécuté.

## 6. Risques et décisions à valider

1. **Heure** : le push de récap part à **11h** Paris depuis ce matin (`RECAP_SEND_HOUR = 11`), la spec dit 10h. Garder 11h ?
2. **Gemini gratuit interdit en prod pour des utilisateurs UE** (§4) : valider le banc d'essai anonymisé hors app, puis choix de prod payant.
3. **Popup « depuis ta dernière visite »** (`ActivityRecapWatcher`) recoupe le Journal : la masquer quand un Journal est en attente ?
4. **Bonus hors match** (LeBron dans PHI–DAL) : avertissement non bloquant + jamais mis en avant automatiquement (défaut spec §19).
5. **Une seule compétition ACTIVE** dans le code (`maybeSingle`) → une édition par nuit, la question multi-compétitions ne se pose pas aujourd'hui.
6. **Résolution tardive des bonus** : la VM importe la nuit (sondage toutes les 2 min jusqu'à 8h) mais certains bonus restent `VALIDATED` (non calculables) → mention « provisoire » ou attente selon réglage.
7. **Coût** : Claude Sonnet 5.5 au tarif du code ≈ 0,02 $/appel ; plafond popup actuel 1 $/jour à étendre au Journal (call sites `journalLigue`, `journalPerso`).
8. `recap_enabled` contrôle aujourd'hui le push ET le remplacement de l'e-mail : proposer qu'il ne pilote que la notification ; la popup reste visible (réglage profil à libeller).

**18/12/2026 (soir) — Horaires avancés d'une heure** : fin de la nuit / génération du Journal à **9h** Paris (`RECAP_HOUR = 9`), push à **10h** (`RECAP_SEND_HOUR = 10`) ; Mathieu relit et publie entre 9h et 10h. Crons Vercel `/api/recaps` : 7h, 8h, 9h, 10h, 11h UTC. Timer VM `nba-refresh` : passage supplémentaire à 8h05 Paris (bonus entre 8h et 8h30).
