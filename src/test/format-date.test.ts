import { describe, expect, it } from "vitest";
import { addDays, debutJourTunis, formatDate, formatDateTime, jourTunis } from "@/lib/format";

describe("date et heure de vente (Africa/Tunis)", () => {
  it("formate JJ/MM/AAAA HH:mm en heure de Tunis (UTC+1)", () => {
    expect(formatDateTime("2026-12-11T08:05:00Z", "fr")).toBe("11/12/2026 09:05");
    expect(formatDateTime(new Date("2026-07-01T21:59:00Z"), "fr")).toBe("01/07/2026 22:59");
  });

  it("une vente à 23:30 UTC tombe le lendemain à Tunis", () => {
    expect(formatDateTime("2026-12-31T23:30:00Z", "fr")).toBe("01/01/2027 00:30");
    expect(jourTunis("2026-12-31T23:30:00Z")).toBe("2027-01-01");
    expect(jourTunis("2026-12-31T22:59:59Z")).toBe("2026-12-31");
  });

  it("en arabe : chiffres latins, ordre JJ/MM/AAAA protégé du RTL", () => {
    expect(formatDateTime("2026-12-11T08:05:00Z", "ar")).toBe("\u206611/12/2026 09:05\u2069");
  });

  it("valeur invalide : chaîne vide", () => {
    expect(formatDateTime("pas une date", "fr")).toBe("");
  });

  it("début d'un jour de Tunis en UTC", () => {
    expect(debutJourTunis("2026-12-11")).toBe("2026-12-10T23:00:00.000Z");
    expect(jourTunis(debutJourTunis("2026-03-01"))).toBe("2026-03-01");
  });

  it("addDays traverse les mois et les années", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("formatDate : un jour simple reste tel quel, un horodatage prend le jour de Tunis", () => {
    expect(formatDate("2026-12-11", "fr")).toBe("11/12/2026");
    expect(formatDate("2026-12-31T23:30:00Z", "fr")).toBe("01/01/2027");
  });
});
