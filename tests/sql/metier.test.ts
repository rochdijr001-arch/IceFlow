// @vitest-environment node
// Sales, debts, payments, cash days and closings, zones, purchases, truck archiving,
// TND precision and RLS by role.
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, journeeOuverte, seed, type TestDb } from "./db";

let db: TestDb;
let f: Awaited<ReturnType<typeof seed>>;
let t1: string; // driver 1's cash day, opened by the first sale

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
  pdv: string,
  lignes: Record<string, number>,
  encaisse: number | null,
) =>
  db.as<{ r: { total: number; encaisse: number } }>(
    uid,
    `select public.enregistrer_vente($1, $2::jsonb, $3) as r`,
    [
      pdv,
      JSON.stringify(Object.entries(lignes).map(([produit_id, qte]) => ({ produit_id, qte }))),
      encaisse,
    ],
  );

beforeAll(async () => {
  db = await createDb();
  f = await seed(db);
  await charger({ [f.p1]: 40, [f.p2]: 20 });
}, 60_000);

describe("ventes au comptant et à crédit (TND, 3 décimales)", () => {
  it("la première vente ouvre la journée de caisse du livreur (date de Tunis, son camion)", async () => {
    expect(await journeeOuverte(db, f.liv1)).toBeUndefined();
    const avant = (await db.stock(f.p1, f.cam1)).qte;
    const [{ r }] = (await vendre(f.liv1, f.c1, { [f.p1]: 4 }, null)) as [
      { r: { total: number; encaisse: number } },
    ];
    expect(Number(r.total)).toBe(6); // 4 × 1,500
    expect(Number(r.encaisse)).toBe(6);
    expect((await db.stock(f.p1, f.cam1)).qte).toBe(avant - 4);
    expect(await solde(f.c1)).toBe(0);

    const j = (await journeeOuverte(db, f.liv1))!;
    const [{ tunis }] = (await db.q<{ tunis: string }>(
      `select ((now() at time zone 'Africa/Tunis')::date)::text as tunis`,
    )) as [{ tunis: string }];
    expect(j).toMatchObject({ camion_id: f.cam1, statut: "En cours", date: tunis });
    t1 = j.id;
    const [v] = await db.q<{ tournee_id: string }>(
      `select tournee_id from public.ventes where pdv_id = $1`,
      [f.c1],
    );
    expect(v!.tournee_id).toBe(t1);
  });

  it("les ventes suivantes restent sur la même journée tant qu'elle n'est pas clôturée", async () => {
    await vendre(f.liv1, f.c3, { [f.p1]: 1 }, null);
    const [{ n }] = (await db.q<{ n: number }>(
      `select count(*)::int as n from public.tournees where livreur_id = $1`,
      [f.liv1],
    )) as [{ n: number }];
    expect(n).toBe(1);
  });

  it("millimes exacts : 3 × 0,755 = 2,265 ; crédit = total − encaissé", async () => {
    await vendre(f.liv1, f.c2, { [f.p2]: 3 }, 1);
    const [v] = await db.q<{ total: string; encaisse: string }>(
      `select total, encaisse from public.ventes where pdv_id = $1 order by numero desc limit 1`,
      [f.c2],
    );
    expect(v).toEqual({ total: "2.265", encaisse: "1.000" });
    expect(await solde(f.c2)).toBe(1.265);
  });

  it("refusé : stock camion insuffisant, client archivé, admin ou compte désactivé", async () => {
    const vente = (pdv: string, qte: number) =>
      `select public.enregistrer_vente('${pdv}', '[{"produit_id":"${f.p1}","qte":${qte}}]'::jsonb)`;
    expect(await db.errorOf(f.liv1, vente(f.c1, 9999))).toMatch(
      /Stock insuffisant pour « Glaçons 2 kg » \(Camion 1\)/,
    );
    const [arch] = await db.q<{ id: string }>(
      `insert into public.points_de_vente (nom, archived) values ('Ancien client', true) returning id`,
    );
    expect(await db.errorOf(f.liv1, vente(arch!.id, 1))).toMatch(/Point de vente introuvable/);
    expect(await db.errorOf(f.admin, vente(f.c1, 1))).toMatch(/Accès refusé/);
    expect(await db.errorOf(f.inactif, vente(f.c1, 1))).toMatch(/Accès refusé/);
  });

  it("un livreur sans camion attribué ne peut pas vendre", async () => {
    const sansCamion = await db.user("Livreur Sans Camion", "livreur");
    expect(
      await db.errorOf(
        sansCamion,
        `select public.enregistrer_vente('${f.c1}', '[{"produit_id":"${f.p1}","qte":1}]'::jsonb)`,
      ),
    ).toMatch(/Aucun camion n'est attribué à ce livreur/);
  });

  it("rejeu idempotent : le même id ne crée pas une deuxième vente", async () => {
    const id = crypto.randomUUID();
    const sql = `select public.enregistrer_vente('${f.c1}', '[{"produit_id":"${f.p1}","qte":1}]'::jsonb, null, '${id}') as r`;
    const [a] = await db.as<{ r: { rejeu: boolean } }>(f.liv1, sql);
    const [b] = await db.as<{ r: { rejeu: boolean } }>(f.liv1, sql);
    expect([a!.r.rejeu, b!.r.rejeu]).toEqual([false, true]);
    expect(await db.q(`select 1 from public.ventes where id = $1`, [id])).toHaveLength(1);
  });
});

describe("dettes et encaissements", () => {
  it("le livreur encaisse une dette sur sa journée ; jamais plus que la dette", async () => {
    const dette = await solde(f.c2); // 1.265
    expect(
      await db.errorOf(f.liv1, `select public.enregistrer_paiement('${f.c2}', ${dette + 0.001})`),
    ).toMatch(/Le montant dépasse la dette du client : 1.265 DT/);
    await db.as(f.liv1, `select public.enregistrer_paiement($1, 0.265)`, [f.c2]);
    expect(await solde(f.c2)).toBe(1);
    const [p] = await db.q<{ tournee_id: string }>(
      `select tournee_id from public.paiements where pdv_id = $1 and vente_id is null`,
      [f.c2],
    );
    expect(p!.tournee_id).toBe(t1);
  });

  it("l'encaissement par l'admin n'entre dans aucune caisse livreur", async () => {
    await db.as(f.admin, `select public.enregistrer_paiement($1, 0.1)`, [f.c2]);
    const [p] = await db.q<{ tournee_id: string | null }>(
      `select tournee_id from public.paiements where encaisse_par = $1 order by created_at desc limit 1`,
      [f.admin],
    );
    expect(p!.tournee_id).toBeNull();
  });

  it("montant arrondi au millime ; montant nul ou négatif refusé", async () => {
    expect(await db.errorOf(f.admin, `select public.enregistrer_paiement('${f.c2}', 0)`)).toMatch(
      /Montant invalide/,
    );
    expect(await db.errorOf(f.admin, `select public.enregistrer_paiement('${f.c2}', -5)`)).toMatch(
      /Montant invalide/,
    );
    await db.as(f.admin, `select public.enregistrer_paiement($1, 0.4996)`, [f.c2]); // 0,500
    expect(await solde(f.c2)).toBe(0.4); // 0,900 − 0,500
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

describe("journée de caisse et clôture", () => {
  it("les journées ne s'écrivent que par les RPC (plus de tournées planifiées)", async () => {
    expect(
      await db.as(
        f.admin,
        `update public.tournees set statut = 'Terminée' where id = '${t1}' returning id`,
      ),
    ).toHaveLength(0);
    expect(
      await db.errorOf(
        f.admin,
        `insert into public.tournees (camion_id, livreur_id) values ('${f.cam1}', '${f.liv1}')`,
      ),
    ).toMatch(/row-level security/);
    expect(
      await db.q(`select 1 from pg_proc where proname in ('enregistrer_tournee', 'my_pdv_ids')`),
    ).toHaveLength(0);
    expect(await db.q(`select to_regclass('public.tournee_pdv') as t`)).toEqual([{ t: null }]);
  });

  it("clôture : attendu = espèces encaissées ; justification obligatoire en cas d'écart", async () => {
    const [{ cash }] = (await db.q<{ cash: string }>(
      `select sum(montant) as cash from public.paiements where tournee_id = $1 and mode = 'espèces'`,
      [t1],
    )) as [{ cash: string }];
    expect(await db.errorOf(f.liv1, `select public.cloturer_journee(${Number(cash) - 1})`)).toMatch(
      /une justification est obligatoire/,
    );
    expect(await db.errorOf(f.liv2, `select public.cloturer_journee(0)`)).toMatch(
      /Aucune caisse ouverte/,
    );
    const [c] = await db.as<{ attendu: string; ecart: string; statut: string; tournee_id: string }>(
      f.liv1,
      `select attendu, ecart, statut, tournee_id from public.cloturer_journee($1)`,
      [cash],
    );
    expect(c).toEqual({ attendu: cash, ecart: "0.000", statut: "Conforme", tournee_id: t1 });
    expect(await journeeOuverte(db, f.liv1)).toBeUndefined();
  });

  it("après la clôture, la vente suivante ouvre une nouvelle journée", async () => {
    await vendre(f.liv1, f.c1, { [f.p1]: 1 }, null);
    const j = await journeeOuverte(db, f.liv1);
    expect(j?.id).toBeDefined();
    expect(j!.id).not.toBe(t1);
    const [{ cash }] = (await db.q<{ cash: string }>(
      `select sum(montant) as cash from public.paiements where tournee_id = $1`,
      [j!.id],
    )) as [{ cash: string }];
    await db.as(f.liv1, `select public.cloturer_journee($1)`, [cash]);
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

describe("zones", () => {
  it("l'admin gère les zones et range les clients ; le livreur les lit sans les modifier", async () => {
    const [z] = await db.as<{ id: string }>(
      f.admin,
      `insert into public.zones (nom, nom_ar) values ('Monastir', 'المنستير') returning id`,
    );
    await db.as(f.admin, `update public.points_de_vente set zone_id = $1 where id = $2`, [
      z!.id,
      f.c1,
    ]);
    expect(
      await db.as(f.liv1, `select nom, nom_ar from public.zones where id = $1`, [z!.id]),
    ).toEqual([{ nom: "Monastir", nom_ar: "المنستير" }]);
    expect(
      await db.as(f.liv1, `select id from public.points_de_vente where zone_id = $1`, [z!.id]),
    ).toEqual([{ id: f.c1 }]);
    expect(await db.errorOf(f.liv1, `insert into public.zones (nom) values ('Sousse')`)).toMatch(
      /row-level security/,
    );
    expect(await db.as(f.liv1, `update public.zones set nom = 'x' returning id`)).toHaveLength(0);
  });

  it("nom unique parmi les zones actives ; archivage refusé tant qu'un client actif y est rattaché", async () => {
    expect(
      await db.errorOf(f.admin, `insert into public.zones (nom) values (' monastir ')`),
    ).toMatch(/duplicate key|unique/);
    const [z] = await db.q<{ id: string }>(`select id from public.zones where nom = 'Monastir'`);
    expect(
      await db.errorOf(f.admin, `update public.zones set archived = true where id = '${z!.id}'`),
    ).toMatch(/Des clients sont encore rattachés à cette zone/);
    // No delete policy: nothing is deleted (archive instead); the table owner is refused too
    expect(
      await db.as(f.admin, `delete from public.zones where id = $1 returning id`, [z!.id]),
    ).toHaveLength(0);
    expect(await db.errorOf("owner", `delete from public.zones where id = '${z!.id}'`)).toMatch(
      /Suppression interdite/,
    );
  });
});

describe("RLS par rôle", () => {
  it("le livreur lit tous les clients actifs (il filtre par zone dans l'app)", async () => {
    const ids = (await db.as<{ id: string }>(f.liv2, `select id from public.points_de_vente`)).map(
      (r) => r.id,
    );
    expect(ids).toEqual(expect.arrayContaining([f.c1, f.c2, f.c3]));
  });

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
      for (const table of [
        "produits",
        "points_de_vente",
        "zones",
        "camions",
        "bons_chargement",
        "stock",
      ]) {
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
