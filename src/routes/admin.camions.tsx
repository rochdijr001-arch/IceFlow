import { createFileRoute } from "@tanstack/react-router";
import { CrudPage } from "@/components/CrudPage";
import { useCamionsCrud, useProfiles } from "@/lib/queries";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/camions")({
  head: pageHead("Camions", "Flotte de camions et livreurs attitrés."),
  component: Page,
});

type Row = { id: string; nom: string; immatriculation: string; livreur: string };
const AUCUN = "Aucun";

function Page() {
  const { rows, save, remove } = useCamionsCrud();
  const { profiles } = useProfiles();
  const livreurs = profiles.filter((p) => p.role === "livreur" && p.actif);
  const view: Row[] = rows.map((c) => ({
    id: c.id,
    nom: c.nom,
    immatriculation: c.immatriculation,
    livreur: profiles.find((p) => p.id === c.livreurId)?.nom ?? AUCUN,
  }));
  const onSave = (r: Row) =>
    save({
      id: r.id,
      nom: r.nom,
      immatriculation: r.immatriculation,
      livreurId: livreurs.find((l) => l.nom === r.livreur)?.id ?? null,
    });
  return (
    <CrudPage<Row>
      title="Camions"
      subtitle={`${rows.length} camions`}
      addLabel="Nouveau camion"
      rows={view}
      onSave={onSave}
      onDelete={remove}
      columns={[
        {
          key: "nom",
          label: "Camion",
          render: (r) => <span className="font-medium">{r.nom}</span>,
        },
        { key: "immatriculation", label: "Immatriculation", className: "whitespace-nowrap" },
        { key: "livreur", label: "Livreur attitré" },
      ]}
      fields={[
        { key: "nom", label: "Nom" },
        { key: "immatriculation", label: "Immatriculation" },
        {
          key: "livreur",
          label: "Livreur attitré",
          type: "select",
          options: [AUCUN, ...livreurs.map((l) => l.nom)],
        },
      ]}
    />
  );
}
