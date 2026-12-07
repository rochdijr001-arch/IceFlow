import { describe, expect, it } from "vitest";
import {
  BON_STATUTS,
  TRANSITIONS,
  adminActions,
  available,
  canDriverConfirm,
  canTransition,
  invalidReceived,
  isTerminal,
  shortLines,
  uncovered,
} from "@/lib/chargement";
import type { BonStatut } from "@/lib/types";

describe("loading-slip state machine", () => {
  it("follows draft → pending → approved → confirmed_by_driver", () => {
    expect(canTransition("draft", "pending_admin_approval")).toBe(true);
    expect(canTransition("pending_admin_approval", "approved")).toBe(true);
    expect(canTransition("approved", "confirmed_by_driver")).toBe(true);
  });

  it("allows reject only while pending, cancel until confirmed", () => {
    expect(canTransition("pending_admin_approval", "rejected")).toBe(true);
    expect(canTransition("approved", "rejected")).toBe(false);
    expect(canTransition("draft", "cancelled")).toBe(true);
    expect(canTransition("approved", "cancelled")).toBe(true);
    expect(canTransition("confirmed_by_driver", "cancelled")).toBe(false);
  });

  it("refuses skipping approval", () => {
    expect(canTransition("draft", "approved")).toBe(false);
    expect(canTransition("draft", "confirmed_by_driver")).toBe(false);
    expect(canTransition("pending_admin_approval", "confirmed_by_driver")).toBe(false);
  });

  it("has terminal states with no way out", () => {
    const terminal = BON_STATUTS.filter(isTerminal);
    expect(terminal).toEqual(["confirmed_by_driver", "rejected", "cancelled"]);
    for (const s of terminal)
      for (const to of BON_STATUTS) expect(canTransition(s, to)).toBe(false);
  });

  it("covers every status", () => {
    expect(Object.keys(TRANSITIONS).sort()).toEqual([...BON_STATUTS].sort());
  });

  it("gives the admin the right buttons per status", () => {
    const a = (s: BonStatut) => adminActions(s);
    expect(a("draft")).toEqual({ submit: true, approve: false, reject: false, cancel: true });
    expect(a("pending_admin_approval")).toEqual({
      submit: false,
      approve: true,
      reject: true,
      cancel: true,
    });
    expect(a("approved")).toEqual({ submit: false, approve: false, reject: false, cancel: true });
    expect(a("confirmed_by_driver")).toEqual({
      submit: false,
      approve: false,
      reject: false,
      cancel: false,
    });
  });
});

describe("driver confirmation", () => {
  it("only on an approved slip of one of the driver's trucks", () => {
    expect(canDriverConfirm({ statut: "approved", camionId: "c1" }, ["c1"])).toBe(true);
    expect(canDriverConfirm({ statut: "approved", camionId: "c2" }, ["c1"])).toBe(false);
    expect(canDriverConfirm({ statut: "pending_admin_approval", camionId: "c1" }, ["c1"])).toBe(
      false,
    );
    expect(canDriverConfirm({ statut: "confirmed_by_driver", camionId: "c1" }, ["c1"])).toBe(false);
  });

  it("received quantities must be whole numbers between 0 and planned", () => {
    const l = (charge: number) => ({ produitId: "p", prevu: 10, charge });
    expect(invalidReceived([l(0), l(10), l(7)])).toHaveLength(0);
    expect(invalidReceived([l(-1)])).toHaveLength(1);
    expect(invalidReceived([l(11)])).toHaveLength(1);
    expect(invalidReceived([l(2.5)])).toHaveLength(1);
    expect(shortLines([l(7), l(10)])).toHaveLength(1);
  });
});

describe("depot reservation", () => {
  it("free stock = quantity − reserved, never negative", () => {
    expect(available({ qte: 100, reserve: 30 })).toBe(70);
    expect(available({ qte: 5, reserve: 5 })).toBe(0);
    expect(available(undefined)).toBe(0);
  });

  it("lists the products the depot cannot cover", () => {
    const lignes = [
      { produitId: "a", prevu: 10, charge: 0 },
      { produitId: "b", prevu: 5, charge: 0 },
      { produitId: "c", prevu: 1, charge: 0 },
    ];
    expect(uncovered(lignes, { a: 10, b: 4 }).map((l) => l.produitId)).toEqual(["b", "c"]);
  });
});
