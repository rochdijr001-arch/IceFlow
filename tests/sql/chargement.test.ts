// @vitest-environment node
// Loading workflow: draft → pending_admin_approval → approved → confirmed_by_driver,
// stock reservation and transfer, approval rules, RLS and the status audit trail.
import { beforeAll, describe, expect, it } from "vitest";
import { applyMigration, createDb, migrationFiles, seed, type TestDb } from "./db";

let db: TestDb;
let f: Awaited<ReturnType<typeof seed>>;

type Bon = { id: string; numero: string; statut: string };

const creer = (
  lignes: Record<string, number>,
  opts: { soumettre?: boolean; camion?: string } = {},
) =>
  db
    .as<Bon>(
      f.admin,
      `select id, numero, statut from public.creer_bon($1, $2::jsonb, current_date, null, $3)`,
      [
        opts.camion ?? f.cam1,
        JSON.stringify(
          Object.entries(lignes).map(([produit_id, prevu]) => ({ produit_id, prevu })),
        ),
        opts.soumettre ?? true,
      ],
    )
    .then((r) => r[0]!);

const rpc = (uid: string, fn: string, bonId: string, extra = "") =>
  db
    .as<Bon>(uid, `select id, numero, statut from public.${fn}('${bonId}'${extra})`)
    .then((r) => r[0]!);

const statutOf = async (id: string) =>
  (
    await db.q<{ statut: string }>(`select statut from public.bons_chargement where id = $1`, [id])
  )[0]!.statut;

beforeAll(async () => {
  db = await createDb();
  f = await seed(db);
}, 60_000);

describe("création et validation par l'admin", () => {
  it("un bon créé attend la validation : ni le dépôt ni le camion ne bougent", async () => {
    const bon = await creer({ [f.p1]: 10 });
    expect(bon.statut).toBe("pending_admin_approval");
    expect(await db.stock(f.p1, null)).toEqual({ qte: 100, reserve: 0 });
    expect((await db.stock(f.p1, f.cam1)).qte).toBe(0);
  });

  it("brouillon : invisible du livreur, puis soumis par l'admin", async () => {
    const bon = await creer({ [f.p1]: 1 }, { soumettre: false });
    expect(bon.statut).toBe("draft");
    const vus = await db.as<{ id: string }>(f.liv1, `select id from public.bons_chargement`);
    expect(vus.map((b) => b.id)).not.toContain(bon.id);
    expect((await rpc(f.admin, "soumettre_bon", bon.id)).statut).toBe("pending_admin_approval");
    const vus2 = await db.as<{ id: string }>(f.liv1, `select id from public.bons_chargement`);
    expect(vus2.map((b) => b.id)).toContain(bon.id);
  });

  it("l'approbation réserve le stock du dépôt sans le diminuer", async () => {
    const bon = await creer({ [f.p1]: 30, [f.p2]: 5 });
    const avant1 = await db.stock(f.p1, null);
    const avant2 = await db.stock(f.p2, null);
    expect((await rpc(f.admin, "approuver_chargement", bon.id)).statut).toBe("approved");
    expect(await db.stock(f.p1, null)).toEqual({ qte: avant1.qte, reserve: avant1.reserve + 30 });
    expect(await db.stock(f.p2, null)).toEqual({ qte: avant2.qte, reserve: avant2.reserve + 5 });
    expect((await db.stock(f.p1, f.cam1)).qte).toBe(0);
    // cleanup for the next tests: release the reservation
    await rpc(f.admin, "annuler_bon", bon.id);
    expect(await db.stock(f.p1, null)).toEqual(avant1);
  });

  it("refuse l'approbation si le dépôt ne couvre pas la quantité (réserves comprises)", async () => {
    const a = await creer({ [f.p1]: 70 });
    await rpc(f.admin, "approuver_chargement", a.id);
    const b = await creer({ [f.p1]: 40 }); // 100 - 70 reserved = 30 free
    const err = await db.errorOf(f.admin, `select public.approuver_chargement('${b.id}')`);
    expect(err).toMatch(
      /Stock insuffisant pour « Glaçons 2 kg » \(dépôt\) : disponible 30, demandé 40/,
    );
    expect(await statutOf(b.id)).toBe("pending_admin_approval");
    // Reserved units can't be spent by another movement either
    const perte = await db.errorOf(
      f.admin,
      `select public.ajuster_stock('${f.p1}', -31, 'perte', 'casse')`,
    );
    expect(perte).toMatch(/Stock insuffisant.*disponible 30, demandé 31/);
    await rpc(f.admin, "annuler_bon", a.id);
    await rpc(f.admin, "annuler_bon", b.id);
    expect((await db.stock(f.p1, null)).reserve).toBe(0);
  });

  it("refus : motif obligatoire, rien ne bouge, le bon ne peut plus être approuvé", async () => {
    const bon = await creer({ [f.p2]: 3 });
    expect(
      await db.errorOf(f.admin, `select public.rejeter_chargement('${bon.id}', '  ')`),
    ).toMatch(/Le motif du refus est obligatoire/);
    const r = await rpc(f.admin, "rejeter_chargement", bon.id, ", 'Camion en panne'");
    expect(r.statut).toBe("rejected");
    const [row] = await db.q<{ rejet_motif: string; rejete_par: string }>(
      `select rejet_motif, rejete_par from public.bons_chargement where id = $1`,
      [bon.id],
    );
    expect(row).toEqual({ rejet_motif: "Camion en panne", rejete_par: f.admin });
    expect(await db.errorOf(f.admin, `select public.approuver_chargement('${bon.id}')`)).toMatch(
      /est rejected : action impossible/,
    );
    expect((await db.stock(f.p2, null)).reserve).toBe(0);
  });

  it("seul l'admin crée, approuve, refuse et annule", async () => {
    const bon = await creer({ [f.p1]: 1 });
    for (const sql of [
      `select public.creer_bon('${f.cam1}', '[{"produit_id":"${f.p1}","prevu":1}]'::jsonb)`,
      `select public.approuver_chargement('${bon.id}')`,
      `select public.rejeter_chargement('${bon.id}', 'non')`,
      `select public.annuler_bon('${bon.id}')`,
      `select public.soumettre_bon('${bon.id}')`,
    ])
      expect(await db.errorOf(f.liv1, sql), sql).toMatch(/Accès refusé/);
    expect(await statutOf(bon.id)).toBe("pending_admin_approval");
  });
});

