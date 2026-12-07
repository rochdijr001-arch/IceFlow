// In-memory Postgres (PGlite) with the Supabase pieces the migrations rely on (auth schema,
// anon/authenticated/service_role roles, auth.uid() from the JWT "sub" claim), then every
// migration of supabase/migrations applied in order. Each test file gets its own database.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const MIGRATIONS = resolve(__dirname, "../../supabase/migrations");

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

export async function createDb(opts: { upTo?: string } = {}): Promise<TestDb> {
  const pg = new PGlite();
  await pg.exec(SUPABASE_STUBS);
  const db = new TestDb(pg);
  for (const f of migrationFiles()) {
    if (opts.upTo && f > opts.upTo) break;
    await db.exec(readFileSync(resolve(MIGRATIONS, f), "utf8"));
  }
  return db;
}

export async function applyMigration(db: TestDb, file: string) {
  await db.exec(readFileSync(resolve(MIGRATIONS, file), "utf8"));
}

/**
 * Shared fixtures: an admin, two drivers each with a truck, a deactivated driver, two products,
 * 100 + 50 units in the depot, three clients (client 3 on no tournée).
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

/** Admin tournée for a driver, through the RPC; returns its id. */
export async function tournee(
  db: TestDb,
  admin: string,
  camion: string,
  livreur: string,
  pdvs: string[],
) {
  const [r] = await db.as<{ id: string }>(
    admin,
    `select public.enregistrer_tournee(null, $1, $2, 'Planifiée', $3::uuid[]) as id`,
    [camion, livreur, `{${pdvs.join(",")}}`],
  );
  return r!.id;
}
