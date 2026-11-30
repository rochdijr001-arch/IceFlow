// Shared helpers for test scripts. Server-side only: uses the service role key and the
// Supabase access token from .env (both gitignored, never shipped to the browser).
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const envFile = resolve(process.cwd(), ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variable manquante dans .env : ${name}`);
  return v;
}

export const SUPABASE_URL = requireEnv("VITE_SUPABASE_URL");
export const ANON_KEY = requireEnv("VITE_SUPABASE_ANON_KEY");
export const projectRef = new URL(SUPABASE_URL).hostname.split(".")[0] as string;

let _service: SupabaseClient | null = null;
/** Service-role client: bypasses RLS. Never import this from src/. */
export function serviceClient(): SupabaseClient {
  _service ??= createClient(SUPABASE_URL, requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _service;
}

/** Runs SQL as the database owner through the Supabase Management API (needs SUPABASE_ACCESS_TOKEN). */
export async function runSql<T = Record<string, unknown>>(query: string): Promise<T[]> {
  const res = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requireEnv("SUPABASE_ACCESS_TOKEN")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`SQL ${res.status}: ${text.slice(0, 2000)}`);
  return (text ? JSON.parse(text) : []) as T[];
}

export const TEST_PASSWORD = "Test1234!";
export const TEST_DOMAIN = "@iceflow.test";

export const TEST_ACCOUNTS = [
  { key: "chargeur", email: `test-chargeur${TEST_DOMAIN}`, nom: "TEST Chargeur", role: "chargeur" },
  { key: "livreur1", email: `test-livreur1${TEST_DOMAIN}`, nom: "TEST Livreur 1", role: "livreur" },
  { key: "livreur2", email: `test-livreur2${TEST_DOMAIN}`, nom: "TEST Livreur 2", role: "livreur" },
  { key: "livreur3", email: `test-livreur3${TEST_DOMAIN}`, nom: "TEST Livreur 3", role: "livreur" },
  { key: "livreur4", email: `test-livreur4${TEST_DOMAIN}`, nom: "TEST Livreur 4", role: "livreur" },
] as const;
export type TestAccountKey = (typeof TEST_ACCOUNTS)[number]["key"];

/**
 * Admin used by the e2e tests only. It exists only during a test run: global setup creates it,
 * the final cleanup deletes it (it is not in the cleanup's keep list), and if the data is kept
 * for debugging it is deactivated instead. The real admin account is never used or modified.
 */
export const TEST_ADMIN = {
  email: `test-admin${TEST_DOMAIN}`,
  nom: "TEST Admin",
  role: "admin",
} as const;

/** Fixed test data. Every test row is named with a "TEST " or "E2E " prefix so cleanup can find it. */
export const TEST_DATA = {
  produits: [
    { nom: "TEST Glaçons 2 kg", categorie: "Glaçons", unite: "sac", prix: 150, depot: 500 },
    {
      nom: "TEST Glace vanille",
      categorie: "Glaces",
      unite: "carton (24)",
      prix: 1800,
      depot: 100,
    },
  ],
  pdv: [
    {
      nom: "TEST Client 1",
      responsable: "Client Un",
      telephone: "0550 00 00 01",
      adresse: "Alger",
      solde: 0,
    },
    {
      nom: "TEST Client 2",
      responsable: "Client Deux",
      telephone: "0550 00 00 02",
      adresse: "Alger",
      solde: 5000,
    }, // old debt
    {
      nom: "TEST Client 3",
      responsable: "Client Trois",
      telephone: "0550 00 00 03",
      adresse: "Blida",
      solde: 0,
    },
  ],
  camions: [1, 2, 3, 4].map((n) => ({
    nom: `TEST Camion ${n}`,
    immatriculation: `0000${n}-126-16`,
    livreur: `livreur${n}` as TestAccountKey,
  })),
};
