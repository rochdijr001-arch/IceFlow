// Loading-slip workflow rules shared by the pages. The database enforces the same rules
// (supabase/migrations/20261207090000_workflow_chargement.sql); these only drive the UI.
import type { Bon, BonStatut, LigneBon } from "./types";

export const BON_STATUTS: readonly BonStatut[] = [
  "draft",
  "pending_admin_approval",
  "approved",
  "confirmed_by_driver",
  "rejected",
  "cancelled",
];

/** Allowed status changes (mirror of trg_bon_transition). */
export const TRANSITIONS: Readonly<Record<BonStatut, readonly BonStatut[]>> = {
  draft: ["pending_admin_approval", "cancelled"],
  pending_admin_approval: ["approved", "rejected", "cancelled"],
  approved: ["confirmed_by_driver", "cancelled"],
  confirmed_by_driver: [],
  rejected: [],
  cancelled: [],
};

export const canTransition = (from: BonStatut, to: BonStatut) => TRANSITIONS[from].includes(to);
export const isTerminal = (s: BonStatut) => TRANSITIONS[s].length === 0;

/** Admin actions available on a slip. */
export const adminActions = (s: BonStatut) => ({
  submit: s === "draft",
  approve: s === "pending_admin_approval",
  reject: s === "pending_admin_approval",
  cancel: canTransition(s, "cancelled"),
});

/** The driver confirms only an approved slip of one of their trucks. */
export const canDriverConfirm = (
  bon: Pick<Bon, "statut" | "camionId">,
  myTruckIds: readonly string[],
) => bon.statut === "approved" && myTruckIds.includes(bon.camionId);

/** Free depot quantity: stock not reserved by approved slips. */
export const available = (s: { qte: number; reserve: number } | undefined) =>
  Math.max(0, (s?.qte ?? 0) - (s?.reserve ?? 0));

/** Products whose received quantity is outside 0…planned (the server refuses them). */
export const invalidReceived = (lignes: readonly LigneBon[]) =>
  lignes.filter((l) => !Number.isInteger(l.charge) || l.charge < 0 || l.charge > l.prevu);

/** Lines received short of the planned quantity. */
export const shortLines = (lignes: readonly LigneBon[]) => lignes.filter((l) => l.charge < l.prevu);

/** Products the depot can't cover for this slip, given free stock per product. */
export function uncovered(lignes: readonly LigneBon[], free: Readonly<Record<string, number>>) {
  return lignes.filter((l) => (free[l.produitId] ?? 0) < l.prevu);
}
