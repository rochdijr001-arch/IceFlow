// @vitest-environment node
// Sales, debts, payments, closings, purchases, truck archiving, TND precision and RLS by role.
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, seed, tournee, type TestDb } from "./db";

let db: TestDb;
let f: Awaited<ReturnType<typeof seed>>;
let t1: string; // driver 1, truck 1, clients 1 + 2

const solde = async (pdv: string) =>
  Number(
    (
      await db.q<{ solde: string }>(`select solde from public.points_de_vente where id = $1`, [pdv])
    )[0]!.solde,
  );

/** Loads truck 1 through the real workflow (admin approves, driver confirms). */
async function charger(lignes: Record<string, number>) {
  const [bon] = await db.as<{ id: string }>(
    f.admin,
    `select id from public.creer_bon($1, $2::jsonb)`,
    [
      f.cam1,
      JSON.stringify(Object.entries(lignes).map(([produit_id, prevu]) => ({ produit_id, prevu }))),
    ],
  );
  await db.as(f.admin, `select public.approuver_chargement($1)`, [bon!.id]);
  await db.as(f.liv1, `select public.confirmer_reception($1)`, [bon!.id]);
}

const vendre = (
  uid: string,
  tour: string,
  pdv: string,
  lignes: Record<string, number>,
  encaisse: number | null,
) =>
  db.as<{ r: { total: number; encaisse: number } }>(
    uid,
    `select public.enregistrer_vente($1, $2, $3::jsonb, $4) as r`,
    [
      tour,
      pdv,
      JSON.stringify(Object.entries(lignes).map(([produit_id, qte]) => ({ produit_id, qte }))),
      encaisse,
    ],
  );

beforeAll(async () => {
  db = await createDb();
  f = await seed(db);
  t1 = await tournee(db, f.admin, f.cam1, f.liv1, [f.c1, f.c2]);
  await charger({ [f.p1]: 40, [f.p2]: 20 });
}, 60_000);

describe("ventes au comptant et à crédit (TND, 3 décimales)", () => {
  it("vente comptant : stock camion baisse, solde inchangé, paiement en espèces", async () => {
    const avant = (await db.stock(f.p1, f.cam1)).qte;
    const [{ r }] = (await vendre(f.liv1, t1, f.c1, { [f.p1]: 4 }, null)) as [
      { r: { total: number; encaisse: number } },
    ];
    expect(Number(r.total)).toBe(6); // 4 × 1,500
    expect(Number(r.encaisse)).toBe(6);
    expect((await db.stock(f.p1, f.cam1)).qte).toBe(avant - 4);
    expect(await solde(f.c1)).toBe(0);
  });

  it("millimes exacts : 3 × 0,755 = 2,265 ; crédit = total − encaissé", async () => {
    await vendre(f.liv1, t1, f.c2, { [f.p2]: 3 }, 1);
    const [v] = await db.q<{ total: string; encaisse: string }>(
      `select total, encaisse from public.ventes where pdv_id = $1 order by numero desc limit 1`,
      [f.c2],
    );
    expect(v).toEqual({ total: "2.265", encaisse: "1.000" });
    expect(await solde(f.c2)).toBe(1.265);
  });

  it("refusé : client hors tournée, stock camion insuffisant, tournée d'un autre livreur", async () => {
    expect(
      await db.errorOf(
        f.liv1,
        `select public.enregistrer_vente('${t1}', '${f.c3}', '[{"produit_id":"${f.p1}","qte":1}]'::jsonb)`,
      ),
    ).toMatch(/ne fait pas partie de la tournée/);
    expect(
      await db.errorOf(
        f.liv1,
        `select public.enregistrer_vente('${t1}', '${f.c1}', '[{"produit_id":"${f.p1}","qte":9999}]'::jsonb)`,
      ),
    ).toMatch(/Stock insuffisant pour « Glaçons 2 kg » \(Camion 1\)/);
    expect(
      await db.errorOf(
        f.liv2,
        `select public.enregistrer_vente('${t1}', '${f.c1}', '[{"produit_id":"${f.p1}","qte":1}]'::jsonb)`,
      ),
    ).toMatch(/Accès refusé/);
  });
});

