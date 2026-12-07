import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CrudPage, StatusBadge } from "@/components/CrudPage";
import { useCamions, usePointsDeVente, useProfiles, useTournees } from "@/lib/queries";
import type { Tournee, TourneeStatut } from "@/lib/types";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/tournees")({
  head: pageHead("tournees"),
  component: Page,
});

/** `camion` and `livreur` hold ids (select values); the table shows names. */
type Row = {
  id: string;
  date: string;
  camion: string;
  livreur: string;
  pdvs: string;
  statut: TourneeStatut;
};
// "Terminée" is set only by the driver's cash closing (enforced by the database)
const STATUTS: TourneeStatut[] = ["Planifiée", "En cours"];

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { camions } = useCamions();
  const { rows: pointsDeVente } = usePointsDeVente();
  const { profiles } = useProfiles();
  const { rows, save, remove } = useTournees();
  const livreurs = profiles.filter((p) => p.role === "livreur" && p.actif);
  const view: Row[] = rows.map((tr: Tournee) => ({
    id: tr.id,
    date: tr.date,
    livreur: tr.livreurId,
    statut: tr.statut,
    camion: tr.camionId,
    pdvs: tr.pdvIds
      .map((id) => pointsDeVente.find((p) => p.id === id)?.nom ?? "")
      .filter(Boolean)
      .join(", "),
  }));
  const onSave = async (r: Row) => {
    // Accept the Latin comma and the Arabic comma "،" between point-of-sale names
    const names = r.pdvs
      .split(/[,،]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const pdvIds = names.map(
      (n) => pointsDeVente.find((p) => p.nom.toLowerCase() === n.toLowerCase())?.id,
    );
    const inconnus = names.filter((_, i) => !pdvIds[i]);
    const camionId = camions.find((c) => c.id === r.camion)?.id;
    const livreurId = livreurs.find((u) => u.id === r.livreur)?.id;
    if (!camionId || !livreurId) {
      toast.error(t("tournees.toastChooseTruckDriver"));
      throw new Error("invalid");
    }
    if (inconnus.length) {
      toast.error(t("tournees.toastUnknownPdv", { names: inconnus.join(", ") }));
      throw new Error("invalid");
    }
    await save({
      id: r.id,
      camionId,
      livreurId,
      statut: r.statut || "Planifiée",
      pdvIds: pdvIds as string[],
      ...(r.date ? { date: r.date } : {}),
    });
  };
  return (
    <CrudPage<Row>
      title={t("tournees.title")}
      addLabel={t("tournees.add")}
      rows={view}
      onSave={onSave}
      onDelete={remove}
      columns={[
        {
          key: "date",
          label: t("common.date"),
          className: "whitespace-nowrap",
          render: (r) => fmt.date(r.date),
        },
        {
          key: "camion",
          label: t("common.truck"),
          render: (r) => camions.find((c) => c.id === r.camion)?.nom ?? "",
        },
        {
          key: "livreur",
          label: t("common.driver"),
          render: (r) => (
            <span className="font-medium">
              {profiles.find((p) => p.id === r.livreur)?.nom ?? ""}
            </span>
          ),
        },
        { key: "pdvs", label: t("tournees.pdvs") },
        {
          key: "statut",
          label: t("common.status"),
          render: (r) => <StatusBadge value={r.statut} />,
        },
      ]}
      fields={[
        { key: "date", label: t("common.date"), type: "date" },
        {
          key: "camion",
          label: t("common.truck"),
          type: "select",
          options: camions.map((c) => ({ value: c.id, label: c.nom })),
        },
        {
          key: "livreur",
          label: t("common.driver"),
          type: "select",
          options: livreurs.map((u) => ({ value: u.id, label: u.nom })),
        },
        { key: "pdvs", label: t("tournees.pdvsField") },
        {
          key: "statut",
          label: t("common.status"),
          type: "select",
          options: STATUTS.map((s) => ({ value: s, label: t(`statut.${s}`) })),
        },
      ]}
    />
  );
}
