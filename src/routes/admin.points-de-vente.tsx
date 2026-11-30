import { createFileRoute } from "@tanstack/react-router";
import { CrudPage } from "@/components/CrudPage";
import { usePointsDeVente } from "@/lib/queries";
import { formatDA, type PointDeVente } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/points-de-vente")({
  head: pageHead("Points de vente", "Gérez vos clients et leurs soldes."),
  component: Page,
});

function Page() {
  const { rows, save, remove } = usePointsDeVente();
  return (
    <CrudPage<PointDeVente>
      title="Points de vente"
      subtitle={`${rows.length} clients`}
      addLabel="Nouveau point de vente"
      rows={rows}
      onSave={save}
      onDelete={remove}
      columns={[
        { key: "nom", label: "Nom", render: (r) => <span className="font-medium">{r.nom}</span> },
        { key: "responsable", label: "Responsable" },
        { key: "telephone", label: "Téléphone", className: "whitespace-nowrap" },
        { key: "adresse", label: "Adresse" },
        {
          key: "solde",
          label: "Solde",
          className: "text-right whitespace-nowrap",
          render: (r) => (
            <span className={r.solde > 0 ? "font-semibold text-destructive" : "text-success"}>
              {formatDA(r.solde)}
            </span>
          ),
        },
      ]}
      fields={[
        { key: "nom", label: "Nom" },
        { key: "responsable", label: "Responsable" },
        { key: "telephone", label: "Téléphone" },
        { key: "adresse", label: "Adresse" },
        { key: "solde", label: "Solde (DA)", type: "number" },
      ]}
    />
  );
}
