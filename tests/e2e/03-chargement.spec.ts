import { expect, test, type Page } from "@playwright/test";
import {
  ADMIN,
  acc,
  db,
  expectAudit,
  idOf,
  login,
  nowIso,
  one,
  pick,
  stockQte,
} from "./helpers.ts";

const A = "TEST Glaçons 2 kg";
const B = "TEST Glace vanille";

/** Admin creates a loading slip from the UI and returns its id/numero. */
async function creerBon(page: Page, camion: string, prevus: Record<string, number>) {
  await page.goto("/admin/chargements");
  await page.getByRole("button", { name: "Nouveau bon" }).click();
  await pick(page, "Camion", camion);
  for (const [nom, q] of Object.entries(prevus))
    await page.getByLabel(`Prévu · ${nom}`).fill(String(q));
  const camionId = await idOf("camions", camion);
  const before = new Date(Date.now() - 60_000).toISOString();
  await page.getByRole("button", { name: "Créer le bon" }).click();
  await expect(page.getByText(/Bon BC-\d+ créé/)).toBeVisible();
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
  await expect(page.getByTestId(`bon-${bon.numero}`)).toContainText("À charger");
  return bon;
}

const statut = async (bonId: string) =>
  (
    await one<{ statut: string }>(
      db.from("bons_chargement").select("statut").eq("id", bonId).single(),
    )
  ).statut;

test.describe.serial("Chargement : admin → chargeur → stock", () => {
  let pA: string, pB: string, camion1: string;

  test.beforeAll(async () => {
    pA = await idOf("produits", A);
    pB = await idOf("produits", B);
    camion1 = await idOf("camions", "TEST Camion 1");
  });

  test("sans écart : le chargeur valide, le dépôt baisse et le camion monte", async ({
    page,
    browser,
  }) => {
    const since = nowIso();
    await login(page, ADMIN, "/admin");
    const bon = await creerBon(page, "TEST Camion 1", { [A]: 30, [B]: 5 });
    await expectAudit("creer_bon", since, bon.id);
    const depotA = await stockQte(pA, null),
      depotB = await stockQte(pB, null);
    const camA = await stockQte(pA, camion1),
      camB = await stockQte(pB, camion1);

    const ctx = await browser.newContext();
    const ch = await ctx.newPage();
    await login(ch, acc("chargeur"), "/chargeur");
    const card = ch.getByTestId(`bon-${bon.numero}`);
    await expect(card).toContainText("TEST Camion 1");
    await expect(card).toContainText("Aucun écart");
    await card.getByRole("button", { name: "Valider le chargement" }).click();
    await expect(card).toContainText("Chargement validé et ajouté au stock du camion.");
    await ctx.close();

    expect(await statut(bon.id)).toBe("Validé");
    expect(await stockQte(pA, null)).toBe(depotA - 30);
    expect(await stockQte(pB, null)).toBe(depotB - 5);
    expect(await stockQte(pA, camion1)).toBe(camA + 30);
    expect(await stockQte(pB, camion1)).toBe(camB + 5);
    await expectAudit("valider_chargement", since, bon.id);

    // Admin stock page reflects the move
    await page.goto("/admin/stock");
    await expect(page.getByRole("row").filter({ hasText: A })).toContainText(String(depotA - 30));
  });

  test("avec écart : le bon attend l'admin, aucun stock ne bouge ; l'admin approuve", async ({
    page,
    browser,
  }) => {
    const since = nowIso();
    await login(page, ADMIN, "/admin");
    const bon = await creerBon(page, "TEST Camion 1", { [A]: 20 });
    const depotA = await stockQte(pA, null),
      camA = await stockQte(pA, camion1);

    const ctx = await browser.newContext();
    const ch = await ctx.newPage();
    await login(ch, acc("chargeur"), "/chargeur");
    const card = ch.getByTestId(`bon-${bon.numero}`);
    await card.getByLabel(`Chargé ${A}`).fill("18");
    await expect(card).toContainText("1 écart(s) détecté(s)");
    await card.getByRole("button", { name: "Valider le chargement" }).click();
    await expect(card).toContainText("en attente de validation par l'administrateur");
    await ctx.close();

    expect(await statut(bon.id)).toBe("Écart");
    expect(await stockQte(pA, null)).toBe(depotA); // nothing moved yet
    expect(await stockQte(pA, camion1)).toBe(camA);
    await expectAudit("valider_chargement", since, bon.id);

    await page.reload();
    const adminCard = page.getByTestId(`bon-${bon.numero}`);
    await expect(adminCard).toContainText("Écart");
    await adminCard.getByRole("button", { name: "Approuver l'écart" }).click();
    await expect(adminCard).toContainText("Validé");
    expect(await statut(bon.id)).toBe("Validé");
    expect(await stockQte(pA, null)).toBe(depotA - 18);
    expect(await stockQte(pA, camion1)).toBe(camA + 18);
    await expectAudit("approuver_chargement", since, bon.id);
  });

  test("avec écart : l'admin renvoie le bon au chargeur avec un motif", async ({
    page,
    browser,
  }) => {
    const since = nowIso();
    await login(page, ADMIN, "/admin");
    const bon = await creerBon(page, "TEST Camion 2", { [B]: 4 });
    const depotB = await stockQte(pB, null);

    const ctx = await browser.newContext();
    const ch = await ctx.newPage();
    await login(ch, acc("chargeur"), "/chargeur");
    let card = ch.getByTestId(`bon-${bon.numero}`);
    await card.getByLabel(`Chargé ${B}`).fill("2");
    await card.getByRole("button", { name: "Valider le chargement" }).click();
    await expect(card).toContainText("en attente");

    await page.reload();
    const adminCard = page.getByTestId(`bon-${bon.numero}`);
    await adminCard.getByLabel(`Motif ${bon.numero}`).fill("Recompter les cartons");
    await adminCard.getByRole("button", { name: "Renvoyer au chargeur" }).click();
    await expect(adminCard).toContainText("À charger");
    expect(await statut(bon.id)).toBe("À charger");
    expect(await stockQte(pB, null)).toBe(depotB);
    await expectAudit("rejeter_chargement", since, bon.id);

    await ch.reload();
    card = ch.getByTestId(`bon-${bon.numero}`);
    await expect(card).toContainText("Bon renvoyé par l'administrateur : Recompter les cartons");
    await expect(card.getByRole("button", { name: "Valider le chargement" })).toBeEnabled();
    await ctx.close();
  });

  test("le chargeur ne peut pas déclarer plus que le stock du dépôt", async ({ page, browser }) => {
    await login(page, ADMIN, "/admin");
    const bon = await creerBon(page, "TEST Camion 3", { [B]: 1 });
    const ctx = await browser.newContext();
    const ch = await ctx.newPage();
    await login(ch, acc("chargeur"), "/chargeur");
    const card = ch.getByTestId(`bon-${bon.numero}`);
    await card.getByLabel(`Chargé ${B}`).fill("99999");
    await card.getByRole("button", { name: "Valider le chargement" }).click();
    await expect(ch.getByText(/Stock insuffisant/)).toBeVisible();
    expect(await statut(bon.id)).toBe("À charger");
    await ctx.close();
  });
});
