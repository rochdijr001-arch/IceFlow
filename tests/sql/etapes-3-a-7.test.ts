// @vitest-environment node
// iceflow_v2_etapes_3_a_7.sql : le script unique (étapes 3 à 7) s'applique après les étapes 1-2,
// se relance sans erreur, et reprend exactement le contenu des fichiers 03, 05 et 06.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { applySqlEditorFile, createDb, seed } from "./db";

const DIR = resolve(__dirname, "../../supabase/sql-editor");
const COMBINE = "iceflow_v2_etapes_3_a_7.sql";
const corps = (file: string) => {
  const s = readFileSync(resolve(DIR, file), "utf8").replace(/\r\n/g, "\n");
  return s.slice(s.indexOf("begin;\n") + 7, s.lastIndexOf("commit;")).trim();
};

describe("script unique des étapes 3 à 7", () => {
  it("contient les étapes 03, 05 et 06 telles quelles", () => {
    const tout = readFileSync(resolve(DIR, COMBINE), "utf8").replace(/\r\n/g, "\n");
    for (const f of [
      "03_date_heure_vente.sql",
      "05_historique_ventes.sql",
      "06_acceptation_auto_chargement.sql",
    ])
      expect(tout, f).toContain(corps(f));
  });

  it("s'applique après les étapes 1-2, deux fois de suite, puis tout fonctionne", async () => {
    const db = await createDb({ steps: "02_remise_vente.sql" });
    await applySqlEditorFile(db, COMBINE);
    await applySqlEditorFile(db, COMBINE);
    const f = await seed(db);
    await db.exec(`
      select set_config('iceflow.in_rpc', 'on', false);
      select public._mouvement_stock('chargement', '${f.p1}', '${f.cam1}', 5, 'T', 'T');
      select set_config('iceflow.in_rpc', 'off', false);
    `);
    await db.as(f.liv1, `select public.enregistrer_vente($1, $2::jsonb, 0)`, [
      f.c1,
      JSON.stringify([{ produit_id: f.p1, qte: 1 }]),
    ]);
    const [h] = await db.as<{ n: number }>(
      f.admin,
      `select count(*)::int as n from public.rechercher_ventes(public.jour_tunis(now()), public.jour_tunis(now()))`,
    );
    expect(h!.n).toBe(1);
    await db.as(f.admin, `update public.parametres set chargement_auto_accepte = true where id`);
    const [b] = await db.as<{ statut: string }>(
      f.admin,
      `select statut from public.creer_bon($1, $2::jsonb)`,
      [f.cam1, JSON.stringify([{ produit_id: f.p1, prevu: 2 }])],
    );
    expect(b!.statut).toBe("confirmed_by_driver");
    // Re-run with data and the setting on: nothing lost
    await applySqlEditorFile(db, COMBINE);
    const [p] = await db.q<{ v: boolean }>(
      `select chargement_auto_accepte as v from public.parametres`,
    );
    expect(p!.v).toBe(true);
  }, 60_000);

  it("s'applique aussi sur une base où les fichiers 03 à 06 sont déjà passés", async () => {
    const db = await createDb();
    await applySqlEditorFile(db, COMBINE);
  }, 60_000);

  it("refuse clairement de s'appliquer sans les étapes 1 et 2", async () => {
    const db = await createDb({ steps: false });
    await expect(applySqlEditorFile(db, COMBINE)).rejects.toThrow(
      /Appliquez d'abord les étapes 1 et 2/,
    );
  }, 60_000);
});
