# Iceflow Route And Stock

Build a frontend-only React + Tailwind + shadcn app called "IceFlow" with no backend. Use mock data in local state. The UI is fully in French and responsive (drivers use phones). Icy blue/white theme, currency DA.

Login page with a role selector: Administrateur, Chargeur, Livreur. Each role gets its own menu.

Administrateur (sidebar):
- Tableau de bord: KPI cards (ventes jour/mois, encaissements, dettes clients, dépenses) and a sales chart
- Points de vente (table + form: nom, responsable, téléphone, adresse, solde)
- Produits (Glaçons/Glaces, unité, prix)
- Stock dépôt et camions
- Tournées (camion, livreur, points de vente, statut)
- Dettes clients, Dépenses, Fournisseurs
- Utilisateurs

Chargeur: list of loading slips. For each one, enter loaded quantities next to planned ones, then a "Valider le chargement" button. Gaps show in red.

Livreur (mobile, bottom nav): Ma tournée, Mon camion (stock), Nouvelle vente (pick a point of sale, +/- quantities, auto total, cash received, receipt), Clôturer la tournée (summary of sales, cash, remaining stock).

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/131c1fa6-9ca2-48ad-9fb8-d18356ef0647).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
