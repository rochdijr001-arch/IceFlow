// Quantity typed on the on-screen keypad of the sale page: whole numbers only, kept as digits.

export type Touche = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "effacer" | "C";

const MAX_CHIFFRES = 4;

/** Next digits after a key press ("" = nothing typed). No leading zero: "0" then "5" gives "5". */
export function appuyer(saisie: string, touche: Touche): string {
  if (touche === "C") return "";
  if (touche === "effacer") return saisie.slice(0, -1);
  const suite = saisie === "0" ? touche : saisie + touche;
  return suite.length > MAX_CHIFFRES ? saisie : suite;
}
