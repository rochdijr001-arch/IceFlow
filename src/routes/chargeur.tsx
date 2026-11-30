import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { LogOut, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Logo } from "@/components/Logo";
import { StatusBadge } from "@/components/CrudPage";
import { useBons, useCamions, useProduits, useValiderChargement } from "@/lib/queries";
import { requireRole, signOut } from "@/lib/auth";
import type { Bon } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/chargeur")({
  head: pageHead("Bons de chargement", "Saisie et validation des chargements de camions."),
  ssr: false,
  beforeLoad: async ({ context }) => ({
    profile: await requireRole(context.queryClient, "chargeur", "admin"),
  }),
  component: Page,
});

function Page() {
  const { queryClient } = Route.useRouteContext();
  const navigate = useNavigate();
  const { bons, isLoading } = useBons();
  const { camions } = useCamions();
  const { rows: produits } = useProduits();
  const validerMut = useValiderChargement();
  // Quantities typed by the chargeur, per bon and product, until validation
  const [saisie, setSaisie] = useState<Record<string, Record<string, number>>>({});
  const prod = (id: string) => produits.find((p) => p.id === id);
  const withSaisie = (bon: Bon): Bon => ({
    ...bon,
    lignes: bon.lignes.map((l) => ({ ...l, charge: saisie[bon.id]?.[l.produitId] ?? l.charge })),
  });
  const setCharge = (bonId: string, produitId: string, v: number) =>
    setSaisie((s) => ({ ...s, [bonId]: { ...s[bonId], [produitId]: Math.max(0, v) } }));
  const valider = (bon: Bon) =>
    validerMut.mutate(bon, {
      onSuccess: (r) => {
        setSaisie((s) => {
          const { [bon.id]: _, ...rest } = s;
          return rest;
        });
        if (r.statut === "Écart")
          toast.warning(`Écart sur ${bon.numero} : en attente de validation par l'administrateur`);
        else toast.success(`Chargement ${bon.numero} validé`);
      },
    });
  const logout = async () => {
    await signOut(queryClient);
    navigate({ to: "/" });
  };
  return (
    <div className="min-h-screen bg-gradient-frost">
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between border-b bg-background/85 px-4 backdrop-blur">
        <Logo />
        <Button variant="ghost" size="sm" onClick={logout}>
          <LogOut className="size-4" />
          Déconnexion
        </Button>
      </header>
      <main className="mx-auto max-w-3xl p-4 sm:p-6">
        <h1 className="font-display text-2xl font-semibold">Bons de chargement</h1>
        <p className="mb-5 text-sm text-muted-foreground">
          Saisissez les quantités réellement chargées.
        </p>
        <div className="grid gap-4">
          {!isLoading && bons.length === 0 && (
            <p className="text-sm text-muted-foreground">Aucun bon de chargement.</p>
          )}
          {bons.map((raw) => {
            const bon = withSaisie(raw);
            const done = bon.statut !== "À charger";
            const ecarts = bon.lignes.filter((l) => l.charge !== l.prevu).length;
            return (
              <Card key={bon.id} className="gap-3 p-4 sm:p-5" data-testid={`bon-${bon.numero}`}>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                  <div className="min-w-0">
                    <div className="font-display text-lg font-semibold">{bon.numero}</div>
                    <div className="truncate text-sm text-muted-foreground">
                      {camions.find((c) => c.id === bon.camionId)?.nom} · {bon.livreur} · {bon.date}
                    </div>
                  </div>
                  <StatusBadge value={bon.statut} />
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_4rem_5.5rem_3.5rem] items-center gap-x-2 gap-y-2 text-sm">
                  <span className="text-xs text-muted-foreground">Produit</span>
                  <span className="text-right text-xs text-muted-foreground">Prévu</span>
                  <span className="text-right text-xs text-muted-foreground">Chargé</span>
                  <span className="text-right text-xs text-muted-foreground">Écart</span>
                  {bon.lignes.map((l) => {
                    const diff = l.charge - l.prevu;
                    return [
                      <span key={`${l.produitId}-n`} className="min-w-0 truncate font-medium">
                        {prod(l.produitId)?.nom}
                      </span>,
                      <span key={`${l.produitId}-p`} className="text-right">
                        {l.prevu}
                      </span>,
                      <Input
                        key={`${l.produitId}-c`}
                        type="number"
                        inputMode="numeric"
                        disabled={done}
                        aria-label={`Chargé ${prod(l.produitId)?.nom}`}
                        value={l.charge}
                        onChange={(e) => setCharge(bon.id, l.produitId, Number(e.target.value))}
                        className={`h-9 text-right ${diff !== 0 ? "border-destructive text-destructive" : ""}`}
                      />,
                      <span
                        key={`${l.produitId}-d`}
                        className={`text-right font-semibold ${diff !== 0 ? "text-destructive" : "text-success"}`}
                      >
                        {diff > 0 ? `+${diff}` : diff}
                      </span>,
                    ];
                  })}
                </div>
                {bon.statut === "À charger" && bon.ecartMotif && (
                  <p className="text-sm text-destructive">
                    Bon renvoyé par l'administrateur : {bon.ecartMotif}
                  </p>
                )}
                {!done ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <span
                      className={`text-sm ${ecarts ? "text-destructive" : "text-muted-foreground"}`}
                    >
                      {ecarts ? `${ecarts} écart(s) détecté(s)` : "Aucun écart"}
                    </span>
                    <Button onClick={() => valider(bon)} disabled={validerMut.isPending}>
                      <CheckCircle2 className="size-4" />
                      Valider le chargement
                    </Button>
                  </div>
                ) : (
                  <p
                    className={`text-sm ${bon.statut === "Écart" ? "text-destructive" : "text-success"}`}
                  >
                    {bon.statut === "Écart"
                      ? "Écart déclaré : en attente de validation par l'administrateur. Le stock n'a pas encore bougé."
                      : "Chargement validé et ajouté au stock du camion."}
                  </p>
                )}
              </Card>
            );
          })}
        </div>
      </main>
    </div>
  );
}
