// Server messages (Postgres RPCs, Edge Function, Supabase Auth) arrive in French or English.
// This maps each known message to a translation key, so errors follow the active language.
import i18n from "./i18n";
import { formatMoney } from "./format";

type Rule = [RegExp, string, ((m: RegExpMatchArray) => Record<string, string>)?];

const statut = (s: string | undefined) => (s ? i18n.t(`statut.${s}`, { defaultValue: s }) : "");
const lieu = (s: string | undefined) => (s === "dépôt" ? i18n.t("common.depot") : (s ?? ""));
const amount = (s: string | undefined) => formatMoney(Number(s ?? 0));

const RULES: Rule[] = [
  [
    /^Stock insuffisant pour « (.+) » \((.+)\) : disponible (-?\d+), demandé (-?\d+)/,
    "errors.stockInsufficient",
    (m) => ({ produit: m[1]!, lieu: lieu(m[2]), dispo: m[3]!, demande: m[4]! }),
  ],
  [/^Accès refusé/, "errors.accessDenied"],
  [/row-level security|permission denied/i, "errors.forbidden"],
  [/^Bon de chargement introuvable/, "errors.bonNotFound"],
  [
    /^Le bon (\S+) est déjà « (.+) »/,
    "errors.bonAlready",
    (m) => ({ numero: m[1]!, statut: statut(m[2]) }),
  ],
  [/^Le bon (\S+) ne contient aucune ligne/, "errors.bonEmpty", (m) => ({ numero: m[1]! })],
  [
    /^Le bon (\S+) n'est pas en attente \(statut « (.+) »\)/,
    "errors.bonNotPending",
    (m) => ({ numero: m[1]!, statut: statut(m[2]) }),
  ],
  [/^Le bon est (.+) : ses lignes/, "errors.bonLocked", (m) => ({ statut: statut(m[1]) })],
  [
    /^Le bon (\S+) est (.+) : utilisez le statut/,
    "errors.bonUseCancel",
    (m) => ({ numero: m[1]!, statut: statut(m[2]) }),
  ],
  [/^Quantité chargée négative/, "errors.negativeLoaded"],
  [
    /^Le bon (\S+) est (\S+) : action impossible/,
    "errors.bonActionImpossible",
    (m) => ({ numero: m[1]!, statut: statut(m[2]) }),
  ],
  [
    /^Transition interdite pour le bon (\S+) : « (.+) » → « (.+) »/,
    "errors.bonTransition",
    (m) => ({ numero: m[1]!, de: statut(m[2]), vers: statut(m[3]) }),
  ],
  [/^Le motif du refus est obligatoire/, "errors.rejectReasonRequired"],
  [
    /^Quantité reçue invalide pour « (.+) » : entre 0 et (\d+)/,
    "errors.invalidReceived",
    (m) => ({ produit: m[1]!, max: m[2]! }),
  ],
  [/^Quantité reçue négative/, "errors.negativeReceived"],
  [/^Quantité prévue négative/, "errors.negativePlanned"],
  [
    /^Le montant dépasse la dette du client : (-?[\d.]+) DT/,
    "errors.overpayment",
    (m) => ({ amount: amount(m[1]) }),
  ],
  [/^Le solde d'un client ne change que/, "errors.balanceGuard"],
  [/^Le camion contient encore du stock/, "errors.truckHasStock"],
  [/^Le camion a une tournée ou un bon/, "errors.truckBusy"],
  [/^Fournisseur introuvable/, "errors.supplierNotFound"],
  [/^Produit introuvable/, "errors.productNotFound"],
  [/^Indiquez le produit et une quantité positive ensemble/, "errors.productQtyTogether"],
  [/^Quantité de retour négative/, "errors.negativeReturn"],
  [/^Camion introuvable/, "errors.truckNotFound"],
  [/^Ajoutez au moins un produit avec une quantité prévue/, "errors.needPlannedQty"],
  [/^Clôture introuvable/, "errors.clotureNotFound"],
  [/^Clôture déjà traitée \(« (.+) »\)/, "errors.clotureDone", (m) => ({ statut: statut(m[1]) })],
  [/^Décision invalide/, "errors.invalidDecision"],
  [/^Montant remis invalide/, "errors.invalidHandedIn"],
  [/^Montant invalide/, "errors.invalidAmount"],
  [/^Montant encaissé négatif/, "errors.negativeCash"],
  [/^Tournée introuvable/, "errors.tourneeNotFound"],
  [/^La tournée est déjà clôturée/, "errors.tourneeAlreadyClosed"],
  [/^La tournée est clôturée/, "errors.tourneeClosed"],
  [/^Point de vente introuvable/, "errors.pdvNotFound"],
  [/^Aucun camion n'est attribué à ce livreur/, "errors.noTruckAssigned"],
  [/^Aucune caisse ouverte à clôturer/, "errors.noOpenCashDay"],
  [/^Des clients sont encore rattachés à cette zone/, "errors.zoneHasClients"],
  [
    /^La remise dépasse le plafond autorisé de ([\d.]+) %/,
    "errors.discountCap",
    (m) => ({ max: m[1]! }),
  ],
  [/^La remise dépasse le total de la vente/, "errors.discountOverTotal"],
  [/^Type de remise invalide/, "errors.discountInvalid"],
  [/^Remise invalide/, "errors.discountInvalid"],
  [/^Livreur invalide ou désactivé/, "errors.invalidDriver"],
  [/^Ligne de vente invalide/, "errors.invalidSaleLine"],
  [/^Ajoutez au moins un produit$/, "errors.needProduct"],
  [
    /^Écart de (-?[\d.]+) D[AT] : une justification est obligatoire/,
    "errors.justificationRequired",
    (m) => ({ amount: amount(m[1]) }),
  ],
  [/^Période invalide/, "errors.invalidPeriod"],
  [/^Type de mouvement invalide/, "errors.invalidMovementType"],
  [/^Le motif est obligatoire/, "errors.reasonRequired"],
  [/^Signe de quantité incohérent/, "errors.inconsistentSign"],
  [/^Suppression interdite/, "errors.deleteForbidden"],
  [/sont immuables/, "errors.immutable"],
  [/^Vous ne pouvez pas modifier votre propre rôle/, "errors.ownRole"],
  // Edge Function admin-users
  [/^Session invalide/, "errors.invalidSession"],
  [/^Réservé aux administrateurs/, "errors.adminOnly"],
  [/^Requête invalide/, "errors.invalidRequest"],
  [/^Rôle invalide/, "errors.invalidRole"],
  [/^Mot de passe : 8 caractères minimum/, "errors.passwordTooShort"],
  [/^Email et mot de passe obligatoires/, "errors.emailPasswordRequired"],
  [/^Cet email est déjà utilisé|already (been )?registered/i, "errors.emailTaken"],
  // Supabase Auth / network
  [/^Invalid login credentials/i, "errors.badCredentials"],
  [/^User is banned/i, "errors.accountDisabled"],
  [/^Failed to fetch|NetworkError|Load failed/i, "errors.network"],
];

/** Message in the active language for any error; unknown messages are shown as they are. */
export function translateError(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (!message) return i18n.t("errors.generic");
  for (const [re, key, params] of RULES) {
    const m = message.match(re);
    if (m) return i18n.t(key, params ? params(m) : {});
  }
  return message;
}
