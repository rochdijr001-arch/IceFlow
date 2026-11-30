import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CrudPage } from "@/components/CrudPage";
import { useUtilisateurs } from "@/lib/queries";
import type { Role, Utilisateur } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/utilisateurs")({
  head: pageHead("utilisateurs"),
  component: Page,
});

const ROLES: Role[] = ["admin", "chargeur", "livreur"];

function Page() {
  const { t } = useTranslation();
  const { rows, save, remove } = useUtilisateurs();
  const onSave = async (u: Utilisateur) => {
    if (!u.id && (!u.email || u.password.length < 8)) {
      toast.error(t("utilisateurs.toastRequired"));
      throw new Error("invalid");
    }
    await save(u);
    toast.success(u.id ? t("utilisateurs.toastUpdated") : t("utilisateurs.toastCreated"));
  };
  // "Supprimer" deactivates the account: users with history are never deleted.
  const onDelete = (id: string) =>
    remove(id, { onSuccess: () => toast.success(t("utilisateurs.toastDeactivated")) });
  return (
    <CrudPage<Utilisateur>
      title={t("utilisateurs.title")}
      addLabel={t("utilisateurs.add")}
      rows={rows}
      onSave={onSave}
      onDelete={onDelete}
      columns={[
        {
          key: "nom",
          label: t("common.name"),
          render: (r) => (
            <span
              className={`font-medium ${r.actif === "non" ? "text-muted-foreground line-through" : ""}`}
            >
              {r.nom}
            </span>
          ),
        },
        { key: "email", label: t("common.email"), render: (r) => <bdi>{r.email}</bdi> },
        {
          key: "role",
          label: t("common.role"),
          render: (r) => (
            <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-foreground">
              {t(`roles.${r.role}`)}
            </span>
          ),
        },
        { key: "telephone", label: t("common.phone"), className: "whitespace-nowrap" },
        {
          key: "actif",
          label: t("common.active"),
          render: (r) => (r.actif === "non" ? t("common.no") : t("common.yes")),
        },
      ]}
      fields={[
        { key: "nom", label: t("common.name") },
        { key: "email", label: t("common.email"), type: "email" },
        {
          key: "password",
          label: t("common.password"),
          type: "password",
          placeholder: t("utilisateurs.passwordPlaceholder"),
        },
        {
          key: "role",
          label: t("common.role"),
          type: "select",
          options: ROLES.map((r) => ({ value: r, label: t(`roles.${r}`) })),
        },
        { key: "telephone", label: t("common.phone") },
        {
          key: "actif",
          label: t("common.active"),
          type: "select",
          options: [
            { value: "oui", label: t("common.yes") },
            { value: "non", label: t("common.no") },
          ],
        },
      ]}
    />
  );
}