describe("confirmation par le livreur du camion", () => {
  it("le livreur ne confirme qu'un bon approuvé", async () => {
    const bon = await creer({ [f.p1]: 5 });
    expect(await db.errorOf(f.liv1, `select public.confirmer_reception('${bon.id}')`)).toMatch(
      /est pending_admin_approval : action impossible/,
    );
  });

  it("ni un autre livreur, ni l'admin, ni un compte désactivé ne confirment", async () => {
    const bon = await creer({ [f.p1]: 5 });
    await rpc(f.admin, "approuver_chargement", bon.id);
    // The admin and a disabled account are refused; another truck's driver doesn't even see it
    for (const uid of [f.admin, f.inactif])
      expect(await db.errorOf(uid, `select public.confirmer_reception('${bon.id}')`)).toMatch(
        /Accès refusé/,
      );
    expect(await db.errorOf(f.liv2, `select public.confirmer_reception('${bon.id}')`)).toBe(
      "Bon de chargement introuvable",
    );
    expect(await statutOf(bon.id)).toBe("approved");
    await rpc(f.admin, "annuler_bon", bon.id);
  });

  it("confirmation : dépôt → camion en une transaction, réserve libérée", async () => {
    const bon = await creer({ [f.p1]: 20, [f.p2]: 4 });
    await rpc(f.admin, "approuver_chargement", bon.id);
    const d1 = await db.stock(f.p1, null),
      d2 = await db.stock(f.p2, null);
    const r = await rpc(f.liv1, "confirmer_reception", bon.id);
    expect(r.statut).toBe("confirmed_by_driver");
    expect(await db.stock(f.p1, null)).toEqual({ qte: d1.qte - 20, reserve: d1.reserve - 20 });
    expect(await db.stock(f.p2, null)).toEqual({ qte: d2.qte - 4, reserve: d2.reserve - 4 });
    expect((await db.stock(f.p1, f.cam1)).qte).toBe(20);
    expect((await db.stock(f.p2, f.cam1)).qte).toBe(4);
    const mv = await db.q<{ n: number }>(
      `select count(*)::int as n from public.stock_mouvements where reference = $1`,
      [bon.numero],
    );
    expect(mv[0]!.n).toBe(4);
    expect(await db.errorOf(f.liv1, `select public.confirmer_reception('${bon.id}')`)).toMatch(
      /action impossible/,
    );
  });

  it("réception partielle : le reste reste au dépôt ; jamais plus que prévu", async () => {
    const bon = await creer({ [f.p2]: 10 });
    await rpc(f.admin, "approuver_chargement", bon.id);
    const d = await db.stock(f.p2, null),
      c = await db.stock(f.p2, f.cam1);
    const trop = await db.errorOf(
      f.liv1,
      `select public.confirmer_reception('${bon.id}', '[{"produit_id":"${f.p2}","charge":11}]'::jsonb)`,
    );
    expect(trop).toMatch(/Quantité reçue invalide pour « Glace vanille » : entre 0 et 10/);
    expect(await statutOf(bon.id)).toBe("approved"); // the failed call changed nothing
    expect(await db.stock(f.p2, null)).toEqual(d);
    await db.as(
      f.liv1,
      `select public.confirmer_reception('${bon.id}', '[{"produit_id":"${f.p2}","charge":7}]'::jsonb)`,
    );
    expect(await db.stock(f.p2, null)).toEqual({ qte: d.qte - 7, reserve: d.reserve - 10 });
    expect((await db.stock(f.p2, f.cam1)).qte).toBe(c.qte + 7);
    const [l] = await db.q<{ charge: number }>(
      `select charge from public.bon_lignes where bon_id = $1`,
      [bon.id],
    );
    expect(l!.charge).toBe(7);
  });

  it("annuler un bon approuvé libère la réserve ; un bon confirmé ne s'annule plus", async () => {
    const bon = await creer({ [f.p1]: 2 });
    await rpc(f.admin, "approuver_chargement", bon.id);
    const avant = await db.stock(f.p1, null);
    await rpc(f.admin, "annuler_bon", bon.id);
    expect((await db.stock(f.p1, null)).reserve).toBe(avant.reserve - 2);
    const conf = await creer({ [f.p1]: 1 });
    await rpc(f.admin, "approuver_chargement", conf.id);
    await rpc(f.liv1, "confirmer_reception", conf.id);
    expect(await db.errorOf(f.admin, `select public.annuler_bon('${conf.id}')`)).toMatch(
      /action impossible/,
    );
  });
});

