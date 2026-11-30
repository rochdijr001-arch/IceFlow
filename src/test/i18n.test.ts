import { afterEach, describe, expect, it } from "vitest";
import fr from "@/locales/fr.json";
import ar from "@/locales/ar.json";
import i18n from "@/lib/i18n";
import { formatDate, formatMoney, formatNumber, round3 } from "@/lib/format";
import { translateError } from "@/lib/errors";

type Tree = { [k: string]: string | Tree };
const flatten = (o: Tree, prefix = ""): Record<string, string> =>
  Object.entries(o).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return typeof v === "string" ? { ...acc, [key]: v } : { ...acc, ...flatten(v, key) };
  }, {});

const FR = flatten(fr as Tree);
const AR = flatten(ar as Tree);
// Normalize the narrow/no-break spaces and bidi marks Intl inserts, to compare readable strings
const plain = (s: string) => s.replace(/[\u202f\u00a0]/g, " ").replace(/[\u200e\u200f]/g, "");

describe("translation files", () => {
  it("French and Arabic have exactly the same keys", () => {
    expect(Object.keys(AR).sort()).toEqual(Object.keys(FR).sort());
  });

  it("no empty translation", () => {
    for (const [k, v] of Object.entries({ ...FR, ...AR })) expect(v.trim(), k).not.toBe("");
  });

  it("Arabic texts are written in Arabic, not left in French", () => {
    // Values that are legitimately Latin in both languages (brand, language codes, symbols)
    const latinOk = new Set([
      "app.name",
      "lang.fr",
      "lang.frName",
      "login.copyright",
      "common.dash",
    ]);
    const notArabic = Object.entries(AR).filter(
      ([k, v]) => !latinOk.has(k) && !/[\u0600-\u06ff]/.test(v),
    );
    expect(notArabic).toEqual([]);
  });

  it("interpolation placeholders match between languages", () => {
    const vars = (s: string) => [...s.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(FR)) expect(vars(AR[k] ?? ""), k).toEqual(vars(FR[k]!));
  });
});

describe("formatMoney (Tunisian dinar, 3 decimals)", () => {
  it("French: 1 250,500 DT", () => {
    expect(plain(formatMoney(1250.5, "fr"))).toBe("1 250,500 DT");
    expect(plain(formatMoney(0, "fr"))).toBe("0,000 DT");
    expect(plain(formatMoney(-500, "fr"))).toBe("-500,000 DT");
  });

  it("Arabic: د.ت with Western digits", () => {
    const s = plain(formatMoney(1250.5, "ar"));
    expect(s).toBe("1.250,500 د.ت");
    expect(s).not.toMatch(/[\u0660-\u0669]/); // no Arabic-Indic digits
  });

  it("rounds to the millime", () => {
    expect(round3(0.1 + 0.2)).toBe(0.3);
    expect(plain(formatMoney(1.2345, "fr"))).toBe("1,235 DT");
  });
});

describe("dates and numbers follow the language with Western digits", () => {
  it("dates", () => {
    expect(formatDate("2026-11-30", "fr")).toBe("30/11/2026");
    expect(plain(formatDate("2026-11-30", "ar"))).toMatch(/^30\/11\/2026$/);
    const long = formatDate("2026-11-30", "ar", { day: "numeric", month: "long", year: "numeric" });
    expect(long).toContain("نوفمبر");
    expect(long).not.toMatch(/[\u0660-\u0669]/);
  });

  it("numbers", () => {
    expect(plain(formatNumber(12500, "fr"))).toBe("12 500");
    expect(formatNumber(12500, "ar")).not.toMatch(/[\u0660-\u0669]/);
  });
});

describe("server errors are translated", () => {
  afterEach(async () => {
    await i18n.changeLanguage("fr");
  });

  it("stock error with its details", async () => {
    const msg = "Stock insuffisant pour « Sac 2 kg » (dépôt) : disponible 10, demandé 20";
    expect(translateError(new Error(msg))).toBe(
      "Stock insuffisant pour « Sac 2 kg » (Dépôt) : disponible 10, demandé 20",
    );
    await i18n.changeLanguage("ar");
    expect(translateError(new Error(msg))).toBe(
      "مخزون غير كافٍ من «Sac 2 kg» (المستودع): المتوفّر 10، المطلوب 20",
    );
  });

  it("gap justification shows the amount in dinars", async () => {
    await i18n.changeLanguage("ar");
    const out = plain(
      translateError(new Error("Écart de -500.000 DT : une justification est obligatoire")),
    );
    expect(out).toBe("فارق بقيمة -500,000 د.ت: التبرير إلزامي");
  });

  it("status names inside messages are translated", async () => {
    await i18n.changeLanguage("ar");
    expect(translateError(new Error("Le bon BC-1050 est déjà « Écart »"))).toBe(
      "الوصل BC-1050 في حالة «فارق» مسبقًا",
    );
  });

  it("unknown messages are shown unchanged", () => {
    expect(translateError(new Error("Quelque chose d'inattendu"))).toBe(
      "Quelque chose d'inattendu",
    );
  });
});