describe("dettes et encaissements", () => {
  it("le livreur encaisse une dette sur sa tournée ; jamais plus que la dette", async () => {
    const dette = await solde(f.c2); // 1.265
    expect(
      await db.errorOf(
        f.liv1,
        `select public.enregistrer_paiement('${f.c2}', ${dette + 0.001}, 'espèces', '${t1}')`,
      ),
    ).toMatch(/Le montant dépasse la dette du client : 1.265 DT/);
    await db.as(f.liv1, `select public.enregistrer_paiement($1, 0.265, 'espèces', $2)`, [f.c2, t1]);
    expect(await solde(f.c2)).toBe(1);
  });

  it("montant arrondi au millime ; montant nul ou négatif refusé", async () => {
    expect(await db.errorOf(f.admin, `select public.enregistrer_paiement('${f.c2}', 0)`)).toMatch(
      /Montant invalide/,
    );
    expect(await db.errorOf(f.admin, `select public.enregistrer_paiement('${f.c2}', -5)`)).toMatch(
      /Montant invalide/,
    );
    await db.as(f.admin, `select public.enregistrer_paiement($1, 0.4996)`, [f.c2]);
    expect(await solde(f.c2)).toBe(0.5);
  });

  it("le solde ne s'écrase pas depuis la fiche client", async () => {
    expect(
      await db.errorOf(f.admin, `update public.points_de_vente set solde = 0 where id = '${f.c2}'`),
    ).toMatch(/ne change que par une vente ou un encaissement/);
    // Other fields stay editable; the opening balance is allowed at creation
    await db.as(f.admin, `update public.points_de_vente set nom = 'Client 2 bis' where id = $1`, [
      f.c2,
    ]);
    const [n] = await db.as<{ solde: string }>(
      f.admin,
      `insert into public.points_de_vente (nom, solde) values ('Ouverture', 12.5) returning solde`,
    );
    expect(n!.solde).toBe("12.500");
  });
});

describe("clôture et tournées", () => {
  it("une tournée ne se termine que par la clôture de caisse", async () => {
    expect(
      await db.errorOf(
        f.admin,
        `select public.enregistrer_tournee('${t1}', '${f.cam1}', '${f.liv1}', 'Terminée', '{}')`,
      ),
    ).toMatch(/se termine par la clôture de caisse/);
    expect(
      await db.errorOf(
        f.admin,
        `update public.tournees set statut = 'Terminée' where id = '${t1}'`,
      ),
    ).toMatch(/se termine par la clôture de caisse/);
    // Started (sales recorded): truck and driver are frozen
    expect(
      await db.errorOf(
        f.admin,
        `update public.tournees set livreur_id = '${f.liv2}' where id = '${t1}'`,
      ),
    ).toMatch(/ne changent plus une fois la tournée commencée/);
  });

  it("clôture : attendu = espèces encaissées ; justification obligatoire en cas d'écart", async () => {
    const [{ cash }] = (await db.q<{ cash: string }>(
      `select sum(montant) as cash from public.paiements where tournee_id = $1 and mode = 'espèces'`,
      [t1],
    )) as [{ cash: string }];
    expect(
      await db.errorOf(f.liv1, `select public.cloturer_tournee('${t1}', ${Number(cash) - 1})`),
    ).toMatch(/une justification est obligatoire/);
    const [c] = await db.as<{ attendu: string; ecart: string; statut: string }>(
      f.liv1,
      `select attendu, ecart, statut from public.cloturer_tournee($1, $2)`,
      [t1, cash],
    );
    expect(c).toEqual({ attendu: cash, ecart: "0.000", statut: "Conforme" });
    expect(
      await db.errorOf(
        f.liv1,
        `select public.enregistrer_vente('${t1}', '${f.c1}', '[{"produit_id":"${f.p1}","qte":1}]'::jsonb)`,
      ),
    ).toMatch(/La tournée est clôturée/);
    expect(
      await db.errorOf(
        f.admin,
        `select public.enregistrer_tournee('${t1}', '${f.cam1}', '${f.liv1}', 'En cours', '{}')`,
      ),
    ).toMatch(/tournée terminée ne peut plus être modifiée/);
  });

  it("camion : archivage refusé tant qu'il reste du stock, possible après le retour au dépôt", async () => {
    expect(
      await db.errorOf(f.admin, `update public.camions set archived = true where id = '${f.cam1}'`),
    ).toMatch(/contient encore du stock/);
    const lignes = await db.q<{ produit_id: string; qte: number }>(
      `select produit_id, qte from public.stock where camion_id = $1 and qte > 0`,
      [f.cam1],
    );
    const depot = (await db.stock(f.p1, null)).qte;
    const rendu = lignes.find((l) => l.produit_id === f.p1)!.qte;
    await db.as(f.admin, `select public.enregistrer_retour($1, $2::jsonb)`, [
      f.cam1,
      JSON.stringify(lignes),
    ]);
    expect((await db.stock(f.p1, null)).qte).toBe(depot + rendu);
    await db.as(f.admin, `update public.camions set archived = true where id = $1`, [f.cam1]);
  });
});

