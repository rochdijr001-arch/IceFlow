// @vitest-environment node
// Discount per sale: % or fixed amount, computed by the server, capped by the admin setting.
import { beforeAll, describe, expect, it } from "vitest";
import { applySqlEditorFile, createDb, seed, type TestDb } from "./db";

let db: TestDb;
let f: Awaited<ReturnType<typeof seed>>;

type R = {
  id: string;
  total: string;
  total_brut: string;
  remise_montant: string;
  remise_type: string | null;
  remise_valeur: string | null;
  encaisse: string;
  rejeu: boolean;
};

/** 10 × Glaçons 2 kg = 15,000 DT gross. */
const vendre = (
  type: string | null,
  valeur: number | null,
  opts: { id?: string; encaisse?: number } = {},
) =>
  db.as<{ r: R }>(f.liv1, `select public.enregistrer_vente($1, $2::jsonb, $3, $4, $5, $6) as r`, [
    f.c1,
    JSON.stringify([{ produit_id: f.p1, qte: 10 }]),
    opts.encaisse ?? null,
    opts.id ?? null,
    type,
    valeur,
  ]);

const ligne = async (id: string) =>
  (
    await db.q<{
      total: string;
      total_brut: string;
      remise_montant: string;
      remise_type: string | null;
      remise_valeur: string | null;
    }>(
      `select total, total_brut, remise_montant, remise_type, remise_valeur from public.ventes where id = $1`,
      [id],
    )
  )[0]!;

const solde = async () =>
  Number(
    (
      await db.q<{ solde: string }>(`select solde from public.points_de_vente where id = $1`, [
        f.c1,
      ])
    )[0]!.solde,
  );

beforeAll(async () => {
  db = await createDb();
  f = await seed(db);
  const [bon] = await db.as<{ id: string }>(
    f.admin,
    `select id from public.creer_bon($1, $2::jsonb)`,
    [f.cam1, JSON.stringify([{ produit_id: f.p1, prevu: 80 }])],
  );
  await db.as(f.admin, `select public.approuver_chargement($1)`, [bon!.id]);
  await db.as(f.liv1, `select public.confirmer_reception($1)`, [bon!.id]);
}, 60_000);

