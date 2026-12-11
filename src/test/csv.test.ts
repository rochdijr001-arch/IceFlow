import { describe, expect, it } from "vitest";
import { csvMoney, toCsv } from "@/lib/csv";

describe("CSV", () => {
  it("séparateur ;, CRLF, guillemets si besoin", () => {
    expect(
      toCsv(
        ["A", "B"],
        [
          ["x;y", 'il a dit "oui"'],
          [null, 3],
        ],
      ),
    ).toBe('A;B\r\n"x;y";"il a dit ""oui"""\r\n;3\r\n');
  });
  it("neutralise les formules dans le texte, pas dans les nombres", () => {
    expect(toCsv(["A"], [["=SOMME(A1)"], ["-x"], [-2]])).toBe("A\r\n'=SOMME(A1)\r\n'-x\r\n-2\r\n");
  });
  it("montants en dinars : 3 décimales, virgule", () => {
    expect(csvMoney(1234.5)).toBe("1234,500");
    expect(csvMoney(0.755)).toBe("0,755");
    expect(csvMoney(0)).toBe("0,000");
  });
  it("arabe conservé tel quel", () => {
    expect(toCsv(["الحريف"], [["مقهى الميناء"]])).toBe("الحريف\r\nمقهى الميناء\r\n");
  });
});
