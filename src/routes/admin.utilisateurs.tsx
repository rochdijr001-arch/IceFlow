import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { CrudPage } from "@/components/CrudPage";
import { useUtilisateurs } from "@/lib/queries";
import type { Utilisateur } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/utilisateurs")({
  head: pageHead("Utilisateurs", "Comptes et rôles de l'équipe."),
  component: Page,
});

function Page() {
  const { rows, save, remove } = useUtilisateurs();
  const onSave = async (u: Utilisateur) => {
    if (!u.id && (!u.email || u.password.length < 8)) {
      toast.error("Email et mot de passe (8 caractères minimum) obligatoires");
      throw new Error("invalid");
    }
    await save(u);
    toast.success(u.id ? "Utilisateur mis à jour" : "Utilisateur créé");
  };
  // "Supprimer" deactivates the account: users with history are never deleted.
  const onDelete = (id: string) =>
    remove(id, { onSuccess: () => toast.success("Compte désactivé") });
  return (
    <CrudPage<Utilisateur>
      title="Utilisateurs"
      addLabel="Nouvel utilisateur"
      rows={rows}
      onSave={onSave}
      onDelete={onDelete}
      columns={[
        {
          key: "nom",
          label: "Nom",
          render: (r) => (
            <span
              className={`font-medium ${r.actif === "Non" ? "text-muted-foreground line-through" : ""}`}
            >
              {r.nom}
            </span>
          ),
        },
        { key: "email", label: "Email" },
        {
          key: "role",
          label: "Rôle",
          render: (r) => (
            <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-foreground">
              {r.role}
            </span>
          ),
        },
        { key: "telephone", label: "Téléphone", className: "whitespace-nowrap" },
        { key: "actif", label: "Actif" },
      ]}
      fields={[
        { key: "nom", label: "Nom" },
        { key: "email", label: "Email", type: "email" },
        {
          key: "password",
          label: "Mot de passe",
          type: "password",
          placeholder: "Laisser vide pour ne pas changer",
        },
        {
          key: "role",
          label: "Rôle",
          type: "select",
          options: ["Administrateur", "Chargeur", "Livreur"],
        },
        { key: "telephone", label: "Téléphone" },
        { key: "actif", label: "Actif", type: "select", options: ["Oui", "Non"] },
      ]}
    />
  );
}
