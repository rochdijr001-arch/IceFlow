// Creates (or repairs) the test accounts and the base test data. Idempotent.
// Usage: bun scripts/create-test-users.ts
// Never touches accounts outside @iceflow.test (the real admin is left alone).
import {
  serviceClient,
  TEST_ACCOUNTS,
  TEST_ADMIN,
  TEST_DATA,
  TEST_PASSWORD,
  type TestAccountKey,
} from "./lib/env.ts";

async function listAllUsers() {
  const sb = serviceClient();
  const users: { id: string; email?: string }[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 200) return users;
  }
}

export async function ensureTestUsers(): Promise<Record<TestAccountKey, string>> {
  const sb = serviceClient();
  const existing = await listAllUsers();
  const ids = {} as Record<TestAccountKey, string>;
  for (const acc of TEST_ACCOUNTS) {
    let id = existing.find((u) => u.email?.toLowerCase() === acc.email)?.id;
    if (!id) {
      const { data, error } = await sb.auth.admin.createUser({
        email: acc.email,
        password: TEST_PASSWORD,
        email_confirm: true,
        app_metadata: { role: acc.role },
        user_metadata: { nom: acc.nom },
      });
      if (error) throw new Error(`${acc.email}: ${error.message}`);
      id = data.user.id;
    } else {
      // Reset password/role/ban in case a previous run changed them
      const { error } = await sb.auth.admin.updateUserById(id, {
        password: TEST_PASSWORD,
        app_metadata: { role: acc.role },
        ban_duration: "none",
      });
      if (error) throw new Error(`${acc.email}: ${error.message}`);
    }
    const { error } = await sb
      .from("profiles")
      .update({ nom: acc.nom, role: acc.role, actif: true, email: acc.email })
      .eq("id", id);
    if (error) throw new Error(`profil ${acc.email}: ${error.message}`);
    ids[acc.key] = id;
  }
  return ids;
}

/** Creates or re-activates the temporary e2e admin (see TEST_ADMIN). */
export async function ensureTestAdmin(): Promise<string> {
  const sb = serviceClient();
  let id = (await listAllUsers()).find((u) => u.email?.toLowerCase() === TEST_ADMIN.email)?.id;
  if (!id) {
    const { data, error } = await sb.auth.admin.createUser({
      email: TEST_ADMIN.email,
      password: TEST_PASSWORD,
      email_confirm: true,
      app_metadata: { role: TEST_ADMIN.role },
      user_metadata: { nom: TEST_ADMIN.nom },
    });
    if (error) throw new Error(`${TEST_ADMIN.email}: ${error.message}`);
    id = data.user.id;
  } else {
    const { error } = await sb.auth.admin.updateUserById(id, {
      password: TEST_PASSWORD,
      app_metadata: { role: TEST_ADMIN.role },
      ban_duration: "none",
    });
    if (error) throw new Error(`${TEST_ADMIN.email}: ${error.message}`);
  }
  const { error } = await sb
    .from("profiles")
    .update({ nom: TEST_ADMIN.nom, role: TEST_ADMIN.role, actif: true, email: TEST_ADMIN.email })
    .eq("id", id);
  if (error) throw new Error(`profil ${TEST_ADMIN.email}: ${error.message}`);
  return id;
}

/** Blocks the temporary e2e admin from signing in (used when test data is kept). */
export async function deactivateTestAdmin() {
  const sb = serviceClient();
  const id = (await listAllUsers()).find((u) => u.email?.toLowerCase() === TEST_ADMIN.email)?.id;
  if (!id) return;
  await sb.from("profiles").update({ actif: false }).eq("id", id);
  const { error } = await sb.auth.admin.updateUserById(id, { ban_duration: "876000h" });
  if (error) throw new Error(`${TEST_ADMIN.email}: ${error.message}`);
}

export type TestData = {
  users: Record<TestAccountKey, string>;
  produits: Record<string, string>;
  pdv: Record<string, string>;
  camions: Record<string, string>;
};

async function upsertByName(table: string, row: Record<string, unknown>): Promise<string> {
  const sb = serviceClient();
  const { data: found, error: e1 } = await sb
    .from(table)
    .select("id")
    .eq("nom", row["nom"] as string)
    .eq("archived", false)
    .limit(1);
  if (e1) throw new Error(`${table}: ${e1.message}`);
  if (found?.[0]) {
    const { error } = await sb
      .from(table)
      .update(row)
      .eq("id", (found[0] as { id: string }).id);
    if (error) throw new Error(`${table}: ${error.message}`);
    return (found[0] as { id: string }).id;
  }
  const { data, error } = await sb.from(table).insert(row).select("id").single();
  if (error) throw new Error(`${table}: ${error.message}`);
  return (data as { id: string }).id;
}

export async function ensureTestData(users: Record<TestAccountKey, string>): Promise<TestData> {
  const sb = serviceClient();
  const out: TestData = { users, produits: {}, pdv: {}, camions: {} };

  for (const p of TEST_DATA.produits) {
    const id = await upsertByName("produits", {
      nom: p.nom,
      categorie: p.categorie,
      unite: p.unite,
      prix: p.prix,
    });
    out.produits[p.nom] = id;
    // Bring dépôt stock to the target through the stock function (keeps the movement history)
    const { data: s } = await sb
      .from("stock")
      .select("qte")
      .is("camion_id", null)
      .eq("produit_id", id)
      .maybeSingle();
    const delta = p.depot - ((s as { qte: number } | null)?.qte ?? 0);
    if (delta !== 0) {
      const { error } = await sb.rpc("_mouvement_stock", {
        p_type: "ajustement",
        p_produit_id: id,
        p_camion_id: null,
        p_delta: delta,
        p_motif: "Données de test",
        p_reference: "TEST",
      });
      if (error) throw new Error(`stock ${p.nom}: ${error.message}`);
    }
  }
  for (const p of TEST_DATA.pdv) out.pdv[p.nom] = await upsertByName("points_de_vente", { ...p });
  for (const c of TEST_DATA.camions) {
    out.camions[c.nom] = await upsertByName("camions", {
      nom: c.nom,
      immatriculation: c.immatriculation,
      livreur_id: users[c.livreur],
    });
  }
  return out;
}

export async function createTestUsersAndData() {
  const users = await ensureTestUsers();
  return ensureTestData(users);
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/create-test-users.ts")) {
  createTestUsersAndData()
    .then((d) => {
      console.log("Comptes de test :", Object.keys(d.users).join(", "));
      console.log("Produits :", Object.keys(d.produits).join(", "));
      console.log("Points de vente :", Object.keys(d.pdv).join(", "));
      console.log("Camions :", Object.keys(d.camions).join(", "));
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
