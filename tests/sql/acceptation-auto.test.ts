// @vitest-environment node
// Étape 6 : acceptation automatique des chargements (réglage parametres.chargement_auto_accepte).
import { beforeAll, describe, expect, it } from "vitest";
import { applySqlEditorFile, createDb, seed, type TestDb } from "./db";

let db: TestDb;
let f: Awaited<ReturnType<typeof seed>>;

type Bon = { id: string; numero: string; statut: string; auto_confirme: boolean };

const creer = (lignes: Record<string, number>, soumettre = true) =>
  db
    .as<Bon>(
      f.admin,
      `select id, numero, statut, auto_confirme from public.creer_bon($1, $2::jsonb, current_date, null, $3)`,
      [
        f.cam1,
        JSON.stringify(
          Object.entries(lignes).map(([produit_id, prevu]) => ({ produit_id, prevu })),
        ),
        soumettre,
      ],
    )
    .then((r) => r[0]!);

const reglage = (on: boolean) =>
  db.as(
    f.admin,
    `update public.parametres set chargement_auto_accepte = $1 where id returning id`,
    [on],
  );

const audit = (action: string, id: string) =>
  db.q<{ user_id: string; details: Record<string, unknown> }>(
    `select user_id, details from public.audit_log where action = $1 and record_id = $2`,
    [action, id],
  );

beforeAll(async () => {
  db = await createDb();
  f = await seed(db);
}, 60_000);

describe("acceptation automatique du chargement", () => {
  it("désactivée par défaut : le bon attend la validation", async () => {
    const [p] = await db.q<{ v: boolean }>(
      `select chargement_auto_accepte as v from public.parametres`,
    );
    expect(p!.v).toBe(false);
    const bon = await creer({ [f.p1]: 5 });
    expect(bon).toMatchObject({ statut: "pending_admin_approval", auto_confirme: false });
    expect((await db.stock(f.p1, f.cam1)).qte).toBe(0);
    await db.as(f.admin, `select public.annuler_bon('${bon.id}')`);
  });

  it("seul l'admin change le réglage ; le changement est journalisé", async () => {
    expect(
      await db.as(
        f.liv1,
        `update public.parametres set chargement_auto_accepte = true returning id`,
      ),
    ).toHaveLength(0);
    expect(await reglage(true)).toHaveLength(1);
    const [a] = await db.q<{ n: number }>(
      `select count(*)::int as n from public.audit_log
        where table_name = 'parametres' and details::text like '%chargement_auto_accepte%'`,
    );
    expect(a!.n).toBeGreaterThan(0);
  });

  it("activée : bon confirmé immédiatement, stock dépôt → camion, journal complet", async () => {
    const depot1 = await db.stock(f.p1, null);
    const depot2 = await db.stock(f.p2, null);
    const bon = await creer({ [f.p1]: 12, [f.p2]: 3 });
    expect(bon).toMatchObject({ statut: "confirmed_by_driver", auto_confirme: true });
    expect(await db.stock(f.p1, null)).toEqual({ qte: depot1.qte - 12, reserve: depot1.reserve });
    expect(await db.stock(f.p2, null)).toEqual({ qte: depot2.qte - 3, reserve: depot2.reserve });
    expect((await db.stock(f.p1, f.cam1)).qte).toBe(12);
    expect((await db.stock(f.p2, f.cam1)).qte).toBe(3);
    const [lignes] = await db.q<{ n: number }>(
      `select count(*)::int as n from public.bon_lignes where bon_id = $1 and charge = prevu`,
      [bon.id],
    );
    expect(lignes!.n).toBe(2);

    const [auto] = await audit("acceptation_auto", bon.id);
    expect(auto!.user_id).toBe(f.admin);
    expect(auto!.details).toMatchObject({ numero: bon.numero });
    expect((auto!.details.lignes as unknown[]).length).toBe(2);
    const statuts = await db.q<{ nouveau: string }>(
      `select details->>'nouveau' as nouveau from public.audit_log
        where action = 'statut_bon' and record_id = $1 order by created_at, id`,
      [bon.id],
    );
    expect(statuts.map((s) => s.nouveau)).toEqual([
      "pending_admin_approval",
      "approved",
      "confirmed_by_driver",
    ]);
    expect(await audit("creer_bon", bon.id)).toHaveLength(1);
    expect(await audit("approuver_chargement", bon.id)).toHaveLength(1);
  });

  it("activée : un brouillon reste un brouillon, puis est accepté à la soumission", async () => {
    const bon = await creer({ [f.p1]: 2 }, false);
    expect(bon.statut).toBe("draft");
    const [s] = await db.as<Bon>(
      f.admin,
      `select id, numero, statut, auto_confirme from public.soumettre_bon('${bon.id}')`,
    );
    expect(s).toMatchObject({ statut: "confirmed_by_driver", auto_confirme: true });
  });

  it("activée : stock dépôt insuffisant → rien n'est créé ni déplacé", async () => {
    const avant = await db.q(`select count(*)::int as n from public.bons_chargement`);
    const depot = await db.stock(f.p1, null);
    const err = await db.errorOf(f.admin, `select public.creer_bon($1, $2::jsonb)`, [
      f.cam1,
      JSON.stringify([{ produit_id: f.p1, prevu: depot.qte + 1 }]),
    ]);
    expect(err).toMatch(/^Stock insuffisant/);
    expect(await db.q(`select count(*)::int as n from public.bons_chargement`)).toEqual(avant);
    expect(await db.stock(f.p1, null)).toEqual(depot);
  });

  it("le livreur ne peut pas déclencher l'acceptation automatique", async () => {
    const err = await db.errorOf(
      f.liv1,
      `select public._accepter_automatiquement(gen_random_uuid())`,
    );
    expect(err).toMatch(/permission denied/);
  });

  it("désactivée à nouveau : retour au circuit normal ; script relançable", async () => {
    await reglage(false);
    const bon = await creer({ [f.p1]: 1 });
    expect(bon.statut).toBe("pending_admin_approval");
    await applySqlEditorFile(db, "06_acceptation_auto_chargement.sql");
    await applySqlEditorFile(db, "06_acceptation_auto_chargement.sql");
    const [p] = await db.q<{ v: boolean }>(
      `select chargement_auto_accepte as v from public.parametres`,
    );
    expect(p!.v).toBe(false); // the setting survives a re-run
  });
});
