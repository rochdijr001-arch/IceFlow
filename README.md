<p align="center"><img src="public/logo-mark.png" alt="IceFlow" width="96" /></p>

# IceFlow

Application interne de distribution de glaçons et de glaces : stock du dépôt et des camions,
bons de chargement, tournées, ventes, encaissements, dettes clients et clôtures de caisse.
Interface en français, pensée pour le téléphone côté livreurs. Devise : DA.

## Rôles

Deux rôles seulement :

- **Administrateur** (propriétaire) : tableau de bord, points de vente, produits, stock, camions,
  chargements (création des bons dépôt → camion, décision sur les écarts), tournées, clôtures,
  dettes clients, dépenses, fournisseurs, utilisateurs.
- **Livreur** : sa tournée, son camion, réception des chargements (confirme les quantités reçues ;
  le stock passe du dépôt au camion à cette confirmation), ventes, encaissement de dettes, clôture.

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
Supabase → SQL Editor). La fonction `supabase/functions/admin-users` gère la création des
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
