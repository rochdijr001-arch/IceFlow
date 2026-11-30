import { expect, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  ANON_KEY,
  TEST_ADMIN,
  serviceClient,
  SUPABASE_URL,
  TEST_ACCOUNTS,
  TEST_PASSWORD,
  type TestAccountKey,
} from "../../scripts/lib/env.ts";

export const db = serviceClient();
export const RUN = Date.now().toString(36);

export type Account = { email: string; password: string; nom: string };
/** Temporary e2e admin (created by global setup, deleted by teardown). */
export const ADMIN: Account = {
  email: TEST_ADMIN.email,
  password: TEST_PASSWORD,
  nom: TEST_ADMIN.nom,
};
export const acc = (key: TestAccountKey): Account => {
  const a = TEST_ACCOUNTS.find((x) => x.key === key)!;
  return { email: a.email, password: TEST_PASSWORD, nom: a.nom };
};

/** Logs in through the real login form and waits for the role redirect. */
export async function login(page: Page, account: Account, expectedPath: string) {
  await page.goto("/");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Mot de passe").fill(account.password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  const target = new RegExp(`${expectedPath}$`);
  const toast = page.locator("[data-sonner-toast]");
  // Either the redirect happens, or the login error toast appears: report its text if so
  await Promise.race([
    page.waitForURL(target, { timeout: 15_000 }),
    toast.first().waitFor({ timeout: 15_000 }),
  ]).catch(() => {});
  if (!target.test(page.url()) && (await toast.count())) {
    throw new Error(`Connexion refusée pour ${account.email} : ${await toast.first().innerText()}`);
  }
  await expect(page).toHaveURL(target);
}

/** Supabase client signed in as a user (anon key + RLS), to check what that user can read. */
export async function clientAs(account: Account) {
  const c: SupabaseClient = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await c.auth.signInWithPassword({
    email: account.email,
    password: account.password,
  });
  if (error) throw error;
  return c;
}

export async function one<T = Record<string, unknown>>(
  q: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as T;
}

export const idOf = async (table: string, nom: string) =>
  (
    await one<{ id: string }>(
      db.from(table).select("id").eq("nom", nom).eq("archived", false).single(),
    )
  ).id;
export const userId = async (email: string) =>
  (await one<{ id: string }>(db.from("profiles").select("id").eq("email", email).single())).id;

export async function stockQte(produitId: string, camionId: string | null) {
  let q = db.from("stock").select("qte").eq("produit_id", produitId);
  q = camionId ? q.eq("camion_id", camionId) : q.is("camion_id", null);
  const { data } = await q.maybeSingle();
  return (data as { qte: number } | null)?.qte ?? 0;
}

export const solde = async (pdvId: string) =>
  Number(
    (
      await one<{ solde: number }>(
        db.from("points_de_vente").select("solde").eq("id", pdvId).single(),
      )
    ).solde,
  );

/** Asserts an audit entry exists for this action (and record when given), written after `since`. */
export async function expectAudit(action: string, since: string, recordId?: string) {
  await expect
    .poll(
      async () => {
        let q = db.from("audit_log").select("id").eq("action", action).gte("created_at", since);
        if (recordId) q = q.eq("record_id", recordId);
        const { data } = await q;
        return data?.length ?? 0;
      },
      { message: `audit_log « ${action} »` },
    )
    .toBeGreaterThan(0);
}

/** Picks an option in a shadcn/Radix Select identified by its label. */
export async function pick(page: Page, label: string, option: string) {
  await page.getByLabel(label, { exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** French amount as rendered by formatDA (narrow no-break spaces as thousands separators). */
export const da = (n: number) =>
  new RegExp(`${new Intl.NumberFormat("fr-FR").format(n).replace(/\s/g, "\\s")}\\sDA`);

// 1 min margin for clock skew between this machine and the database; checks also filter by action/record.
export const nowIso = () => new Date(Date.now() - 60_000).toISOString();
