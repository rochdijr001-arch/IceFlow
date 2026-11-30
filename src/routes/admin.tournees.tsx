import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { CrudPage, StatusBadge } from "@/components/CrudPage";
import { useCamions, usePointsDeVente, useProfiles, useTournees } from "@/lib/queries";
import type { Tournee, TourneeStatut } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/tournees")({
  head: pageHead("Tournées", "Planification des tournées de livraison."),
  component: Page,
});

type Row = {
  id: string;
  date: string;
  camion: string;
  livreur: string;
  pdvs: string;
  statut: TourneeStatut;
};

function Page() {
  const { camions } = useCamions();
  const { rows: pointsDeVente } = usePointsDeVente();
  const { profiles } = useProfiles();
  const { rows, save, remove } = useTournees();
  const livreurs = profiles.filter((p) => p.role === "livreur" && p.actif);
  const camionNom = (id: string) => camions.find((c) => c.id === id)?.nom ?? "";
  const view: Row[] = rows.map((t: Tournee) => ({
    id: t.id,
    date: t.date,
    livreur: t.livreur,
    statut: t.statut,
    camion: camionNom(t.camionId),
    pdvs: t.pdvIds
      .map((id) => pointsDeVente.find((p) => p.id === id)?.nom ?? "")
      .filter(Boolean)
      .join(", "),
  }));
  const onSave = async (r: Row) => {
    const names = r.pdvs
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const pdvIds = names.map(
      (n) => pointsDeVente.find((p) => p.nom.toLowerCase() === n.toLowerCase())?.id,
    );
    const inconnus = names.filter((_, i) => !pdvIds[i]);
    const camionId = camions.find((c) => c.nom === r.camion)?.id;
    const livreurId = livreurs.find((u) => u.nom === r.livreur)?.id;
    if (!camionId || !livreurId) {
      toast.error("Choisissez un camion et un livreur");
      throw new Error("invalid");
    }
    if (inconnus.length) {
      toast.error(`Point(s) de vente inconnu(s) : ${inconnus.join(", ")}`);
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
      title="Tournées"
      addLabel="Nouvelle tournée"
      rows={view}
      onSave={onSave}
      onDelete={remove}
      columns={[
        { key: "date", label: "Date", className: "whitespace-nowrap" },
        { key: "camion", label: "Camion" },
        {
          key: "livreur",
          label: "Livreur",
          render: (r) => <span className="font-medium">{r.livreur}</span>,
        },
        { key: "pdvs", label: "Points de vente" },
        { key: "statut", label: "Statut", render: (r) => <StatusBadge value={r.statut} /> },
      ]}
      fields={[
        { key: "date", label: "Date", type: "date" },
        { key: "camion", label: "Camion", type: "select", options: camions.map((c) => c.nom) },
        { key: "livreur", label: "Livreur", type: "select", options: livreurs.map((u) => u.nom) },
        { key: "pdvs", label: "Points de vente (séparés par des virgules)" },
        {
          key: "statut",
          label: "Statut",
          type: "select",
          options: ["Planifiée", "En cours", "Terminée"],
        },
      ]}
    />
  );
}
