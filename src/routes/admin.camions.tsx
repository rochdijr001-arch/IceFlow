import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CrudPage } from "@/components/CrudPage";
import { useCamionsCrud, useProfiles } from "@/lib/queries";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/camions")({
  head: pageHead("camions"),
  component: Page,
});

/** `livreur` holds the driver id ("none" = no assigned driver); the table shows the name. */
type Row = { id: string; nom: string; immatriculation: string; livreur: string };
const NONE = "none";

function Page() {
  const { t } = useTranslation();
  const { rows, save, remove } = useCamionsCrud();
  const { profiles } = useProfiles();
  const livreurs = profiles.filter((p) => p.role === "livreur" && p.actif);
  const view: Row[] = rows.map((c) => ({
    id: c.id,
    nom: c.nom,
    immatriculation: c.immatriculation,
    livreur: c.livreurId ?? NONE,
  }));
  const onSave = (r: Row) =>
    save({
      id: r.id,
      nom: r.nom,
      immatriculation: r.immatriculation,
      livreurId: livreurs.some((l) => l.id === r.livreur) ? r.livreur : null,
    });
  return (
    <CrudPage<Row>
      title={t("camions.title")}
      subtitle={t("camions.count", { n: rows.length })}
      addLabel={t("camions.add")}
      rows={view}
      onSave={onSave}
      onDelete={remove}
      columns={[
        {
          key: "nom",
          label: t("common.truck"),
          render: (r) => <span className="font-medium">{r.nom}</span>,
        },
        { key: "immatriculation", label: t("camions.plate"), className: "whitespace-nowrap" },
        {
          key: "livreur",
          label: t("camions.assignedDriver"),
          render: (r) => profiles.find((p) => p.id === r.livreur)?.nom ?? t("common.none"),
        },
      ]}
      fields={[
        { key: "nom", label: t("common.name") },
        { key: "immatriculation", label: t("camions.plate") },
        {
          key: "livreur",
          label: t("camions.assignedDriver"),
          type: "select",
          options: [
            { value: NONE, label: t("common.none") },
            ...livreurs.map((l) => ({ value: l.id, label: l.nom })),
          ],
        },
      ]}
    />
  );
}
