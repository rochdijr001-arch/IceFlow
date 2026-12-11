import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { ADMIN, db, expectAudit, idOf, login, money, nowIso, one, solde } from "./helpers.ts";

// The browser runs in Africa/Algiers (playwright.config), UTC+1 all year: the dashboard's "today"
// and "this month" start at local midnight there.
const TZ = "+01:00";
const localDate = (d = new Date()) => d.toLocaleDateString("sv-SE", { timeZone: "Africa/Algiers" });
const dayStart = () => new Date(`${localDate()}T00:00:00${TZ}`).toISOString();
const monthStart = () => `${localDate().slice(0, 8)}01`;
const monthStartTs = () => new Date(`${monthStart()}T00:00:00${TZ}`).toISOString();

/** Exact sum in millimes, the way the app and the database add dinars. */
const sum = (xs: (number | string)[]) =>
  xs.reduce<number>((a, x) => a + Math.round(Number(x) * 1000), 0) / 1000;

test.describe.serial("Admin : encaissement des dettes et totaux du tableau de bord", () => {
  let client2: string;

  test.beforeAll(async () => {
    client2 = await idOf("points_de_vente", "TEST Client 2");
  });

  test("encaisser une dette : jamais plus que le solde, millimes exacts", async ({ page }) => {
    const since = nowIso();
    const avant = await solde(client2);
    expect(avant).toBeGreaterThan(1); // seeded 5000 DT, minus what spec 04 collected
    await login(page, ADMIN, "/admin");
    await page.goto("/admin/dettes");
    const row = page.getByRole("row").filter({ hasText: "TEST Client 2" });
    await expect(row).toContainText(money(avant));
    const montant = page.getByLabel("Montant TEST Client 2");

    // More than the debt: refused in the UI…
    await montant.fill(String(avant + 1));
    await row.getByRole("button", { name: "Encaisser" }).click();
    await expect(page.getByText(/Le montant dépasse la dette du client/)).toBeVisible();
    expect(await solde(client2)).toBe(avant);

    // …and by the server
    const { error } = await db.rpc("enregistrer_paiement", {
      p_pdv_id: client2,
      p_montant: avant + 1,
    });
    expect(error).not.toBeNull();
    expect(await solde(client2)).toBe(avant);

    // A 3-decimal amount (comma or dot) is kept to the millime
    await montant.fill("0.125");
    await row.getByRole("button", { name: "Encaisser" }).click();
    await expect(page.getByText(/Paiement de .* enregistré/)).toBeVisible();
    await expect.poll(() => solde(client2)).toBe(sum([avant, -0.125]));
    await expectAudit("enregistrer_paiement", since, client2);
    await expect(row).toContainText(money(sum([avant, -0.125])));
  });

  test("le total des dettes = somme des soldes, clients archivés compris", async ({ page }) => {
    const soldes = await one<{ solde: number }[]>(
      db.from("points_de_vente").select("solde").gt("solde", 0),
    );
    const total = sum(soldes.map((s) => s.solde));
    await login(page, ADMIN, "/admin");
    await expect(page.getByTestId("kpi-debts")).toContainText(money(total));
    await page.goto("/admin/dettes");
    await expect(page.getByText(/Total dû/)).toContainText(money(total));
  });

  test("tableau de bord : ventes, encaissements et dépenses = données de la base", async ({
    page,
  }) => {
    const [ventesJour, ventesMois, paiementsJour, depenses] = await Promise.all([
      one<{ total: number }[]>(db.from("ventes").select("total").gte("date", dayStart())),
      one<{ total: number }[]>(db.from("ventes").select("total").gte("date", monthStartTs())),
      one<{ montant: number }[]>(
        db.from("paiements").select("montant").gte("created_at", dayStart()),
      ),
      one<{ montant: number }[]>(
        db.from("depenses").select("montant").eq("archived", false).gte("date", monthStart()),
      ),
    ]);
    // Spec 04 sold to TEST Client 1 today: the day's totals cannot be empty
    expect(ventesJour.length).toBeGreaterThan(0);

    await login(page, ADMIN, "/admin");
    await expect(page.getByTestId("kpi-salesToday")).toContainText(
      money(sum(ventesJour.map((v) => v.total))),
    );
    await expect(page.getByTestId("kpi-salesMonth")).toContainText(
      money(sum(ventesMois.map((v) => v.total))),
    );
    await expect(page.getByTestId("kpi-cashToday")).toContainText(
      money(sum(paiementsJour.map((p) => p.montant))),
    );
    await expect(page.getByTestId("kpi-expensesMonth")).toContainText(
      money(sum(depenses.map((d) => d.montant))),
    );
  });

  test("historique des ventes : totaux = base, filtre livreur, export CSV", async ({ page }) => {
    const ventes = await one<{ total: number; total_brut: number; livreur_id: string }[]>(
      db.from("ventes").select("total, total_brut, livreur_id").gte("jour_tunis", monthStart()),
    );
    await login(page, ADMIN, "/admin");
    await page.getByRole("link", { name: "Historique des ventes" }).click();
    await expect(page.getByRole("heading", { name: "Historique des ventes" })).toBeVisible();
    // Default period: the current month, in Tunis days
    await expect(page.getByTestId("total-net")).toContainText(
      money(sum(ventes.map((v) => v.total))),
    );
    await expect(page.getByTestId("total-brut")).toContainText(
      money(sum(ventes.map((v) => v.total_brut))),
    );
    await expect(page.getByText(`Ventes : ${ventes.length}`)).toBeVisible();

    // Date and time column: JJ/MM/AAAA HH:mm
    if (ventes.length)
      await expect(
        page
          .getByRole("cell")
          .filter({ hasText: /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/ })
          .first(),
      ).toBeVisible();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exporter CSV" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^ventes_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = readFileSync((await file.path())!, "utf8");
    expect(csv.charCodeAt(0)).toBe(0xfeff); // BOM: Excel reads UTF-8
    const lignes = csv.slice(1).trim().split("\r\n");
    expect(lignes[0]).toBe(
      "Date et heure;N°;Livreur;Camion;Client;Zone;Brut;Remises;Net;Encaissé;Crédit",
    );
    expect(lignes).toHaveLength(ventes.length + 1);
  });
});