describe("intégrité et journal", () => {
  it("chaque changement de statut est journalisé (qui, quand, ancien → nouveau)", async () => {
    const bon = await creer({ [f.p1]: 1 }, { soumettre: false });
    await rpc(f.admin, "soumettre_bon", bon.id);
    await rpc(f.admin, "approuver_chargement", bon.id);
    await rpc(f.liv1, "confirmer_reception", bon.id);
    const log = await db.q<{
      user_id: string;
      details: { ancien: string | null; nouveau: string };
      created_at: Date;
    }>(
      `select user_id, details, created_at from public.audit_log
       where action = 'statut_bon' and record_id = $1 order by id`,
      [bon.id],
    );
    expect(log.map((l) => [l.details.ancien, l.details.nouveau, l.user_id])).toEqual([
      [null, "draft", f.admin],
      ["draft", "pending_admin_approval", f.admin],
      ["pending_admin_approval", "approved", f.admin],
      ["approved", "confirmed_by_driver", f.liv1],
    ]);
    expect(log.every((l) => l.created_at instanceof Date)).toBe(true);
  });

  it("aucune écriture directe sur les bons, même pour l'admin (RLS)", async () => {
    const bon = await creer({ [f.p1]: 1 });
    const upd = await db.as(
      f.admin,
      `update public.bons_chargement set statut = 'approved' where id = $1 returning id`,
      [bon.id],
    );
    expect(upd).toHaveLength(0);
    expect(
      await db.errorOf(
        f.admin,
        `insert into public.bons_chargement (camion_id, statut) values ('${f.cam1}', 'draft')`,
      ),
    ).toMatch(/row-level security/);
    expect(
      await db.as(
        f.admin,
        `update public.bon_lignes set prevu = 999 where bon_id = $1 returning id`,
        [bon.id],
      ),
    ).toHaveLength(0);
  });

  it("la machine à états refuse les sauts de statut, même en SQL direct", async () => {
    const bon = await creer({ [f.p1]: 1 });
    expect(
      await db.errorOf(
        "owner",
        `update public.bons_chargement set statut = 'confirmed_by_driver' where id = $1`,
        [bon.id],
      ),
    ).toMatch(/Transition interdite.*pending_admin_approval.*confirmed_by_driver/);
  });

  it("le livreur ne voit que les bons de son camion", async () => {
    const autre = await creer({ [f.p1]: 1 }, { camion: f.cam2 });
    const vus = await db.as<{ id: string; camion_id: string }>(
      f.liv1,
      `select id, camion_id from public.bons_chargement`,
    );
    expect(vus.length).toBeGreaterThan(0);
    expect(vus.every((b) => b.camion_id === f.cam1)).toBe(true);
    expect(vus.map((b) => b.id)).not.toContain(autre.id);
    const vus2 = await db.as<{ id: string }>(f.liv2, `select id from public.bons_chargement`);
    expect(vus2.map((b) => b.id)).toContain(autre.id);
  });
});

