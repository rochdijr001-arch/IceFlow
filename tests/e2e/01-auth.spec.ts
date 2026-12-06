import { expect, test } from "@playwright/test";
import { acc, ADMIN, login } from "./helpers.ts";

test.describe("Connexion et accès par rôle", () => {
  test("mauvais mot de passe refusé", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Email").fill(acc("livreur1").email);
    await page.getByLabel("Mot de passe").fill("mauvais-mot-de-passe");
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page.getByText("Email ou mot de passe incorrect.")).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test("non connecté : les espaces protégés renvoient à la connexion", async ({ page }) => {
    for (const path of [
      "/admin",
      "/admin/stock",
      "/livreur",
      "/livreur/reception",
      "/livreur/vente",
    ]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();
    }
  });

  test("admin : redirigé vers /admin, espace livreur interdit", async ({ page }) => {
    await login(page, ADMIN, "/admin");
    await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
    for (const path of ["/livreur", "/livreur/reception"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/admin$/);
    }
  });

  test("livreur : redirigé vers /livreur, espace admin interdit", async ({ page }) => {
    await login(page, acc("livreur1"), "/livreur");
    for (const path of ["/admin", "/admin/clotures", "/admin/chargements"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/livreur$/);
    }
  });

  test("déjà connecté : la page de connexion redirige ; déconnexion", async ({ page }) => {
    await login(page, acc("livreur2"), "/livreur");
    await page.goto("/");
    await expect(page).toHaveURL(/\/livreur$/);
    await page.getByRole("button", { name: "Déconnexion" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/livreur");
    await expect(page).toHaveURL(/\/$/);
  });
});
