import { describe, expect, it } from "vitest";
import { calculerRemise } from "@/lib/remise";

describe("calculerRemise (same rules as enregistrer_vente)", () => {
  it("percentage rounded to the millime", () => {
    expect(calculerRemise(15, "pourcentage", 12.5, 20)).toEqual({
      montant: 1.875,
      net: 13.125,
      erreur: null,
    });
    // 2,265 × 10 % = 0,2265 → 0,227 (half away from zero, like Postgres round)
    expect(calculerRemise(2.265, "pourcentage", 10, 20).montant).toBe(0.227);
  });

  it("fixed amount", () => {
    expect(calculerRemise(15, "montant", 2.5, 20)).toEqual({
      montant: 2.5,
      net: 12.5,
      erreur: null,
    });
  });

  it("no discount for null or 0", () => {
    expect(calculerRemise(15, "montant", null, 20)).toEqual({ montant: 0, net: 15, erreur: null });
    expect(calculerRemise(15, "pourcentage", 0, 20).erreur).toBeNull();
  });

  it("cap: on the typed % and on the resulting amount; exactly at the cap is fine", () => {
    expect(calculerRemise(15, "pourcentage", 20.001, 20).erreur).toBe("plafond");
    expect(calculerRemise(15, "montant", 3.001, 20).erreur).toBe("plafond");
    expect(calculerRemise(15, "montant", 3, 20).erreur).toBeNull();
    expect(calculerRemise(15, "pourcentage", 20, 20).erreur).toBeNull();
  });

  it("invalid values", () => {
    expect(calculerRemise(15, "montant", 16, 100).erreur).toBe("depasseTotal");
    expect(calculerRemise(15, "pourcentage", 101, 100).erreur).toBe("invalide");
    expect(calculerRemise(15, "pourcentage", -1, 20).erreur).toBe("invalide");
  });
});