describe("remise par vente", () => {
  it("plafond par défaut : 20 %, lisible par le livreur", async () => {
    expect(await db.as(f.liv1, `select remise_max_pct from public.parametres`)).toEqual([
      { remise_max_pct: "20.00" },
    ]);
  });

  it("remise en % : montant arrondi au millime, total net calculé par le serveur", async () => {
    const [{ r }] = (await vendre("pourcentage", 12.5)) as [{ r: R }];
    expect(Number(r.total_brut)).toBe(15);
    expect(Number(r.remise_montant)).toBe(1.875); // 15 × 12,5 %
    expect(Number(r.total)).toBe(13.125);
    expect(Number(r.encaisse)).toBe(13.125); // default cash = net total
    expect(await ligne(r.id)).toEqual({
      total: "13.125",
      total_brut: "15.000",
      remise_montant: "1.875",
      remise_type: "pourcentage",
      remise_valeur: "12.500",
    });
  });

  it("remise en montant fixe ; le solde client suit le total net", async () => {
    const avant = await solde();
    const [{ r }] = (await vendre("montant", 2.5, { encaisse: 10 })) as [{ r: R }];
    expect(await ligne(r.id)).toMatchObject({ total: "12.500", remise_montant: "2.500" });
    expect(await solde()).toBe(avant + 2.5); // 12,500 net − 10 cash
  });

  it("sans remise (ou remise 0) : rien ne change", async () => {
    const [{ r: a }] = (await vendre(null, null)) as [{ r: R }];
    const [{ r: b }] = (await vendre("pourcentage", 0)) as [{ r: R }];
    for (const r of [a, b])
      expect(await ligne(r.id)).toEqual({
        total: "15.000",
        total_brut: "15.000",
        remise_montant: "0.000",
        remise_type: null,
        remise_valeur: null,
      });
  });

  it("refusée au-delà du plafond, en % comme en montant, sans rien enregistrer", async () => {
    const [{ n: avant }] = (await db.q<{ n: number }>(
      `select count(*)::int as n from public.ventes`,
    )) as [{ n: number }];
    const err = (type: string, v: number) =>
      db.errorOf(
        f.liv1,
        `select public.enregistrer_vente('${f.c1}', '[{"produit_id":"${f.p1}","qte":10}]'::jsonb, null, null, '${type}', ${v})`,
      );
    expect(await err("pourcentage", 20.001)).toMatch(/dépasse le plafond autorisé de 20 %/);
    expect(await err("montant", 3.001)).toMatch(/dépasse le plafond autorisé de 20 %/); // > 20 % of 15
    expect(await err("montant", 16)).toMatch(/dépasse le total de la vente/);
    expect(await err("pourcentage", 101)).toMatch(/Remise invalide/);
    expect(await err("pourcentage", -1)).toMatch(/Remise invalide/);
    expect(await err("cadeau", 1)).toMatch(/Type de remise invalide/);
    const [{ n: apres }] = (await db.q<{ n: number }>(
      `select count(*)::int as n from public.ventes`,
    )) as [{ n: number }];
    expect(apres).toBe(avant);
    // Exactly at the cap is allowed
    await vendre("montant", 3);
  });

  it("l'admin règle le plafond ; le livreur ne peut pas le modifier", async () => {
    expect(
      await db.as(f.liv1, `update public.parametres set remise_max_pct = 90 returning id`),
    ).toHaveLength(0);
    await db.as(f.admin, `update public.parametres set remise_max_pct = 5`);
    const [p] = await db.q<{ updated_by: string }>(`select updated_by from public.parametres`);
    expect(p!.updated_by).toBe(f.admin);
    expect(
      await db.errorOf(
        f.liv1,
        `select public.enregistrer_vente('${f.c1}', '[{"produit_id":"${f.p1}","qte":10}]'::jsonb, null, null, 'pourcentage', 6)`,
      ),
    ).toMatch(/plafond autorisé de 5 %/);
    expect(await db.errorOf(f.admin, `update public.parametres set remise_max_pct = 101`)).toMatch(
      /check constraint/,
    );
    expect(await db.errorOf(f.admin, `insert into public.parametres (id) values (true)`)).toMatch(
      /row-level security/,
    );
    await db.as(f.admin, `update public.parametres set remise_max_pct = 20`);
  });

  it("rejeu idempotent : la remise d'origine est renvoyée", async () => {
    const id = crypto.randomUUID();
    await vendre("pourcentage", 10, { id });
    const [{ r }] = (await vendre("pourcentage", 20, { id })) as [{ r: R }];
    expect(r.rejeu).toBe(true);
    expect(Number(r.remise_montant)).toBe(1.5);
  });

  it("la remise est journalisée", async () => {
    const [a] = await db.q<{
      d: { remise_type: string; remise_montant: number; total_brut: number };
    }>(
      `select details as d from public.audit_log where action = 'enregistrer_vente'
        and details ->> 'remise_type' = 'pourcentage' order by id limit 1`,
    );
    expect(a!.d).toMatchObject({
      remise_type: "pourcentage",
      remise_montant: 1.875,
      total_brut: 15,
    });
  });

  it("la contrainte refuse une remise incohérente, même en SQL direct", async () => {
    await db.exec(`alter table public.ventes disable trigger immuable`);
    try {
      expect(
        await db.errorOf(
          "owner",
          `update public.ventes set remise_montant = 1 where remise_type is null`,
        ),
      ).toMatch(/ventes_remise_coherente/);
    } finally {
      await db.exec(`alter table public.ventes enable trigger immuable`);
    }
  });

  it("le script se relance sans erreur", async () => {
    await applySqlEditorFile(db, "02_remise_vente.sql");
    expect(await db.q(`select 1 from public.parametres`)).toHaveLength(1);
  });
});
