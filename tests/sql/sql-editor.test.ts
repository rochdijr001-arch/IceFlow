// @vitest-environment node
// The SQL Editor scripts on a database that already holds data, and run twice (re-runnable).
import { describe, expect, it } from "vitest";
import { applySqlEditorFile, createDb, seed } from "./db";

describe("01_zones_sans_tournees.sql sur une base existante", () => {
  it("supprime les tournées planifiées vides, garde celles qui ont un historique, et se relance", async () => {
    const db = await createDb({ steps: false });
    const f = await seed(db);
    const tournee = async (pdvs: string[]) =>
      (
        await db.as<{ id: string }>(
          f.admin,
          `select public.enregistrer_tournee(null, $1, $2, 'Planifiée', $3::uuid[]) as id`,
          [f.cam1, f.liv1, `{${pdvs.join(",")}}`],
        )
      )[0]!.id;
    const vide = await tournee([f.c1]);
    const active = await tournee([f.c1]);
    // Old workflow: load truck 1, then a sale on the active tournée (old signature)
    const [bon] = await db.as<{ id: string }>(
      f.admin,
      `select id from public.creer_bon($1, $2::jsonb)`,
      [f.cam1, JSON.stringify([{ produit_id: f.p1, prevu: 10 }])],
    );
    await db.as(f.admin, `select public.approuver_chargement($1)`, [bon!.id]);
    await db.as(f.liv1, `select public.confirmer_reception($1)`, [bon!.id]);
    await db.as(f.liv1, `select public.enregistrer_vente($1, $2, $3::jsonb)`, [
      active,
      f.c1,
      JSON.stringify([{ produit_id: f.p1, qte: 2 }]),
    ]);

    await applySqlEditorFile(db, "01_zones_sans_tournees.sql");
    await applySqlEditorFile(db, "01_zones_sans_tournees.sql");

    const restantes = (await db.q<{ id: string }>(`select id from public.tournees`)).map(
      (r) => r.id,
    );
    expect(restantes).toEqual([active]);
    expect(
      await db.q(
        `select 1 from public.audit_log where action = 'suppression_tournee_planifiee' and record_id = $1`,
        [vide],
      ),
    ).toHaveLength(1);
    // The open (former) tournée becomes the driver's cash day: the next sale lands on it
    await db.as(f.liv1, `select public.enregistrer_vente($1, $2::jsonb)`, [
      f.c2,
      JSON.stringify([{ produit_id: f.p1, qte: 1 }]),
    ]);
    const [v] = await db.q<{ tournee_id: string }>(
      `select tournee_id from public.ventes where pdv_id = $1`,
      [f.c2],
    );
    expect(v!.tournee_id).toBe(active);
    // Only the new signatures remain
    const sigs = await db.q<{ s: string }>(
      `select p.oid::regprocedure::text as s from pg_proc p
        where p.proname in ('enregistrer_vente', 'enregistrer_paiement') order by 1`,
    );
    expect(sigs.map((r) => r.s)).toEqual([
      "enregistrer_paiement(uuid,numeric,text)",
      "enregistrer_vente(uuid,jsonb,numeric,uuid)",
    ]);
  }, 60_000);

  it("le nettoyage e2e fonctionne sans tournee_pdv et retire les zones de test", async () => {
    const db = await createDb();
    await db.q(`insert into public.zones (nom) values ('TEST zone'), ('Monastir')`);
    await db.q(`select public._e2e_cleanup(false)`);
    expect((await db.q<{ nom: string }>(`select nom from public.zones`)).map((z) => z.nom)).toEqual(
      ["Monastir"],
    );
  }, 60_000);
});
