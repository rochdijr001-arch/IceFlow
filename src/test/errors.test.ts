import { afterAll, beforeAll, describe, expect, it } from "vitest";
import i18n from "@/lib/i18n";
import { translateError } from "@/lib/errors";

// Every message raised by the loading workflow and the audit fixes has a translation
const SERVER = [
  "Le bon BC-1042 est approved : action impossible",
  "Transition interdite pour le bon BC-1042 : « draft » → « approved »",
  "Le motif du refus est obligatoire",
  "Quantité reçue invalide pour « Glaçons 2 kg » : entre 0 et 30",
  "Quantité prévue négative",
  "Le montant dépasse la dette du client : 12.500 DT",
  "Le solde d'un client ne change que par une vente ou un encaissement",
  "Aucun camion n'est attribué à ce livreur",
  "Aucune caisse ouverte à clôturer",
  "Des clients sont encore rattachés à cette zone : changez leur zone avant de l'archiver",
  "Point de vente introuvable",
  "La remise dépasse le plafond autorisé de 20 %",
  "La remise dépasse le plafond autorisé de 12.5 %",
  "La remise dépasse le total de la vente",
  "Remise invalide",
  "Période invalide",
  "Type de remise invalide : cadeau",
  "Le camion contient encore du stock : enregistrez le retour au dépôt avant de l'archiver",
  "Le camion a une tournée ou un bon de chargement en cours",
  "Fournisseur introuvable",
  "Produit introuvable",
  "Indiquez le produit et une quantité positive ensemble",
  "Stock insuffisant pour « Glace vanille » (dépôt) : disponible 3, demandé 10",
];

describe("translateError", () => {
  afterAll(() => i18n.changeLanguage("fr"));

  describe("in French", () => {
    beforeAll(() => i18n.changeLanguage("fr"));
    it("translates statuses inside messages", () => {
      expect(translateError(new Error(SERVER[0]))).toBe(
        "Le bon BC-1042 est « Approuvé » : action impossible.",
      );
      expect(translateError(new Error(SERVER[1]))).toContain("« Brouillon » → « Approuvé »");
    });
    it("formats the debt amount with 3 decimals", () => {
      expect(translateError(new Error(SERVER[5]))).toMatch(/12,500/);
    });
  });

  describe("in Arabic", () => {
    beforeAll(() => i18n.changeLanguage("ar"));
    it.each(SERVER)("has an Arabic text for: %s", (msg) => {
      const out = translateError(new Error(msg));
      expect(out).not.toBe(msg);
      expect(out).toMatch(/[\u0600-\u06FF]/);
    });
  });

  it("keeps unknown messages as they are", () => {
    expect(translateError(new Error("boom"))).toBe("boom");
  });
});
