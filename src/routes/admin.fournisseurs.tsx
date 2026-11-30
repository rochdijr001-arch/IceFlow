import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CrudPage } from "@/components/CrudPage";
import { useFournisseurs } from "@/lib/queries";
import type { Fournisseur } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/fournisseurs")({
  head: pageHead("fournisseurs"),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const { rows, save, remove } = useFournisseurs();
  return (
    <CrudPage<Fournisseur>
      title={t("fournisseurs.title")}
      addLabel={t("fournisseurs.add")}
      rows={rows}
      onSave={save}
      onDelete={remove}
      columns={[
        {
          key: "nom",
          label: t("common.name"),
          render: (r) => <span className="font-medium">{r.nom}</span>,
        },
        { key: "contact", label: t("common.contact") },
        { key: "telephone", label: t("common.phone"), className: "whitespace-nowrap" },
        { key: "produit", label: t("fournisseurs.supply") },
      ]}
      fields={[
        { key: "nom", label: t("common.name") },
        { key: "contact", label: t("common.contact") },
        { key: "telephone", label: t("common.phone") },
        { key: "produit", label: t("fournisseurs.supply") },
      ]}
    />
  );
}
