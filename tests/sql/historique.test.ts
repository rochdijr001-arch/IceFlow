// Étape 5 : rechercher_ventes (historique admin, filtres, jours de Tunis).
import { beforeAll, describe, expect, it } from "vitest";
import { applySqlEditorFile, createDb, seed, type TestDb } from "./db";

let db: TestDb;
let f: Awaited<ReturnType<typeof seed>>;
let zoneA: string;
const ids: Record<string, string> = {};

type Ligne = {
  numero: number;
  livreur_nom: string;
  camion_nom: string;
  pdv_nom: string;
  zone_nom: string | null;
  total_brut: string;
  remise_montant: string;
  total: string;
  encaisse: string;
  credit: string;
};

const vendre = async (uid: string, pdv: string, qte: number, encaisse: number, remise?: number) => {
  const [r] = await db.as<{ v: { id: string } }>(
    uid,
    `select public.enregistrer_vente($1, $2::jsonb, $3, null, $4, $5) as v`,
    [
      pdv,
      JSON.stringify([{ produit_id: f.p1, qte }]),
      encaisse,
      remise ? "pourcentage" : null,
      remise ?? null,
    ],
  );
  return r!.v.id;
};

/** Moves a sale to a given instant (owner, immutability trigger off). */
const dater = async (id: string, ts: string) => {
  await db.exec(`alter table public.ventes disable trigger immuable`);
  await db.q(`update public.ventes set created_at = $2 where id = $1`, [id, ts]);
  await db.exec(`alter table public.ventes enable trigger immuable`);
};

const chercher = (uid: string, args: unknown[]) =>
  db.as<Ligne>(
    uid,
    `select numero, livreur_nom, camion_nom, pdv_nom, zone_nom, total_brut::text, remise_montant::text,
            total::text, encaisse::text, credit::text
       from public.rechercher_ventes($1, $2, $3, $4, $5, $6)`,
    args,
  );

beforeAll(async () => {
  db = await createDb();
  f = await seed(db);
  const [z] = await db.q<{ id: string }>(
    `insert into public.zones (nom) values ('Monastir') returning id`,
  );
  zoneA = z!.id;
  await db.q(`update public.points_de_vente set zone_id = $1 where id = $2`, [zoneA, f.c1]);
  await db.exec(`
    select set_config('iceflow.in_rpc', 'on', false);
    select public._mouvement_stock('chargement', '${f.p1}', '${f.cam1}', 20, 'T', 'T');
    select public._mouvement_stock('chargement', '${f.p1}', '${f.cam2}', 20, 'T', 'T');
    select set_config('iceflow.in_rpc', 'off', false);
  `);
  // p1 = 1,500 DT
  ids.a = await vendre(f.liv1, f.c1, 2, 3); // 3,000 cash, client in Monastir
  ids.b = await vendre(f.liv1, f.c2, 4, 1, 10); // 6,000 − 10 % = 5,400, 1 cash
  ids.c = await vendre(f.liv2, f.c1, 1, 1.5);
  await dater(ids.a, "2026-12-09 10:00:00+00");
  await dater(ids.b, "2026-12-09 23:30:00+00"); // 10/12 00:30 in Tunis
  await dater(ids.c, "2026-12-10 12:00:00+00");
});

describe("rechercher_ventes", () => {
  it("période en jours de Tunis : 23:30 UTC compte pour le lendemain", async () => {
    const j9 = await chercher(f.admin, ["2026-12-09", "2026-12-09", null, null, null, null]);
    expect(j9.map((r) => r.pdv_nom)).toEqual(["Client 1"]);
    const j10 = await chercher(f.admin, ["2026-12-10", "2026-12-10", null, null, null, null]);
    expect(j10).toHaveLength(2);
  });

  it("noms, remise, crédit ; plus récentes d'abord", async () => {
    const rows = await chercher(f.admin, ["2026-12-01", "2026-12-31", null, null, null, null]);
    expect(rows.map((r) => r.pdv_nom)).toEqual(["Client 1", "Client 2", "Client 1"]);
    const b = rows[1]!;
    expect(b).toMatchObject({
      livreur_nom: "Livreur Un",
      camion_nom: "Camion 1",
      zone_nom: null,
      total_brut: "6.000",
      remise_montant: "0.600",
      total: "5.400",
      encaisse: "1.000",
      credit: "4.400",
    });
  });

  it("filtres livreur, camion, client, zone", async () => {
    const tout = ["2026-12-01", "2026-12-31"];
    expect(await chercher(f.admin, [...tout, f.liv2, null, null, null])).toHaveLength(1);
    expect(await chercher(f.admin, [...tout, null, f.cam1, null, null])).toHaveLength(2);
    expect(await chercher(f.admin, [...tout, null, null, f.c2, null])).toHaveLength(1);
    const z = await chercher(f.admin, [...tout, null, null, null, zoneA]);
    expect(z.map((r) => r.zone_nom)).toEqual(["Monastir", "Monastir"]);
    expect(await chercher(f.admin, [...tout, f.liv2, null, f.c2, null])).toHaveLength(0);
  });

  it("réservé à l'administrateur ; période invalide refusée", async () => {
    const args = ["2026-12-01", "2026-12-31", null, null, null, null];
    expect(
      await db.errorOf(f.liv1, `select * from public.rechercher_ventes($1,$2,$3,$4,$5,$6)`, args),
    ).toBe("Accès refusé");
    expect(
      await db.errorOf(null, `select * from public.rechercher_ventes($1,$2,$3,$4,$5,$6)`, args),
    ).toMatch(/permission denied|Accès refusé/);
    expect(
      await db.errorOf(
        f.admin,
        `select * from public.rechercher_ventes('2026-12-31', '2026-12-01')`,
      ),
    ).toBe("Période invalide");
  });

  it("le script 05 se relance sans erreur", async () => {
    await applySqlEditorFile(db, "05_historique_ventes.sql");
    await applySqlEditorFile(db, "05_historique_ventes.sql");
    expect(
      await chercher(f.admin, ["2026-12-01", "2026-12-31", null, null, null, null]),
    ).toHaveLength(3);
  });
});
