import { createFileRoute } from "@tanstack/react-router";
import { CrudPage } from "@/components/CrudPage";
import { useDepenses } from "@/lib/queries";
import { formatDA, type Depense } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/depenses")({
  head: pageHead("Dépenses", "Suivi des dépenses de l'entreprise."),
  component: Page,
});

function Page() {
  const { rows, save, remove } = useDepenses();
  const total = rows.reduce((a, d) => a + d.montant, 0);
  return (
    <CrudPage<Depense>
      title="Dépenses"
      subtitle={`Total : ${formatDA(total)}`}
      addLabel="Nouvelle dépense"
      rows={rows}
      onSave={save}
      onDelete={remove}
      columns={[
        { key: "date", label: "Date", className: "whitespace-nowrap" },
        {
          key: "libelle",
          label: "Libellé",
          render: (r) => <span className="font-medium">{r.libelle}</span>,
        },
        { key: "categorie", label: "Catégorie" },
        {
          key: "montant",
          label: "Montant",
          className: "text-right whitespace-nowrap",
          render: (r) => formatDA(r.montant),
        },
      ]}
      fields={[
        { key: "date", label: "Date", type: "date" },
        { key: "libelle", label: "Libellé" },
        {
          key: "categorie",
          label: "Catégorie",
          type: "select",
          options: ["Carburant", "Énergie", "Maintenance", "Salaires", "Emballages", "Autre"],
        },
        { key: "montant", label: "Montant (DA)", type: "number" },
      ]}
    />
  );
}
