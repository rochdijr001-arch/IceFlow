import { expect, test } from "@playwright/test";
import {
  ADMIN,
  acc,
  clientAs,
  money,
  db,
  expectAudit,
  idOf,
  login,
  nowIso,
  one,
  solde,
  stockQte,
  userId,
} from "./helpers.ts";

const A = "TEST Glaçons 2 kg"; // 150 DA
const B = "TEST Glace vanille"; // 1800 DA

test.describe.serial("Livreur : zone, vente, dette, clôture de caisse → validation admin", () => {
  let pA: string,
    pB: string,
    cam1: string,
    cam2: string,
    client1: string,
    client2: string,
    client3: string;
  let liv1: string, zoneA: string, zoneB: string;
  let journee1 = ""; // driver 1's cash day, opened by the server at the first sale

  test.beforeAll(async () => {
    [pA, pB, cam1, cam2] = await Promise.all([
      idOf("produits", A),
      idOf("produits", B),
      idOf("camions", "TEST Camion 1"),
      idOf("camions", "TEST Camion 2"),
    ]);
    [client1, client2, client3] = (await Promise.all(
      ["TEST Client 1", "TEST Client 2", "TEST Client 3"].map((n) => idOf("points_de_vente", n)),
    )) as [string, string, string];
    liv1 = await userId(acc("livreur1").email);

    // Zones (set up directly, the admin UI is covered in 02): A → clients 1+2, B → client 3
    const zone = async (nom: string, pdvs: string[]) => {
      const z = await one<{ id: string }>(db.from("zones").insert({ nom }).select("id").single());
      await one(db.from("points_de_vente").update({ zone_id: z.id }).in("id", pdvs).select("id"));
      return z.id;
    };
    zoneA = await zone("TEST Zone A", [client1, client2]);
    zoneB = await zone("TEST Zone B", [client3]);

    // Load truck 1 from the dépôt through the stock function (traced movements)
    for (const [p, q] of [
      [pA, 40],
      [pB, 6],
    ] as const) {
      for (const [camion, delta] of [
        [null, -q],
        [cam1, q],
      ] as const) {
        const { error } = await db.rpc("_mouvement_stock", {
          p_type: "chargement",
          p_produit_id: p,
          p_camion_id: camion,
          p_delta: delta,
          p_motif: "E2E",
          p_reference: "E2E",
        });
        if (error) throw new Error(error.message);
      }
    }
  });

  test("le livreur choisit une zone : seuls les clients de cette zone s'affichent", async ({
    page,
  }) => {
    await login(page, acc("livreur1"), "/livreur");
    const zones = page.getByRole("radiogroup", { name: "Zone" });
    await zones.getByRole("radio", { name: "TEST Zone A" }).click();
    await expect(page.getByText("TEST Client 1")).toBeVisible();
    await expect(page.getByText("TEST Client 2")).toBeVisible();
    await expect(page.getByText("TEST Client 3")).toHaveCount(0);
    // The zone can change at any time
    await zones.getByRole("radio", { name: "TEST Zone B" }).click();
    await expect(page.getByText("TEST Client 3")).toBeVisible();
    await expect(page.getByText("TEST Client 1")).toHaveCount(0);
    // Kept on the phone: still zone B after a reload
    await page.reload();
    await expect(
      page.getByRole("radiogroup", { name: "Zone" }).getByRole("radio", { name: "TEST Zone B" }),
    ).toHaveAttribute("aria-checked", "true");
    await page.getByRole("link", { name: "Mon camion" }).click();
    await expect(page.getByText("TEST Camion 1")).toBeVisible();
  });

  test("RLS : le livreur lit les clients et les zones, son camion, rien d'autre", async () => {
    const c = await clientAs(acc("livreur1"));
    const camions = await one<{ id: string }[]>(c.from("camions").select("id"));
    expect(camions.map((x) => x.id)).toEqual([cam1]);
    const pdvs = await one<{ id: string }[]>(c.from("points_de_vente").select("id"));
    expect(pdvs.map((x) => x.id)).toEqual(expect.arrayContaining([client1, client2, client3]));
    const zones = await one<{ id: string }[]>(c.from("zones").select("id"));
    expect(zones.map((x) => x.id)).toEqual(expect.arrayContaining([zoneA, zoneB]));
    expect(await one<unknown[]>(c.from("stock").select("id").is("camion_id", null))).toHaveLength(
      0,
    );
    expect(await one<unknown[]>(c.from("stock").select("id").eq("camion_id", cam2))).toHaveLength(
      0,
    );
    expect(await one<unknown[]>(c.from("audit_log").select("id"))).toHaveLength(0);
    expect(await one<unknown[]>(c.from("depenses").select("id"))).toHaveLength(0);
    // No direct writes: zones and cash days only change through the admin / the RPCs
    expect((await c.from("zones").insert({ nom: "E2E interdit" })).error?.message).toMatch(
      /row-level security/,
    );
    expect(
      (await c.from("tournees").insert({ camion_id: cam1, livreur_id: liv1 })).error?.message,
    ).toMatch(/row-level security/);
    // Another driver's cash day is not readable
    const autre = await clientAs(acc("livreur2"));
    expect(
      await one<unknown[]>(autre.from("tournees").select("id").eq("livreur_id", liv1)),
    ).toHaveLength(0);
  });

  test("vente avec paiement partiel : stock camion en baisse, solde client en hausse", async ({
    page,
  }) => {
    const since = nowIso();
    const camA = await stockQte(pA, cam1),
      camB = await stockQte(pB, cam1),
      solde1 = await solde(client1);
    await login(page, acc("livreur1"), "/livreur");
    // From the client list: the sale opens with this client already chosen
    await page.getByRole("link", { name: /TEST Client 1/ }).click();
    await expect(page).toHaveURL(/\/livreur\/vente\?pdv=/);
    // On-screen keypad: more than the truck holds is blocked, then 3 × A and 1 × B
    const produits = page.getByRole("group", { name: "Produits" });
    const pave = page.getByRole("group", { name: "Pavé numérique" });
    const touche = (name: string) => pave.getByRole("button", { name, exact: true });
    await produits.getByRole("button", { name: A }).click();
    for (let i = 0; i < 4; i++) await touche("9").click();
    await expect(pave.getByRole("alert")).toContainText("Stock insuffisant");
    await expect(touche("Ajouter")).toBeDisabled();
    await touche("Tout effacer").click();
    await touche("3").click();
    await touche("Ajouter").click();
    await produits.getByRole("button", { name: B }).click();
    await touche("1").click();
    await touche("Ajouter").click();
    const total = 3 * 150 + 1800; // 2250
    await expect(page.getByTestId("total")).toHaveText(money(total));
    await page.getByLabel("Montant encaissé (DT)").fill("1000");
    await expect(page.getByText("Reste à crédit")).toContainText(money(total - 1000));
    await page.getByRole("button", { name: "Valider la vente" }).click();

    const recu = page.getByRole("dialog");
    await expect(recu).toContainText("Reçu de vente");
    await expect(recu).toContainText("TEST Client 1");
    await expect(recu.getByText("À crédit").locator("..")).toContainText(money(1250));
    await recu.getByRole("button", { name: "Fermer" }).click();

    expect(await stockQte(pA, cam1)).toBe(camA - 3);
    expect(await stockQte(pB, cam1)).toBe(camB - 1);
    expect(await solde(client1)).toBe(solde1 + 1250);
    const vente = await one<{ id: string; total: number; encaisse: number; tournee_id: string }>(
      db
        .from("ventes")
        .select("id, total, encaisse, tournee_id")
        .eq("livreur_id", liv1)
        .gte("created_at", since)
        .single(),
    );
    journee1 = vente.tournee_id; // the cash day the server opened for this first sale
    expect(Number(vente.total)).toBe(2250);
    expect(Number(vente.encaisse)).toBe(1000);
    const paiements = await one<{ montant: number }[]>(
      db.from("paiements").select("montant").eq("vente_id", vente.id),
    );
    expect(paiements.map((p) => Number(p.montant))).toEqual([1000]);
    await expectAudit("enregistrer_vente", since, vente.id);
    expect(
      (
        await one<{ statut: string }>(
          db.from("tournees").select("statut, camion_id").eq("id", journee1).single(),
        )
      ).statut,
    ).toBe("En cours");
  });

  test("encaissement d'une ancienne dette sans vente", async ({ page }) => {
    const since = nowIso();
    const solde2 = await solde(client2);
    expect(solde2).toBe(5000);
    await login(page, acc("livreur1"), "/livreur");
    // Vente tab = client list; the client is chosen there, then products / cash
    await page.getByRole("link", { name: /TEST Client 2/ }).click();
    await expect(page.getByTestId("client")).toHaveText("TEST Client 2");
    await page.getByLabel("Montant encaissé (DT)").fill("2000");
    await page.getByRole("button", { name: "Encaisser la dette" }).click();
    const recu = page.getByRole("dialog");
    await expect(recu).toContainText("Reçu d'encaissement");
    await expect(recu).toContainText("TEST Client 2");
    await recu.getByRole("button", { name: "Fermer" }).click();

    expect(await solde(client2)).toBe(3000);
    const p = await one<{ montant: number; vente_id: string | null }[]>(
      db
        .from("paiements")
        .select("montant, vente_id")
        .eq("pdv_id", client2)
        .eq("tournee_id", journee1),
    );
    expect(p).toHaveLength(1);
    expect(Number(p[0]!.montant)).toBe(2000);
    expect(p[0]!.vente_id).toBeNull();
    await expectAudit("enregistrer_paiement", since, client2);
  });

  test("clôture avec écart de caisse justifié", async ({ page }) => {
    const since = nowIso();
    await login(page, acc("livreur1"), "/livreur");
    await page.getByRole("link", { name: "Clôturer", exact: true }).click();
    // Expected cash = sale cash (1000) + collected debt (2000)
    await expect(page.getByText("Caisse à remettre").locator("..")).toContainText(money(3000));
    await expect(page.getByText("Dont dettes encaissées")).toContainText(money(2000));
    await page.getByLabel("Montant remis (DT)").fill("2500");
    await page.getByRole("button", { name: "Clôturer la caisse" }).click();
    await expect(page.getByText("Justifiez l'écart de caisse")).toBeVisible(); // required
    await page.getByLabel(/justification obligatoire/).fill("Erreur de rendu de monnaie");
    await page.getByRole("button", { name: "Clôturer la caisse" }).click();
    await expect(page.getByRole("button", { name: "Caisse clôturée" })).toBeDisabled();

    const c = await one<{
      id: string;
      attendu: number;
      remis: number;
      ecart: number;
      statut: string;
      justification: string;
    }>(
      db
        .from("clotures")
        .select("id, attendu, remis, ecart, statut, justification")
        .eq("tournee_id", journee1)
        .single(),
    );
    expect([Number(c.attendu), Number(c.remis), Number(c.ecart), c.statut]).toEqual([
      3000,
      2500,
      -500,
      "Écart",
    ]);
    expect(c.justification).toBe("Erreur de rendu de monnaie");
    expect(
      (
        await one<{ statut: string }>(
          db.from("tournees").select("statut").eq("id", journee1).single(),
        )
      ).statut,
    ).toBe("Terminée");
    await expectAudit("cloturer_tournee", since, journee1);
    // The next sale will open a new cash day: nothing stays open now
    expect(
      await one<unknown[]>(
        db.from("tournees").select("id").eq("livreur_id", liv1).neq("statut", "Terminée"),
      ),
    ).toHaveLength(0);
  });

  test("l'admin valide la clôture, l'écart reste enregistré", async ({ page }) => {
    const since = nowIso();
    await login(page, ADMIN, "/admin");
    await page.getByRole("link", { name: "Clôtures" }).click();
    const r = page.getByTestId("cloture-TEST Livreur 1");
    await expect(r).toContainText(money(-500));
    await expect(r).toContainText("Erreur de rendu de monnaie");
    await r.getByLabel("Commentaire TEST Livreur 1").fill("Écart accepté");
    await r.getByRole("button", { name: "Valider" }).click();
    await expect(r).toContainText("Validée");
    await expect(r).toContainText("Admin : Écart accepté");

    const c = await one<{ id: string; statut: string; ecart: number; valide_par: string }>(
      db
        .from("clotures")
        .select("id, statut, ecart, valide_par")
        .eq("tournee_id", journee1)
        .single(),
    );
    expect(c.statut).toBe("Validée");
    expect(Number(c.ecart)).toBe(-500);
    expect(c.valide_par).toBe(await userId(ADMIN.email));
    await expectAudit("valider_cloture", since, c.id);
  });
});
