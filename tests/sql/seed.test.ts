// supabase/seed.sql (démo) doit passer sur une base à jour (migrations + étapes SQL Editor),
// et se relancer sans erreur.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, type TestDb } from "./db";

const SEED = readFileSync(resolve(__dirname, "../../supabase/seed.sql"), "utf8");
let db: TestDb;

beforeAll(async () => {
  db = await createDb();
  await db.user("Admin Démo", "admin");
  await db.user("Karim Saadi", "livreur");
  await db.user("Mourad Belkacem", "livreur");
});

describe("seed de démonstration", () => {
  it("crée zones, clients rattachés, journées de caisse, bons et une vente", async () => {
    await db.exec(SEED);
    const [c] = await db.q<Record<string, number>>(`
      select (select count(*) from public.zones)::int as zones,
             (select count(*) from public.points_de_vente where zone_id is not null)::int as pdv_zone,
             (select count(*) from public.tournees where statut = 'En cours')::int as journees,
             (select count(*) from public.bons_chargement)::int as bons,
             (select count(*) from public.ventes where jour_tunis is not null)::int as ventes`);
    expect(c).toEqual({ zones: 3, pdv_zone: 5, journees: 2, bons: 3, ventes: 1 });
  });

  it("se relance sans erreur ni doublon", async () => {
    await db.exec(SEED);
    const [c] = await db.q<{ n: number }>(`select count(*)::int as n from public.ventes`);
    expect(c!.n).toBe(1);
  });
});
