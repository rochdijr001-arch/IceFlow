<p align="center"><img src="public/logo-mark.png" alt="IceFlow" width="96" /></p>

# IceFlow

Application interne de distribution de glaçons et de glaces : stock du dépôt et des camions,
bons de chargement, clients par zone, ventes, encaissements, dettes clients et clôtures de caisse.
Interface en français et en arabe (RTL), pensée pour le téléphone côté livreurs. Devise : dinar
tunisien (DT, 3 décimales).

## Rôles

Deux rôles seulement :

- **Administrateur** (propriétaire) : tableau de bord, historique des ventes (filtres, totaux,
  export CSV), points de vente, produits, stock, camions,
  zones, chargements (création des bons dépôt → camion, décision sur les écarts), clôtures,
  dettes clients, dépenses, fournisseurs, utilisateurs, paramètres (plafond des remises,
  acceptation automatique des chargements : le bon créé est confirmé aussitôt, dépôt → camion).
- **Livreur** : trois onglets seulement.
  **Vente** : il choisit une zone (modifiable à tout moment), touche un client de la liste, puis
  saisit les quantités, une remise éventuelle et le montant encaissé (ou encaisse une ancienne dette).
  **Camion** : les chargements à recevoir (le stock passe du dépôt au camion à la confirmation)
  et le stock du camion. **Clôture** : clôture de caisse. Sa « journée de caisse » s'ouvre toute seule
  à la première vente ou au premier encaissement, et se ferme par la clôture.

## Stack

TanStack Start + React, Tailwind, shadcn/ui, React Query, Supabase (Auth, Postgres + RLS,
fonctions RPC, Edge Function `admin-users`).

## Démarrage

```sh
bun install
cp .env.example .env   # renseigner l'URL et la clé anon/publishable Supabase
bun run dev            # http://localhost:8080
```

## Base de données

Les migrations sont dans `supabase/migrations/` (à appliquer dans l'ordre, par exemple via
Supabase → SQL Editor), puis les scripts numérotés de `supabase/sql-editor/` (voir son README). La fonction `supabase/functions/admin-users` gère la création des
comptes (clé service_role côté serveur uniquement). `supabase/seed.sql` contient des données
de démonstration.

## Vérifications

```sh
bun run build
bun run typecheck
bun run lint
bun run test           # tests unitaires (Vitest)
bun run test:e2e       # tests de bout en bout (Playwright) sur le projet Supabase
```

Les tests e2e nécessitent `SUPABASE_SERVICE_ROLE_KEY` dans `.env`. Ils créent leurs comptes
et données de test (`@iceflow.test`, noms « TEST »/« E2E ») puis les suppriment ; pour retirer
aussi les comptes de test : `bun scripts/cleanup-test-data.ts --accounts`.
