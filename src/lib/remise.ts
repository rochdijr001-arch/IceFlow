// Discount preview on the sale screen. The server recomputes everything (enregistrer_vente)
// and is the only authority; this mirrors its rules so the driver sees the same numbers first.
import { fromMillimes, toMillimes } from "./money";

export type RemiseType = "pourcentage" | "montant";

export type CalculRemise = {
  /** Discount in dinars, rounded to the millime. */
  montant: number;
  /** Net total = gross − discount. */
  net: number;
  /** Why the server would refuse it, or null. */
  erreur: null | "invalide" | "depasseTotal" | "plafond";
};

/**
 * brut: gross total (DT); valeur: % (0–100) or amount (DT), null/0 = no discount;
 * maxPct: admin cap in % (applies to the % typed and to the resulting amount).
 */
export function calculerRemise(
  brut: number,
  type: RemiseType,
  valeur: number | null,
  maxPct: number,
): CalculRemise {
  const brutM = toMillimes(brut);
  const sans = { montant: 0, net: brut, erreur: null } as const;
  if (valeur === null || valeur === 0) return sans;
  if (!Number.isFinite(valeur) || valeur < 0) return { ...sans, erreur: "invalide" };
  const valeurM = toMillimes(valeur); // the server rounds the typed value to 3 decimals
  let remiseM: number;
  if (type === "pourcentage") {
    if (valeurM > 100_000) return { ...sans, erreur: "invalide" };
    // round(brut × pct / 100, 3), in integers: millimes × (pct × 1000) / 100 000
    remiseM = Math.round((brutM * valeurM) / 100_000);
  } else {
    if (valeurM > brutM) return { ...sans, erreur: "depasseTotal" };
    remiseM = valeurM;
  }
  const plafondM = Math.round((brutM * toMillimes(maxPct)) / 100_000);
  const res = { montant: fromMillimes(remiseM), net: fromMillimes(brutM - remiseM) };
  if ((type === "pourcentage" && valeurM > toMillimes(maxPct)) || remiseM > plafondM)
    return { ...res, erreur: "plafond" };
  return { ...res, erreur: null };
}
