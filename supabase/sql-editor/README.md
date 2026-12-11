# SQL à coller dans Supabase → SQL Editor

Ces scripts complètent les migrations de `supabase/migrations/` (gérées par Lovable, non modifiées ici).
Appliquez-les **dans l'ordre**, après les migrations existantes. Chacun est dans une transaction
(`begin … commit`) et peut être relancé sans erreur.

| Fichier | Contenu |
|---|---|
| `01_zones_sans_tournees.sql` | Zones clients, retrait des tournées planifiées, journée de caisse automatique |
| `02_remise_vente.sql` | Table `parametres` (plafond des remises, 20 % par défaut), remise par vente calculée par le serveur |
| `03_date_heure_vente.sql` | Date et heure de vente : `created_at` (heure serveur), colonne `jour_tunis` (jour à Tunis) et fonction `jour_tunis()` pour les filtres et rapports |
| `05_historique_ventes.sql` | Historique des ventes (admin) : RPC `rechercher_ventes` (période en jours de Tunis, filtres livreur / camion / client / zone). L'étape 4 (interface livreur) n'a pas de SQL |
| `06_acceptation_auto_chargement.sql` | Réglage `parametres.chargement_auto_accepte` (désactivé par défaut) : un bon créé ou soumis par l'admin est validé puis confirmé aussitôt (dépôt → camion), audit `acceptation_auto`, colonne `bons_chargement.auto_confirme` |

`iceflow_v2_etapes_3_a_7.sql` regroupe les étapes 3 à 7 (fichiers 03, 05 et 06) en un seul script, dans une seule
transaction, à coller d'un bloc après les étapes 1 et 2. Il se relance sans erreur, y compris si les fichiers
03 à 06 ont déjà été appliqués un par un. Un test vérifie qu'il reste identique à ces fichiers.

Les tests SQL (`bun run test`) appliquent automatiquement les fichiers `NN_*.sql` de ce dossier
après les migrations, sur une base Postgres en mémoire.

Le seed de démonstration (`supabase/seed.sql`) suppose les étapes 01 à 03 appliquées.
