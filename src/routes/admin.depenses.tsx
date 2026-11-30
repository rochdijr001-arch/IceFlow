import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CrudPage } from "@/components/CrudPage";
import { useDepenses } from "@/lib/queries";
import type { Depense } from "@/lib/types";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/depenses")({
  head: pageHead("depenses"),
  component: Page,
});

// Stored values stay in French (database); only their labels are translated
const CATEGORIES = ["Carburant", "Énergie", "Maintenance", "Salaires", "Emballages", "Autre"];

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { rows, save, remove } = useDepenses();
  const total = rows.reduce((a, d) => a + d.montant, 0);
  return (
    <CrudPage<Depense>
      title={t("depenses.title")}
      subtitle={t("depenses.total", { amount: fmt.money(total) })}
      addLabel={t("depenses.add")}
      rows={rows}
      onSave={save}
      onDelete={remove}
      columns={[
        {
          key: "date",
          label: t("common.date"),
          className: "whitespace-nowrap",
          render: (r) => (r.date ? fmt.date(r.date) : ""),
        },
        {
          key: "libelle",
          label: t("depenses.label"),
          render: (r) => <span className="font-medium">{r.libelle}</span>,
        },
        {
          key: "categorie",
          label: t("common.category"),
          render: (r) => t(`depenseCat.${r.categorie}`, { defaultValue: r.categorie }),
        },
        {
          key: "montant",
          label: t("common.amount"),
          className: "text-end whitespace-nowrap",
          render: (r) => fmt.money(r.montant),
        },
      ]}
      fields={[
        { key: "date", label: t("common.date"), type: "date" },
        { key: "libelle", label: t("depenses.label") },
        {
          key: "categorie",
          label: t("common.category"),
          type: "select",
          options: CATEGORIES.map((c) => ({ value: c, label: t(`depenseCat.${c}`) })),
        },
        { key: "montant", label: t("depenses.amountField"), type: "money" },
      ]}
    />
  );
}
