# SQL à coller dans Supabase → SQL Editor

Ces scripts complètent les migrations de `supabase/migrations/` (gérées par Lovable, non modifiées ici).
Appliquez-les **dans l'ordre**, après les migrations existantes. Chacun est dans une transaction
(`begin … commit`) et peut être relancé sans erreur.

| Fichier | Contenu |
|---|---|
| `01_zones_sans_tournees.sql` | Zones clients, retrait des tournées planifiées, journée de caisse automatique |
| `02_remise_vente.sql` | Table `parametres` (plafond des remises, 20 % par défaut), remise par vente calculée par le serveur |

`iceflow_v2_complet.sql` (ajouté à la fin) regroupera toutes les étapes en un seul script.

Les tests SQL (`bun run test`) appliquent automatiquement les fichiers `NN_*.sql` de ce dossier
après les migrations, sur une base Postgres en mémoire.
