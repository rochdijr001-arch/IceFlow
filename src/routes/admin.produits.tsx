import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CrudPage } from "@/components/CrudPage";
import { useProduits } from "@/lib/queries";
import type { Produit } from "@/lib/types";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/produits")({
  head: pageHead("produits"),
  component: Page,
});

// Stored values stay in French (database); only their labels are translated
const CATEGORIES = ["Glaçons", "Glaces"] as const;

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { rows, save, remove } = useProduits();
  return (
    <CrudPage<Produit>
      title={t("produits.title")}
      subtitle={t("produits.subtitle")}
      addLabel={t("produits.add")}
      rows={rows}
      onSave={save}
      onDelete={remove}
      columns={[
        {
          key: "nom",
          label: t("common.product"),
          render: (r) => <span className="font-medium">{r.nom}</span>,
        },
        {
          key: "categorie",
          label: t("common.category"),
          render: (r) => (
            <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-foreground">
              {t(`categorie.${r.categorie}`, { defaultValue: r.categorie })}
            </span>
          ),
        },
        { key: "unite", label: t("produits.unit") },
        {
          key: "prix",
          label: t("produits.price"),
          className: "text-end whitespace-nowrap",
          render: (r) => fmt.money(r.prix),
        },
      ]}
      fields={[
        { key: "nom", label: t("common.name") },
        {
          key: "categorie",
          label: t("common.category"),
          type: "select",
          options: CATEGORIES.map((c) => ({ value: c, label: t(`categorie.${c}`) })),
        },
        { key: "unite", label: t("produits.unit") },
        { key: "prix", label: t("produits.priceField"), type: "money" },
      ]}
    />
  );
}