describe("achats et dépenses", () => {
  it("un achat avec produit crédite le dépôt ; produit et quantité vont ensemble", async () => {
    const [fo] = await db.as<{ id: string }>(
      f.admin,
      `insert into public.fournisseurs (nom) values ('Usine') returning id`,
    );
    const avant = (await db.stock(f.p2, null)).qte;
    await db.as(f.admin, `select public.enregistrer_achat($1, 120.5, 'Glaces', $2, 30)`, [
      fo!.id,
      f.p2,
    ]);
    expect((await db.stock(f.p2, null)).qte).toBe(avant + 30);
    expect(
      await db.errorOf(
        f.admin,
        `select public.enregistrer_achat('${fo!.id}', 10, 'x', '${f.p2}', null)`,
      ),
    ).toMatch(/produit et une quantité positive ensemble/);
    expect(
      await db.errorOf(f.liv1, `select public.enregistrer_achat('${fo!.id}', 10, 'x')`),
    ).toMatch(/Accès refusé/);
  });

  it("les dépenses gardent les millimes et sont réservées à l'admin", async () => {
    const [d] = await db.as<{ montant: string }>(
      f.admin,
      `insert into public.depenses (libelle, montant) values ('Gasoil', 45.125) returning montant`,
    );
    expect(d!.montant).toBe("45.125");
    expect(
      await db.errorOf(f.liv1, `insert into public.depenses (libelle, montant) values ('x', 1)`),
    ).toMatch(/row-level security/);
  });
});

describe("RLS par rôle", () => {
  it("le livreur ne lit que son périmètre", async () => {
    const as = (sql: string) => db.as<{ id: string }>(f.liv2, sql);
    expect(await as(`select id from public.audit_log`)).toHaveLength(0);
    expect(await as(`select id from public.depenses`)).toHaveLength(0);
    expect(await as(`select id from public.achats`)).toHaveLength(0);
    expect(await as(`select id from public.fournisseurs`)).toHaveLength(0);
    expect(await as(`select id from public.stock where camion_id is null`)).toHaveLength(0);
    expect((await as(`select id from public.camions`)).map((c) => c.id)).toEqual([f.cam2]);
    expect((await as(`select id from public.profiles`)).map((p) => p.id)).toEqual([f.liv2]);
    expect(await as(`select id from public.ventes`)).toHaveLength(0);
  });

  it("un compte désactivé et anon ne lisent rien", async () => {
    for (const uid of [f.inactif, null])
      for (const table of ["produits", "points_de_vente", "camions", "bons_chargement", "stock"]) {
        const rows = await db.as(uid, `select 1 from public.${table}`).catch(() => []);
        expect(rows, `${uid ?? "anon"} ${table}`).toHaveLength(0);
      }
  });

  it("le livreur n'écrit rien directement", async () => {
    expect(
      await db.as(f.liv1, `update public.points_de_vente set nom = 'x' returning id`),
    ).toHaveLength(0);
    expect(
      await db.errorOf(
        f.liv1,
        `insert into public.produits (nom, categorie, prix) values ('x', 'Glaces', 1)`,
      ),
    ).toMatch(/row-level security/);
    expect(
      await db.errorOf(f.liv1, `select public.ajuster_stock('${f.p1}', 5, 'entree', 'x')`),
    ).toMatch(/Accès refusé/);
  });

  it("seuls deux rôles existent", async () => {
    const roles = await db.q<{ r: string }>(
      `select unnest(enum_range(null::public.app_role))::text as r`,
    );
    expect(roles.map((r) => r.r)).toEqual(["admin", "livreur"]);
  });
});
