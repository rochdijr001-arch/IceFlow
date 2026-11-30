import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN, acc, db, idOf, login, money, one, userId } from "./helpers.ts";

// Arabic texts come from the real translation file, so the tests follow its wording
const ar = JSON.parse(readFileSync("src/locales/ar.json", "utf8"));
const title = (key: string) => `${ar.head[key].title} – IceFlow`;

// French UI words that must never remain on an Arabic page (test data names are not UI text)
const FRENCH_UI =
  /\b(Enregistrer|Ajouter|Annuler|Modifier|Supprimer|Tableau de bord|Points de vente|Produits|Tournées|Clôtures|Dettes clients|Dépenses|Fournisseurs|Utilisateurs|Déconnexion|Aucun|Chargement|Valider|Statut|Montant|Téléphone|Responsable|Catégorie|Immatriculation|Connexion|Encaisser)\b/;

/** Starts the page in Arabic, as if the user had picked عربي earlier on this device. */
async function arabic(page: Page) {
  await page.addInitScript(() => window.localStorage.setItem("iceflow.lang", "ar"));
}

async function expectArabicPage(page: Page, headKey: string) {
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page).toHaveTitle(title(headKey));
  await page.locator("h1").first().waitFor();
  const text = await page.locator("body").innerText();
  expect(text, "texte français restant").not.toMatch(FRENCH_UI);
  expect(text, "clé de traduction manquante").not.toContain("⟦");
}

test.describe("Interface en arabe (RTL)", () => {
  test("connexion : bascule FR / عربي, RTL, police Cairo, choix mémorisé", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();
    await page.getByRole("button", { name: "عربي" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: ar.login.title })).toBeVisible();
    await expect(page).toHaveTitle(title("login"));
    const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(font).toContain("Cairo");
    // The choice survives a reload (localStorage) and the page is RTL before React runs
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: ar.login.title })).toBeVisible();
    await page.getByRole("button", { name: "FR" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();
  });

  test("admin : toutes les pages en arabe, barre latérale à droite, montants en د.ت", async ({
    page,
  }, testInfo) => {
    await arabic(page);
    await login(page, ADMIN, "/admin");
    await expectArabicPage(page, "dashboard");
    // Amounts in Tunisian dinars with Western digits
    await expect(page.locator("main")).toContainText(money(0, "ar"));
    // Sidebar on the right
    const sidebar = await page.locator('[data-sidebar="sidebar"]').first().boundingBox();
    expect(sidebar!.x).toBeGreaterThan((page.viewportSize()!.width * 2) / 3);
    await page.screenshot({ path: testInfo.outputPath("ar-admin-dashboard.png") });

    // The language is saved on the profile
    const adminId = await userId(ADMIN.email);
    await expect
      .poll(
        async () =>
          (
            await one<{ langue: string | null }>(
              db.from("profiles").select("langue").eq("id", adminId).single(),
            )
          ).langue,
      )
      .toBe("ar");

    const pages: [string, string][] = [
      ["/admin/points-de-vente", "pdv"],
      ["/admin/produits", "produits"],
      ["/admin/stock", "stock"],
      ["/admin/camions", "camions"],
      ["/admin/chargements", "chargements"],
      ["/admin/tournees", "tournees"],
      ["/admin/clotures", "clotures"],
      ["/admin/dettes", "dettes"],
      ["/admin/depenses", "depenses"],
      ["/admin/fournisseurs", "fournisseurs"],
      ["/admin/utilisateurs", "utilisateurs"],
    ];
    for (const [path, key] of pages) {
      await page.goto(path);
      await expectArabicPage(page, key);
    }

    // A form in Arabic: labels, currency and select options translated
    await page.goto("/admin/produits");
    await page.getByRole("button", { name: ar.produits.add }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(ar.produits.priceField);
    await dialog.getByLabel(ar.common.category, { exact: true }).click();
    await expect(page.getByRole("option", { name: ar.categorie["Glaçons"] })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("ar-admin-form.png") });
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    // Back to French from the header switcher
    await page.getByRole("button", { name: "FR" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page).toHaveTitle("Produits – IceFlow");
  });

  test("chargeur : page en arabe", async ({ page }, testInfo) => {
    await arabic(page);
    await login(page, acc("chargeur"), "/chargeur");
    await expectArabicPage(page, "chargeur");
    await page.screenshot({ path: testInfo.outputPath("ar-chargeur.png") });
  });

  test("livreur : 4 pages en arabe, navigation en miroir, vente en millimes", async ({
    page,
  }, testInfo) => {
    // Product priced in millimes, loaded on truck 4, tournée for driver 4
    const cam4 = await idOf("camions", "TEST Camion 4");
    const client3 = await idOf("points_de_vente", "TEST Client 3");
    const liv4 = await userId(acc("livreur4").email);
    const produit = await one<{ id: string }>(
      db
        .from("produits")
        .insert({ nom: "E2E Millimes", categorie: "Glaces", unite: "pièce", prix: 0.755 })
        .select("id")
        .single(),
    );
    for (const [camion, delta] of [
      [null, 10],
      [null, -10],
      [cam4, 10],
    ] as const) {
      const { error } = await db.rpc("_mouvement_stock", {
        p_type: delta > 0 && camion === null ? "ajustement" : "chargement",
        p_produit_id: produit.id,
        p_camion_id: camion,
        p_delta: delta,
        p_motif: "E2E",
        p_reference: "E2E",
      });
      if (error) throw new Error(error.message);
    }
    const tr = await one<{ id: string }>(
      db.from("tournees").insert({ camion_id: cam4, livreur_id: liv4 }).select("id").single(),
    );
    await one(
      db.from("tournee_pdv").insert({ tournee_id: tr.id, pdv_id: client3, ordre: 0 }).select(),
    );

    await arabic(page);
    await login(page, acc("livreur4"), "/livreur");
    await expectArabicPage(page, "maTournee");
    // Bottom navigation mirrored: the first tab (my tournée) is the rightmost one
    const tabs = page.getByRole("navigation", { name: ar.nav.livreurNav }).getByRole("link");
    const first = (await tabs.first().boundingBox())!;
    const last = (await tabs.last().boundingBox())!;
    expect(first.x).toBeGreaterThan(last.x);
    await page.screenshot({ path: testInfo.outputPath("ar-livreur-tournee.png") });

    await tabs.nth(1).click();
    await expectArabicPage(page, "monCamion");
    await tabs.nth(3).click();
    await expectArabicPage(page, "cloture");

    // A sale priced in millimes: 3 × 0,755 = 2,265 د.ت
    await tabs.nth(2).click();
    await expectArabicPage(page, "vente");
    await page.getByLabel(ar.vente.pdv, { exact: true }).click();
    await page.getByRole("option", { name: "TEST Client 3" }).click();
    for (let i = 0; i < 3; i++)
      await page.getByRole("button", { name: `زيادة E2E Millimes` }).click();
    await expect(page.getByTestId("total")).toHaveText(money(2.265, "ar"));
    await page.screenshot({ path: testInfo.outputPath("ar-livreur-vente.png") });
    await page.getByRole("button", { name: ar.vente.validate }).click();
    const recu = page.getByRole("dialog");
    await expect(recu).toContainText(ar.vente.receiptSale);
    await expect(recu).toContainText(money(2.265, "ar"));
    await page.screenshot({ path: testInfo.outputPath("ar-livreur-recu.png") });
    const vente = await one<{ total: number }>(
      db.from("ventes").select("total").eq("tournee_id", tr.id).single(),
    );
    expect(Number(vente.total)).toBe(2.265); // millimes kept in the database
  });
});
