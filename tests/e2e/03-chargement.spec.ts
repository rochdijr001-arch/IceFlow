import { expect, test, type Page } from "@playwright/test";
import {
  ADMIN,
  acc,
  clientAs,
  db,
  expectAudit,
  idOf,
  login,
  nowIso,
  one,
  pick,
  stockQte,
  stockReserve,
} from "./helpers.ts";

const A = "TEST Glaçons 2 kg";
const B = "TEST Glace vanille";

/** Admin creates a loading slip from the UI (sent for approval, or kept as a draft). */
async function creerBon(
  page: Page,
  camion: string,
  prevus: Record<string, number>,
  { brouillon = false } = {},
) {
  await page.goto("/admin/chargements");
  await page.getByRole("button", { name: "Nouveau bon" }).click();
  await pick(page, "Camion", camion);
  for (const [nom, q] of Object.entries(prevus))
    await page.getByLabel(`Prévu · ${nom}`).fill(String(q));
  const camionId = await idOf("camions", camion);
  const before = nowIso();
  if (brouillon) {
    await page.getByRole("button", { name: "Enregistrer en brouillon" }).click();
    await expect(page.getByText(/Brouillon BC-\d+ enregistré/)).toBeVisible();
  } else {
    await page.getByRole("button", { name: "Envoyer pour validation" }).click();
    await expect(page.getByText(/Bon BC-\d+ en attente de validation/)).toBeVisible();
  }
  const bon = await one<{ id: string; numero: string }>(
    db
      .from("bons_chargement")
      .select("id, numero")
      .eq("camion_id", camionId)
      .gte("created_at", before)
      .order("created_at", { ascending: false })
      .limit(1)
      .single(),
  );
  await expect(page.getByTestId(`bon-${bon.numero}`)).toContainText(
    brouillon ? "Brouillon" : "En attente de validation",
  );
  return bon;
}

