import { createFileRoute } from "@tanstack/react-router";
import { CrudPage } from "@/components/CrudPage";
import { useProduits } from "@/lib/queries";
import { formatDA, type Produit } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/produits")({
  head: pageHead("Produits", "Catalogue de glaçons et glaces."),
  component: Page,
});

function Page() {
  const { rows, save, remove } = useProduits();
  return (
    <CrudPage<Produit>
      title="Produits"
      subtitle="Glaçons et glaces"
      addLabel="Nouveau produit"
      rows={rows}
      onSave={save}
      onDelete={remove}
      columns={[
        {
          key: "nom",
          label: "Produit",
          render: (r) => <span className="font-medium">{r.nom}</span>,
        },
        {
          key: "categorie",
          label: "Catégorie",
          render: (r) => (
            <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-foreground">
              {r.categorie}
            </span>
          ),
        },
        { key: "unite", label: "Unité" },
        {
          key: "prix",
          label: "Prix",
          className: "text-right whitespace-nowrap",
          render: (r) => formatDA(r.prix),
        },
      ]}
      fields={[
        { key: "nom", label: "Nom" },
        { key: "categorie", label: "Catégorie", type: "select", options: ["Glaçons", "Glaces"] },
        { key: "unite", label: "Unité" },
        { key: "prix", label: "Prix (DA)", type: "number" },
      ]}
    />
  );
}
