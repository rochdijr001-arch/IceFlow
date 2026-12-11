import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CrudPage } from "@/components/CrudPage";
import { usePointsDeVente, useZones } from "@/lib/queries";
import type { Zone } from "@/lib/types";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/zones")({
  head: pageHead("zones"),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { rows, save, remove } = useZones();
  const { rows: clients } = usePointsDeVente();
  const nbClients = (id: string) => clients.filter((c) => c.zoneId === id).length;
  return (
    <CrudPage<Zone>
      title={t("zones.title")}
      subtitle={t("zones.count", { n: rows.length })}
      addLabel={t("zones.add")}
      rows={rows}
      onSave={save}
      onDelete={remove}
      columns={[
        {
          key: "nom",
          label: t("common.name"),
          render: (r) => <span className="font-medium">{r.nom}</span>,
        },
        {
          key: "nomAr",
          label: t("zones.nameAr"),
          render: (r) => (
            <span dir="rtl" lang="ar">
              {r.nomAr || t("common.dash")}
            </span>
          ),
        },
        {
          key: "clients",
          label: t("zones.clients"),
          className: "text-end",
          render: (r) => fmt.number(nbClients(r.id)),
        },
      ]}
      fields={[
        { key: "nom", label: t("common.name"), placeholder: "Monastir" },
        { key: "nomAr", label: t("zones.nameAr"), placeholder: "المنستير" },
      ]}
    />
  );
}
