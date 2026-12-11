// In-memory Postgres (PGlite) with the Supabase pieces the migrations rely on (auth schema,
// anon/authenticated/service_role roles, auth.uid() from the JWT "sub" claim), then every
// migration of supabase/migrations applied in order, then the numbered SQL Editor steps of
// supabase/sql-editor (01_…, 02_…). Each test file gets its own database.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const MIGRATIONS = resolve(__dirname, "../../supabase/migrations");
const SQL_EDITOR = resolve(__dirname, "../../supabase/sql-editor");

/** Numbered SQL Editor steps (the combined iceflow_v2_etapes_3_a_7.sql is not a step). */
export const sqlEditorSteps = () =>
  readdirSync(SQL_EDITOR)
    .filter((f) => /^\d{2}_.*\.sql$/.test(f))
    .sort();

export const migrationFiles = () =>
  readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort();

const SUPABASE_STUBS = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text,
    raw_app_meta_data jsonb default '{}'::jsonb, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  grant execute on function auth.uid() to authenticated, anon;
  grant usage on schema public to authenticated, anon;
  alter default privileges in schema public grant all on tables to authenticated, anon;
  alter default privileges in schema public grant all on sequences to authenticated, anon;
`;

export type Row = Record<string, unknown>;

export class TestDb {
  constructor(readonly pg: PGlite) {}

  /** Runs SQL as the database owner (bypasses RLS). */
  async q<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pg.query<T>(sql, params)).rows;
  }

  async exec(sql: string) {
    await this.pg.exec(sql);
  }

  /** Runs SQL as a signed-in user (role authenticated, RLS on); uid null = anon. */
  async as<T = Row>(uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
    await this.pg.exec(
      uid
        ? `set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`
        : `set role anon; select set_config('request.jwt.claim.sub', '', false);`,
    );
    try {
      return (await this.pg.query<T>(sql, params)).rows;
    } finally {
      await this.pg.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
    }
  }

  /** Resolves to the error message, or throws if the statement succeeds. */
  async errorOf(
    uid: string | null | "owner",
    sql: string,
    params: unknown[] = [],
  ): Promise<string> {
    try {
      if (uid === "owner") await this.q(sql, params);
      else await this.as(uid, sql, params);
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error(`Expected an error for: ${sql}`);
  }

  /** Creates an account through auth.users (the profile trigger builds the profile). */
  async user(nom: string, role: "admin" | "livreur", actif = true): Promise<string> {
    const [u] = await this.q<{ id: string }>(
      `insert into auth.users (email, raw_app_meta_data, raw_user_meta_data) values ($1, $2, $3) returning id`,
      [`${nom.toLowerCase().replace(/\W+/g, ".")}@test.tn`, { role }, { nom }],
    );
    if (!actif) await this.q(`update public.profiles set actif = false where id = $1`, [u!.id]);
    return u!.id;
  }

  async stock(produitId: string, camionId: string | null) {
    const [s] = await this.q<{ qte: number; reserve: number }>(
      `select qte, reserve from public.stock where produit_id = $1 and camion_id is not distinct from $2`,
      [produitId, camionId],
    );
    return s ?? { qte: 0, reserve: 0 };
  }
}

/**
 * upTo: stop after this migration (SQL Editor steps skipped);
 * steps: false = migrations only, a file name = steps up to and including it.
 */
export async function createDb(
  opts: { upTo?: string; steps?: boolean | string } = {},
): Promise<TestDb> {
  const pg = new PGlite();
  await pg.exec(SUPABASE_STUBS);
  const db = new TestDb(pg);
  for (const f of migrationFiles()) {
    if (opts.upTo && f > opts.upTo) break;
    await db.exec(readFileSync(resolve(MIGRATIONS, f), "utf8"));
  }
  if (opts.upTo || opts.steps === false) return db;
  for (const f of sqlEditorSteps()) {
    if (typeof opts.steps === "string" && f > opts.steps) break;
    await applySqlEditorFile(db, f);
  }
  return db;
}

export async function applySqlEditorFile(db: TestDb, file: string) {
  await db.exec(readFileSync(resolve(SQL_EDITOR, file), "utf8"));
}

export async function applyMigration(db: TestDb, file: string) {
  await db.exec(readFileSync(resolve(MIGRATIONS, file), "utf8"));
}

/**
 * Shared fixtures: an admin, two drivers each with a truck, a deactivated driver, two products,
 * 100 + 50 units in the depot, three clients.
 */
export async function seed(db: TestDb) {
  const admin = await db.user("Admin", "admin");
  const liv1 = await db.user("Livreur Un", "livreur");
  const liv2 = await db.user("Livreur Deux", "livreur");
  const inactif = await db.user("Livreur Inactif", "livreur", false);
  const [p1, p2] = (
    await db.q<{ id: string }>(
      `insert into public.produits (nom, categorie, unite, prix) values
         ('Glaçons 2 kg', 'Glaçons', 'sac', 1.5), ('Glace vanille', 'Glaces', 'pièce', 0.755)
       returning id`,
    )
  ).map((r) => r.id) as [string, string];
  const [cam1, cam2] = (
    await db.q<{ id: string }>(
      `insert into public.camions (nom, livreur_id) values ('Camion 1', $1), ('Camion 2', $2) returning id`,
      [liv1, liv2],
    )
  ).map((r) => r.id) as [string, string];
  await db.exec(`
    select set_config('iceflow.in_rpc', 'on', false);
    select public._mouvement_stock('entree', '${p1}', null, 100, 'Init', 'TEST');
    select public._mouvement_stock('entree', '${p2}', null, 50, 'Init', 'TEST');
    select set_config('iceflow.in_rpc', 'off', false);
  `);
  const [c1, c2, c3] = (
    await db.q<{ id: string }>(
      `insert into public.points_de_vente (nom) values ('Client 1'), ('Client 2'), ('Client 3') returning id`,
    )
  ).map((r) => r.id) as [string, string, string];
  return { admin, liv1, liv2, inactif, p1, p2, cam1, cam2, c1, c2, c3 };
}

/** The driver's open cash day (the former « tournée » row), if any. */
export async function journeeOuverte(db: TestDb, livreur: string) {
  const [t] = await db.q<{ id: string; date: string; camion_id: string; statut: string }>(
    `select id, date::text as date, camion_id, statut from public.tournees
      where livreur_id = $1 and statut <> 'Terminée' and not archived
      order by date, created_at limit 1`,
    [livreur],
  );
  return t;
}
