// Vocabulaire FERMÉ des actions admin journalisées (SPEC_ECRAN_ADMIN_LOGS_V0_1
// §0) — chaque futur lot admin (résolution, requêtes) DOIT ajouter son
// action ici au moment où il commence à journaliser, même rôle que
// lib/labels/bets.ts pour les catégories de pari.

export const ADMIN_ACTION_LABELS: Record<string, string> = {
  VALIDATE_BET: "Pari validé",
  REJECT_BET: "Pari refusé",
  RESOLVE_BET: "Pari résolu",
  RESTRUCTURE_BET: "Pari restructuré",
  OVERRIDE_AUTO_VALIDATED_DIFFICULTY: "Difficulté d'un pari auto-validé corrigée",
  PROCESS_CORRECTION_REQUEST: "Correction acceptée",
  REJECT_CORRECTION_REQUEST: "Correction refusée",
  PSEUDO_CHANGE_APPROVED: "Changement de pseudo accepté",
  PSEUDO_CHANGE_REJECTED: "Changement de pseudo refusé",
  SET_PLAYER_ROLE: "Rôle modifié",
  SET_PLAYER_STATUS: "Statut modifié",
  CLOSE_LEAGUE: "Ligue fermée",
  DAILY_MATCH_DRAW: "Match du jour tiré",
  CREATE_COMPETITION: "Compétition créée",
  CLOSE_COMPETITION: "Compétition clôturée",
  RECALCULATE_COMPETITION: "Compétition recalculée",
  CREATE_MATCH: "Match créé",
  DELETE_MATCH: "Match supprimé",
  SAVE_MATCH_RESULT: "Résultat de match saisi",
  COMPUTE_XMAS_COMBO: "Combiné de Noël calculé",
  SET_WEEKLY_RANKING: "Classement hebdo activé ou coupé",
  FREEZE_WEEKLY_RANKING: "Semaine figée",
  SEND_WEEKLY_RECAP: "Récap hebdo envoyé",
  SET_WEEKLY_POPUP: "Popup hebdo activée ou coupée",
  WEEKLY_POPUP_GENERATE: "Popup générée",
  WEEKLY_POPUP_REGENERATE: "Popup régénérée",
  WEEKLY_POPUP_EDIT: "Popup modifiée",
  WEEKLY_POPUP_PUBLISH: "Popup publiée",
  WEEKLY_POPUP_RETRACT: "Popup retirée",
  WEEKLY_POPUP_SKIP: "Popup écartée",
  WEEKLY_POPUP_TRIAL: "Essai de popup",
  BROADCAST_CANCEL: "Envoi programmé annulé",
  ADMIN_POPUP_PUBLISH: "Annonce en popup publiée",
  ADMIN_POPUP_RETRACT: "Annonce en popup retirée",
  NEWS_POST_PUBLISH: "Info publiée",
  NEWS_POST_EDIT: "Info modifiée",
  NEWS_POST_PIN: "Info épinglée",
  NEWS_POST_UNPIN: "Info désépinglée",
  NEWS_POST_REMOVE: "Info retirée",
  TRIGGER_STATS_IMPORT: "Import de stats lancé",
};

/** Type de cible (les deux casses existent dans le journal). */
const TARGET_LABELS: Record<string, string> = {
  bet: "Pari",
  match_prediction: "Prono",
  admin_broadcast: "Envoi",
  admin_popup: "Annonce",
  news_post: "Info",
  competition: "Compétition",
  correction_request: "Demande de correction",
  match: "Match",
  stats_import: "Import de stats",
  user: "Joueur",
  weekly_popup: "Popup",
  league: "Ligue",
};

export function adminTargetLabel(targetType: string): string {
  return TARGET_LABELS[targetType.toLowerCase()] ?? targetType;
}

export function adminActionLabel(action: string): string {
  return ADMIN_ACTION_LABELS[action] ?? action;
}
