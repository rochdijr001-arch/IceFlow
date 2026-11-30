import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CrudPage } from "@/components/CrudPage";
import { usePointsDeVente } from "@/lib/queries";
import type { PointDeVente } from "@/lib/types";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/points-de-vente")({
  head: pageHead("pdv"),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { rows, save, remove } = usePointsDeVente();
  return (
    <CrudPage<PointDeVente>
      title={t("pdv.title")}
      subtitle={t("pdv.count", { n: rows.length })}
      addLabel={t("pdv.add")}
      rows={rows}
      onSave={save}
      onDelete={remove}
      columns={[
        {
          key: "nom",
          label: t("common.name"),
          render: (r) => <span className="font-medium">{r.nom}</span>,
        },
        { key: "responsable", label: t("pdv.manager") },
        { key: "telephone", label: t("common.phone"), className: "whitespace-nowrap" },
        { key: "adresse", label: t("common.address") },
        {
          key: "solde",
          label: t("pdv.balance"),
          className: "text-end whitespace-nowrap",
          render: (r) => (
            <span className={r.solde > 0 ? "font-semibold text-destructive" : "text-success"}>
              {fmt.money(r.solde)}
            </span>
          ),
        },
      ]}
      fields={[
        { key: "nom", label: t("common.name") },
        { key: "responsable", label: t("pdv.manager") },
        { key: "telephone", label: t("common.phone") },
        { key: "adresse", label: t("common.address") },
        { key: "solde", label: t("pdv.balanceField"), type: "money" },
      ]}
    />
  );
}
