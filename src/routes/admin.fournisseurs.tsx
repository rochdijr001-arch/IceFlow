import { createFileRoute } from "@tanstack/react-router";
import { CrudPage } from "@/components/CrudPage";
import { useFournisseurs } from "@/lib/queries";
import type { Fournisseur } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/fournisseurs")({
  head: pageHead("Fournisseurs", "Annuaire des fournisseurs."),
  component: Page,
});

function Page() {
  const { rows, save, remove } = useFournisseurs();
  return (
    <CrudPage<Fournisseur>
      title="Fournisseurs"
      addLabel="Nouveau fournisseur"
      rows={rows}
      onSave={save}
      onDelete={remove}
      columns={[
        { key: "nom", label: "Nom", render: (r) => <span className="font-medium">{r.nom}</span> },
        { key: "contact", label: "Contact" },
        { key: "telephone", label: "Téléphone", className: "whitespace-nowrap" },
        { key: "produit", label: "Fourniture" },
      ]}
      fields={[
        { key: "nom", label: "Nom" },
        { key: "contact", label: "Contact" },
        { key: "telephone", label: "Téléphone" },
        { key: "produit", label: "Fourniture" },
      ]}
    />
  );
}
