import { describe, expect, it } from "vitest";
import { fromMillimes, parseMoney, sumBy, sumMoney, toMillimes } from "@/lib/money";

describe("money (TND, 3 decimals)", () => {
  it("converts dinars to integer millimes and back", () => {
    expect(toMillimes(1.5)).toBe(1500);
    expect(toMillimes(0.755)).toBe(755);
    expect(toMillimes(-2.0005)).toBe(-2001);
    expect(fromMillimes(1234)).toBe(1.234);
  });

  it("sums without floating-point drift", () => {
    // 0.1 + 0.2 = 0.30000000000000004 in floats
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(sumMoney(Array.from({ length: 1000 }, () => 0.755))).toBe(755);
    expect(sumMoney([1.001, 2.002, 3.003])).toBe(6.006);
    expect(sumMoney([])).toBe(0);
  });

  it("sums a field over rows and ignores NaN-like gaps", () => {
    const rows = [{ m: 12.345 }, { m: 0.655 }, { m: Number.NaN }];
    expect(sumBy(rows, (r) => r.m)).toBe(13);
  });

  it("parses typed amounts with a dot or a comma, rounded to the millime", () => {
    expect(parseMoney("12,5")).toBe(12.5);
    expect(parseMoney(" 3.1415 ")).toBe(3.142);
    expect(parseMoney(".5")).toBe(0.5);
    expect(parseMoney("0")).toBe(0);
  });

  it("rejects invalid amounts instead of returning NaN", () => {
    for (const bad of ["", "abc", "-1", "1.2.3", "1e3", "12,5,1"]) {
      expect(parseMoney(bad)).toBeNull();
    }
  });
});