describe("migration des anciens statuts", () => {
  it("À charger/Écart → en attente, Validé → confirmé, Annulé → annulé ; journalisé", async () => {
    const before = migrationFiles().filter((m) => m < "20261207090000");
    const old = await createDb({ upTo: before[before.length - 1]! });
    const g = await seed(old);
    const ids = (
      await old.q<{ id: string }>(
        `insert into public.bons_chargement (camion_id) values
           ('${g.cam1}'), ('${g.cam1}'), ('${g.cam1}'), ('${g.cam1}') returning id`,
      )
    ).map((b) => b.id);
    // Lines go in while "À charger" (old lock rule), then the old statuses are set
    await old.q(
      `insert into public.bon_lignes (bon_id, produit_id, prevu, charge) values ($1, $2, 5, 4)`,
      [ids[1], g.p1],
    );
    const anciens = ["À charger", "Écart", "Validé", "Annulé"];
    for (const [i, s] of anciens.entries())
      await old.q(`update public.bons_chargement set statut = $1 where id = $2`, [s, ids[i]]);
    const bons = ids.map((id, i) => ({ id, statut: anciens[i]! }));
    await applyMigration(old, "20261207090000_workflow_chargement.sql");
    await applyMigration(old, "20261207100000_corrections_audit.sql");
    const after = await old.q<{ id: string; statut: string }>(
      `select id, statut from public.bons_chargement`,
    );
    const map = Object.fromEntries(after.map((b) => [b.id, b.statut]));
    expect(bons.map((b) => [b.statut, map[b.id]])).toEqual([
      ["À charger", "pending_admin_approval"],
      ["Écart", "pending_admin_approval"],
      ["Validé", "confirmed_by_driver"],
      ["Annulé", "cancelled"],
    ]);
    const [l] = await old.q<{ charge: number | null }>(
      `select charge from public.bon_lignes where bon_id = $1`,
      [bons[1]!.id],
    );
    expect(l!.charge).toBeNull();
    const n = await old.q<{ n: number }>(
      `select count(*)::int as n from public.audit_log where action = 'statut_bon' and details->>'migration' = 'true'`,
    );
    expect(n[0]!.n).toBe(4);
  }, 60_000);
});
