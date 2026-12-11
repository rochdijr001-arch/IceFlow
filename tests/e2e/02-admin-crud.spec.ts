import { expect, test, type Page } from "@playwright/test";
import { ADMIN, acc, db, expectAudit, login, nowIso, one, pick, RUN, userId } from "./helpers.ts";

type Values = { text?: Record<string, string>; select?: Record<string, string> };

async function fillDialog(page: Page, v: Values) {
  for (const [label, value] of Object.entries(v.text ?? {}))
    await page.getByRole("dialog").getByLabel(label, { exact: true }).fill(value);
  for (const [label, option] of Object.entries(v.select ?? {})) await pick(page, label, option);
}

async function create(page: Page, addLabel: string, v: Values) {
  await page.getByRole("button", { name: addLabel }).click();
  await fillDialog(page, v);
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

const row = (page: Page, text: string) => page.getByRole("row").filter({ hasText: text });

async function edit(page: Page, rowText: string, v: Values) {
  await row(page, rowText).getByRole("button", { name: "Modifier" }).click();
  await fillDialog(page, v);
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

async function remove(page: Page, rowText: string) {
  await row(page, rowText).getByRole("button", { name: "Supprimer" }).click();
  await expect(row(page, rowText)).toHaveCount(0);
}

const byName = (table: string, nom: string) =>
  one<Record<string, unknown>>(db.from(table).select("*").eq("nom", nom).single());

test.describe("Admin : gestion des référentiels", () => {
  test.beforeEach(async ({ page }) => {
    await login(page, ADMIN, "/admin");
  });

  test("points de vente : créer, modifier, archiver (avec historique)", async ({ page }) => {
    const since = nowIso();
    const nom = `E2E PDV ${RUN}`;
    await page.getByRole("link", { name: "Points de vente" }).click();
    await create(page, "Nouveau point de vente", {
      text: {
        Nom: nom,
        Responsable: "Resp E2E",
        Téléphone: "0550 11 22 33",
        Adresse: "Oran",
        "Solde (DT)": "0",
      },
    });
    await expect(row(page, nom)).toBeVisible();
    await edit(page, nom, { text: { Téléphone: "0661 99 88 77" } });
    await expect(row(page, nom)).toContainText("0661 99 88 77");
    const pdv = await byName("points_de_vente", nom);
    expect(pdv["telephone"]).toBe("0661 99 88 77");
    await expectAudit("update", since, pdv["id"] as string);

    // Give it history (a payment), then delete from the UI: it must be archived, history intact
    const { error } = await db.from("paiements").insert({
      pdv_id: pdv["id"],
      montant: 100,
      encaisse_par: await userId(acc("livreur1").email),
    });
    expect(error).toBeNull();
    await remove(page, nom);
    const after = await byName("points_de_vente", nom);
    expect(after["archived"]).toBe(true);
    const { count } = await db
      .from("paiements")
      .select("id", { count: "exact", head: true })
      .eq("pdv_id", pdv["id"] as string);
    expect(count).toBe(1);
  });

  test("produits : créer, modifier le prix (historique), archiver", async ({ page }) => {
    const nom = `E2E Produit ${RUN}`;
    await page.getByRole("link", { name: "Produits" }).click();
    await create(page, "Nouveau produit", {
      text: { Nom: nom, Unité: "sac", "Prix (DT)": "99" },
      select: { Catégorie: "Glaces" },
    });
    await expect(row(page, nom)).toBeVisible();
    await edit(page, nom, { text: { "Prix (DT)": "120" } });
    const p = await byName("produits", nom);
    expect(Number(p["prix"])).toBe(120);
    expect(p["categorie"]).toBe("Glaces");
    const hist = await one<{ nouveau_prix: number }[]>(
      db
        .from("prix_historique")
        .select("nouveau_prix")
        .eq("produit_id", p["id"] as string)
        .order("changed_at"),
    );
    expect(hist.map((h) => Number(h.nouveau_prix))).toEqual([99, 120]);
    await remove(page, nom);
    expect((await byName("produits", nom))["archived"]).toBe(true);
  });

  test("camions : créer avec livreur, modifier, archiver", async ({ page }) => {
    const nom = `E2E Camion ${RUN}`;
    await page.getByRole("link", { name: "Camions" }).click();
    await create(page, "Nouveau camion", {
      text: { Nom: nom, Immatriculation: "99999-126-16" },
      select: { "Livreur attitré": "TEST Livreur 3" },
    });
    await expect(row(page, nom)).toContainText("TEST Livreur 3");
    await edit(page, nom, {
      text: { Immatriculation: "88888-126-16" },
      select: { "Livreur attitré": "Aucun" },
    });
    const c = await byName("camions", nom);
    expect(c["immatriculation"]).toBe("88888-126-16");
    expect(c["livreur_id"]).toBeNull();
    await remove(page, nom);
    expect((await byName("camions", nom))["archived"]).toBe(true);
  });

  test("dépenses : créer, modifier, archiver", async ({ page }) => {
    const libelle = `E2E Dépense ${RUN}`;
    await page.getByRole("link", { name: "Dépenses" }).click();
    await create(page, "Nouvelle dépense", {
      text: { Date: "2026-11-30", Libellé: libelle, "Montant (DT)": "4500" },
      select: { Catégorie: "Carburant" },
    });
    await expect(row(page, libelle)).toBeVisible();
    await edit(page, libelle, { text: { "Montant (DT)": "5200" } });
    const d = await one<Record<string, unknown>>(
      db.from("depenses").select("*").eq("libelle", libelle).single(),
    );
    expect(Number(d["montant"])).toBe(5200);
    expect(d["categorie"]).toBe("Carburant");
    await remove(page, libelle);
    expect(
      (
        await one<Record<string, unknown>>(
          db.from("depenses").select("archived").eq("libelle", libelle).single(),
        )
      )["archived"],
    ).toBe(true);
  });

  test("fournisseurs : créer, modifier, archiver", async ({ page }) => {
    const nom = `E2E Fournisseur ${RUN}`;
    await page.getByRole("link", { name: "Fournisseurs" }).click();
    await create(page, "Nouveau fournisseur", {
      text: { Nom: nom, Contact: "Contact E2E", Téléphone: "0770 00 00 00", Fourniture: "Sacs" },
    });
    await expect(row(page, nom)).toBeVisible();
    await edit(page, nom, { text: { Fourniture: "Glaces" } });
    expect((await byName("fournisseurs", nom))["produit"]).toBe("Glaces");
    await remove(page, nom);
    expect((await byName("fournisseurs", nom))["archived"]).toBe(true);
  });

  test("zones : créer (nom arabe), ranger un client, archivage refusé tant qu'un client y est", async ({
    page,
  }) => {
    const since = nowIso();
    const zone = `E2E Zone ${RUN}`;
    const client = `E2E Client zone ${RUN}`;
    await page.getByRole("link", { name: "Zones" }).click();
    await create(page, "Nouvelle zone", { text: { Nom: zone, "Nom en arabe": "المنستير" } });
    await expect(row(page, zone)).toContainText("المنستير");
    const z = await byName("zones", zone);
    await expectAudit("insert", since, z["id"] as string);

    // A client placed in the zone from the client form
    await page.getByRole("link", { name: "Points de vente" }).click();
    await create(page, "Nouveau point de vente", {
      text: { Nom: client, "Solde (DT)": "0" },
      select: { Zone: zone },
    });
    await expect(row(page, client)).toContainText(zone);
    expect((await byName("points_de_vente", client))["zone_id"]).toBe(z["id"]);

    // Archiving the zone is refused while an active client is in it…
    await page.getByRole("link", { name: "Zones" }).click();
    await row(page, zone).getByRole("button", { name: "Supprimer" }).click();
    await expect(page.getByText("Des clients sont encore rattachés à cette zone")).toBeVisible();
    expect((await byName("zones", zone))["archived"]).toBe(false);

    // …and allowed once the client is archived
    await page.getByRole("link", { name: "Points de vente" }).click();
    await remove(page, client);
    await page.getByRole("link", { name: "Zones" }).click();
    await remove(page, zone);
    expect((await byName("zones", zone))["archived"]).toBe(true);
  });

  test("utilisateurs : créer (Edge Function), se connecter, changer le rôle, désactiver", async ({
    page,
    browser,
  }) => {
    const since = nowIso();
    const email = `e2e-${RUN}@iceflow.test`;
    const nom = `E2E Utilisateur ${RUN}`;
    await page.getByRole("link", { name: "Utilisateurs" }).click();
    await create(page, "Nouvel utilisateur", {
      text: { Nom: nom, Email: email, "Mot de passe": "Test1234!", Téléphone: "0550 12 12 12" },
      select: { Rôle: "Livreur" },
    });
    await expect(row(page, nom)).toContainText("Livreur");
    const id = await userId(email);
    await expectAudit("creer_utilisateur", since, id);

    // The new account can sign in and lands in its space
    const ctx = await browser.newContext();
    const p2 = await ctx.newPage();
    await login(p2, { email, password: "Test1234!", nom }, "/livreur");
    await ctx.close();

    await edit(page, nom, { select: { Rôle: "Administrateur" } });
    await expect(row(page, nom)).toContainText("Administrateur");
    expect(
      (await one<{ role: string }>(db.from("profiles").select("role").eq("id", id).single())).role,
    ).toBe("admin");

    // "Supprimer" deactivates: the profile stays, sign-in is refused
    await row(page, nom).getByRole("button", { name: "Supprimer" }).click();
    await expect(row(page, nom)).toContainText("Non");
    expect(
      (await one<{ actif: boolean }>(db.from("profiles").select("actif").eq("id", id).single()))
        .actif,
    ).toBe(false);
    await expectAudit("modifier_utilisateur", since, id);
    const ctx2 = await browser.newContext();
    const p3 = await ctx2.newPage();
    await p3.goto("/");
    await p3.getByLabel("Email").fill(email);
    await p3.getByLabel("Mot de passe").fill("Test1234!");
    await p3.getByRole("button", { name: "Se connecter" }).click();
    await expect(p3.locator("[data-sonner-toast]")).toBeVisible();
    await expect(p3).toHaveURL(/\/$/);
    await ctx2.close();
  });
});
