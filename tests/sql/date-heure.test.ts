// Étape 3 : created_at posé par le serveur, jour_tunis calculé en Africa/Tunis.
import { beforeAll, describe, expect, it } from "vitest";
import { applySqlEditorFile, createDb, seed, type TestDb } from "./db";

let db: TestDb;
let f: Awaited<ReturnType<typeof seed>>;

const vendre = async (uid: string, pdv: string, p: string) => {
  const [r] = await db.as<{ v: { id: string } }>(
    uid,
    `select public.enregistrer_vente($1, $2::jsonb, 0) as v`,
    [pdv, JSON.stringify([{ produit_id: p, qte: 1 }])],
  );
  return r!.v;
};

beforeAll(async () => {
  db = await createDb();
  f = await seed(db);
  // Stock on truck 1 for the sales
  await db.exec(`
    select set_config('iceflow.in_rpc', 'on', false);
    select public._mouvement_stock('chargement', '${f.p1}', '${f.cam1}', 10, 'Test', 'TEST');
    select set_config('iceflow.in_rpc', 'off', false);
  `);
});

describe("date et heure de vente", () => {
  it("created_at est l'heure du serveur, et jour_tunis le jour à Tunis", async () => {
    const avant = Date.now();
    const v = await vendre(f.liv1, f.c1, f.p1);
    const [row] = await db.q<{ created_at: Date; jour_tunis: string; attendu: string }>(
      `select created_at, jour_tunis::text as jour_tunis,
              ((now() at time zone 'Africa/Tunis')::date)::text as attendu
         from public.ventes where id = $1`,
      [v.id],
    );
    expect(Math.abs(row!.created_at.getTime() - avant)).toBeLessThan(60_000);
    expect(row!.jour_tunis).toBe(row!.attendu);
  });

  it("autour de minuit : 23:30 UTC compte pour le lendemain à Tunis", async () => {
    const v = await vendre(f.liv1, f.c2, f.p1);
    await db.exec(`alter table public.ventes disable trigger immuable`);
    await db.q(`update public.ventes set created_at = '2026-12-31 23:30:00+00' where id = $1`, [
      v.id,
    ]);
    await db.exec(`alter table public.ventes enable trigger immuable`);
    const [row] = await db.q<{ jour: string; fn: string }>(
      `select jour_tunis::text as jour, public.jour_tunis(created_at)::text as fn
         from public.ventes where id = $1`,
      [v.id],
    );
    expect(row).toEqual({ jour: "2027-01-01", fn: "2027-01-01" });
  });

  it("created_at est figé après l'enregistrement", async () => {
    const v = await vendre(f.liv1, f.c3, f.p1);
    const msg = await db.errorOf(
      "owner",
      `update public.ventes set created_at = now() - interval '1 day' where id = $1`,
      [v.id],
    );
    expect(msg).toBeTruthy();
  });

  it("le livreur lit jour_tunis ; jour_tunis ne s'écrit pas", async () => {
    const rows = await db.as<{ jour_tunis: string }>(
      f.liv1,
      `select jour_tunis::text as jour_tunis from public.ventes`,
    );
    expect(rows.length).toBeGreaterThan(0);
    const msg = await db.errorOf("owner", `update public.ventes set jour_tunis = '2020-01-01'`);
    expect(msg).toMatch(/generated|générée|jour_tunis/i);
  });

  it("le script 03 se relance sans erreur", async () => {
    await applySqlEditorFile(db, "03_date_heure_vente.sql");
    await applySqlEditorFile(db, "03_date_heure_vente.sql");
  });
});