/** The driver of the truck (TEST Camion N → livreurN) opens the Camion tab (loadings to receive). */
async function reception(page: Page, driver: "livreur1" | "livreur2" | "livreur3") {
  await login(page, acc(driver), "/livreur");
  await page.getByRole("link", { name: "Mon camion", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Réception du chargement" })).toBeVisible();
}

const statut = async (bonId: string) =>
  (
    await one<{ statut: string }>(
      db.from("bons_chargement").select("statut").eq("id", bonId).single(),
    )
  ).statut;

test.describe.serial("Chargement : brouillon → validation admin → réception livreur", () => {
  let pA: string, pB: string, camion1: string;

  test.beforeAll(async () => {
    pA = await idOf("produits", A);
    pB = await idOf("produits", B);
    camion1 = await idOf("camions", "TEST Camion 1");
  });

  test("en attente : aucun stock ne bouge ; l'admin accepte (réservation) ; le livreur confirme (transfert)", async ({
    page,
    browser,
  }) => {
    const since = nowIso();
    await login(page, ADMIN, "/admin");
    const depotA = await stockQte(pA, null),
      depotB = await stockQte(pB, null),
      resA = await stockReserve(pA),
      camA = await stockQte(pA, camion1),
      camB = await stockQte(pB, camion1);

    const bon = await creerBon(page, "TEST Camion 1", { [A]: 30, [B]: 5 });
    await expectAudit("creer_bon", since, bon.id);
    // Pending: nothing reserved, nothing moved
    expect(await statut(bon.id)).toBe("pending_admin_approval");
    expect(await stockQte(pA, null)).toBe(depotA);
    expect(await stockReserve(pA)).toBe(resA);
    expect(await stockQte(pA, camion1)).toBe(camA);

    // The driver sees the slip but cannot confirm it yet
    const ctx = await browser.newContext();
    const lv = await ctx.newPage();
    await reception(lv, "livreur1");
    let card = lv.getByTestId(`bon-${bon.numero}`);
    await expect(card).toContainText("En attente de validation");
    await expect(card.getByRole("button", { name: "Confirmer la réception" })).toHaveCount(0);

    // Admin approves from the "En attente de validation" list
    const pending = page.getByRole("region", { name: /En attente de validation/ });
    const adminCard = pending.getByTestId(`bon-${bon.numero}`);
    await adminCard.getByRole("button", { name: "Accepter", exact: true }).click();
    await expect(page.getByText(`Bon ${bon.numero} approuvé : stock réservé`)).toBeVisible();
    await expect(page.getByTestId(`bon-${bon.numero}`)).toContainText("Approuvé");
    expect(await statut(bon.id)).toBe("approved");
    expect(await stockQte(pA, null)).toBe(depotA); // still in the depot…
    expect(await stockReserve(pA)).toBe(resA + 30); // …but reserved
    expect(await stockQte(pA, camion1)).toBe(camA); // truck unchanged
    await expectAudit("approuver_chargement", since, bon.id);

    // Driver confirms: depot → truck in one transaction, reservation released
    await lv.reload();
    card = lv.getByTestId(`bon-${bon.numero}`);
    await expect(card).toContainText("Approuvé");
    await expect(card).toContainText("Aucun écart");
    await card.getByRole("button", { name: "Confirmer la réception" }).click();
    await expect(card).toContainText("Reçu par le livreur");
    await expect(card).toContainText("Réception confirmée : le stock du camion est à jour.");
    await ctx.close();

    expect(await statut(bon.id)).toBe("confirmed_by_driver");
    expect(await stockQte(pA, null)).toBe(depotA - 30);
    expect(await stockQte(pB, null)).toBe(depotB - 5);
    expect(await stockReserve(pA)).toBe(resA);
    expect(await stockQte(pA, camion1)).toBe(camA + 30);
    expect(await stockQte(pB, camion1)).toBe(camB + 5);
    await expectAudit("confirmer_reception", since, bon.id);

    // Every status change is in the audit log with old/new status
    const audit = await one<{ details: { ancien: string; nouveau: string } }[]>(
      db
        .from("audit_log")
        .select("details")
        .eq("action", "statut_bon")
        .eq("record_id", bon.id)
        .order("created_at"),
    );
    expect(audit.map((a) => `${a.details.ancien ?? ""}→${a.details.nouveau}`)).toEqual([
      "→pending_admin_approval",
      "pending_admin_approval→approved",
      "approved→confirmed_by_driver",
    ]);

    await page.goto("/admin/stock");
    await expect(page.getByRole("row").filter({ hasText: A })).toContainText(String(depotA - 30));
  });

  test("réception partielle : seul le reçu passe au camion, le reste retourne au stock libre", async ({
    page,
    browser,
  }) => {
    await login(page, ADMIN, "/admin");
    const bon = await creerBon(page, "TEST Camion 1", { [A]: 20 });
    await page
      .getByTestId(`bon-${bon.numero}`)
      .getByRole("button", { name: "Accepter", exact: true })
      .click();
    await expect(page.getByTestId(`bon-${bon.numero}`)).toContainText("Approuvé");
    const depotA = await stockQte(pA, null),
      resA = await stockReserve(pA),
      camA = await stockQte(pA, camion1);

    const ctx = await browser.newContext();
    const lv = await ctx.newPage();
    await reception(lv, "livreur1");
    const card = lv.getByTestId(`bon-${bon.numero}`);
    await card.getByLabel(`Reçu ${A}`).fill("18");
    await expect(card).toContainText("Écarts détectés : 1");
    await card.getByRole("button", { name: "Confirmer la réception" }).click();
    await expect(card).toContainText("Reçu par le livreur");
    await ctx.close();

    expect(await stockQte(pA, null)).toBe(depotA - 18);
    expect(await stockReserve(pA)).toBe(resA - 20);
    expect(await stockQte(pA, camion1)).toBe(camA + 18);
    const lignes = await one<{ prevu: number; charge: number }[]>(
      db.from("bon_lignes").select("prevu, charge").eq("bon_id", bon.id),
    );
    expect(lignes).toEqual([{ prevu: 20, charge: 18 }]);
  });

  test("refus : motif obligatoire, aucun stock ne bouge, le livreur voit le motif", async ({
    page,
    browser,
  }) => {
    const since = nowIso();
    await login(page, ADMIN, "/admin");
    const depotB = await stockQte(pB, null),
      resB = await stockReserve(pB);
    const bon = await creerBon(page, "TEST Camion 2", { [B]: 4 });
    const adminCard = page.getByTestId(`bon-${bon.numero}`);

    await adminCard.getByRole("button", { name: "Refuser" }).click();
    await expect(page.getByText("Indiquez le motif du refus")).toBeVisible();
    expect(await statut(bon.id)).toBe("pending_admin_approval");

    await adminCard.getByLabel(`Motif du refus ${bon.numero}`).fill("Camion en maintenance");
    await adminCard.getByRole("button", { name: "Refuser" }).click();
    await expect(page.getByTestId(`bon-${bon.numero}`)).toContainText("Refusé");
    await expect(page.getByTestId(`bon-${bon.numero}`)).toContainText(
      "Motif : Camion en maintenance",
    );
    expect(await statut(bon.id)).toBe("rejected");
    expect(await stockQte(pB, null)).toBe(depotB);
    expect(await stockReserve(pB)).toBe(resB);
    await expectAudit("statut_bon", since, bon.id);

    const ctx = await browser.newContext();
    const lv = await ctx.newPage();
    await reception(lv, "livreur2");
    const card = lv.getByTestId(`bon-${bon.numero}`);
    await expect(card).toContainText("Refusé");
    await expect(card).toContainText("Motif : Camion en maintenance");
    await expect(card.getByRole("button", { name: "Confirmer la réception" })).toHaveCount(0);
    await ctx.close();
  });

  test("brouillon : invisible pour le livreur, puis soumis", async ({ page, browser }) => {
    await login(page, ADMIN, "/admin");
    const bon = await creerBon(page, "TEST Camion 3", { [B]: 1 }, { brouillon: true });
    expect(await statut(bon.id)).toBe("draft");

    const ctx = await browser.newContext();
    const lv = await ctx.newPage();
    await reception(lv, "livreur3");
    await expect(lv.getByTestId(`bon-${bon.numero}`)).toHaveCount(0);

    await page.getByTestId(`bon-${bon.numero}`).getByRole("button", { name: "Soumettre" }).click();
    await expect(page.getByTestId(`bon-${bon.numero}`)).toContainText("En attente de validation");
    await lv.reload();
    await expect(lv.getByTestId(`bon-${bon.numero}`)).toContainText("En attente de validation");
    await ctx.close();
  });

  test("règles serveur : seul l'admin approuve, seul le livreur du camion confirme", async ({
    page,
  }) => {
    await login(page, ADMIN, "/admin");
    const bon = await creerBon(page, "TEST Camion 2", { [B]: 1 });

    // A driver cannot approve
    const liv2 = await clientAs(acc("livreur2"));
    let r = await liv2.rpc("approuver_chargement", { p_bon_id: bon.id });
    expect(r.error?.message).toMatch(/Accès refusé/);
    // …nor confirm a slip that is not approved yet
    r = await liv2.rpc("confirmer_reception", { p_bon_id: bon.id, p_lignes: [] });
    expect(r.error?.message).toMatch(/action impossible/);
    // …nor write the slip directly
    r = await liv2.from("bons_chargement").update({ statut: "approved" }).eq("id", bon.id);
    const after = await statut(bon.id);
    expect(after).toBe("pending_admin_approval");

    await page
      .getByTestId(`bon-${bon.numero}`)
      .getByRole("button", { name: "Accepter", exact: true })
      .click();
    await expect(page.getByTestId(`bon-${bon.numero}`)).toContainText("Approuvé");

    // Another truck's driver can neither see nor confirm it
    const liv1 = await clientAs(acc("livreur1"));
    const visible = await one<{ id: string }[]>(
      liv1.from("bons_chargement").select("id").eq("id", bon.id),
    );
    expect(visible).toHaveLength(0);
    r = await liv1.rpc("confirmer_reception", { p_bon_id: bon.id, p_lignes: [] });
    expect(r.error?.message).toMatch(/Accès refusé|introuvable/);
    expect(await statut(bon.id)).toBe("approved");

    // The admin cannot confirm in place of the driver
    await page.goto("/admin/chargements");
    await expect(
      page.getByTestId(`bon-${bon.numero}`).getByRole("button", { name: "Confirmer la réception" }),
    ).toHaveCount(0);
  });

  test("approbation refusée si le stock libre du dépôt ne suffit pas", async ({ page }) => {
    await login(page, ADMIN, "/admin");
    const libre = (await stockQte(pB, null)) - (await stockReserve(pB));
    const bon = await creerBon(page, "TEST Camion 3", { [B]: libre + 1 });
    const card = page.getByTestId(`bon-${bon.numero}`);
    await expect(card).toContainText("Stock libre insuffisant");
    await expect(card.getByRole("button", { name: "Accepter", exact: true })).toBeDisabled();
    const r = await (await clientAs(ADMIN)).rpc("approuver_chargement", { p_bon_id: bon.id });
    expect(r.error?.message).toMatch(/Stock insuffisant/);
    expect(await statut(bon.id)).toBe("pending_admin_approval");
  });
});

test.describe.serial("Chargement : acceptation automatique (Paramètres)", () => {
  const reglage = async (on: boolean) =>
    one(db.from("parametres").update({ chargement_auto_accepte: on }).eq("id", true).select("id"));

  // Whatever happens, the other specs run with the normal workflow
  test.afterAll(async () => {
    await reglage(false);
  });

  test("activée depuis Paramètres : bon confirmé à la création, dépôt → camion, audit", async ({
    page,
  }) => {
    const since = nowIso();
    const pA = await idOf("produits", A);
    const camion2 = await idOf("camions", "TEST Camion 2");
    const depot = await stockQte(pA, null),
      reserve = await stockReserve(pA),
      cam = await stockQte(pA, camion2);

    await login(page, ADMIN, "/admin");
    await page.goto("/admin/parametres");
    const sw = page.getByRole("switch", { name: "Acceptation automatique des chargements" });
    await expect(sw).not.toBeChecked();
    await sw.click();
    await expect(page.getByText("Acceptation automatique activée")).toBeVisible();
    await expect(sw).toBeChecked();

    await page.goto("/admin/chargements");
    await expect(page.getByTestId("auto-banner")).toBeVisible();
    await page.getByRole("button", { name: "Nouveau bon" }).click();
    await pick(page, "Camion", "TEST Camion 2");
    await page.getByLabel(`Prévu · ${A}`).fill("4");
    await page.getByRole("button", { name: "Envoyer pour validation" }).click();
    await expect(page.getByText(/Bon BC-\d+ confirmé automatiquement/)).toBeVisible();

    const bon = await one<{ id: string; numero: string; statut: string; auto_confirme: boolean }>(
      db
        .from("bons_chargement")
        .select("id, numero, statut, auto_confirme")
        .eq("camion_id", camion2)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(1)
        .single(),
    );
    expect(bon).toMatchObject({ statut: "confirmed_by_driver", auto_confirme: true });
    const card = page.getByTestId(`bon-${bon.numero}`);
    await expect(card).toContainText("Auto");
    expect(await stockQte(pA, null)).toBe(depot - 4);
    expect(await stockReserve(pA)).toBe(reserve);
    expect(await stockQte(pA, camion2)).toBe(cam + 4);
    await expectAudit("acceptation_auto", since, bon.id);

    // Switched off again from the same page
    await page.goto("/admin/parametres");
    await sw.click();
    await expect(sw).not.toBeChecked();
    await expect(page.getByText("Acceptation automatique désactivée")).toBeVisible();
  });
});
