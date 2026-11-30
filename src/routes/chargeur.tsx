import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LogOut, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Logo } from "@/components/Logo";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { StatusBadge } from "@/components/CrudPage";
import { useBons, useCamions, useProduits, useValiderChargement } from "@/lib/queries";
import { requireRole, signOut } from "@/lib/auth";
import type { Bon } from "@/lib/types";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/chargeur")({
  head: pageHead("chargeur"),
  ssr: false,
  beforeLoad: async ({ context }) => ({
    profile: await requireRole(context.queryClient, "chargeur", "admin"),
  }),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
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
        if (r.statut === "Écart") toast.warning(t("chargeur.toastGap", { numero: bon.numero }));
        else toast.success(t("chargeur.toastValidated", { numero: bon.numero }));
      },
    });
  const logout = async () => {
    await signOut(queryClient);
    navigate({ to: "/" });
  };
  return (
    <div className="min-h-screen bg-gradient-frost">
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between gap-2 border-b bg-background/85 px-4 backdrop-blur">
        <Logo />
        <div className="flex items-center gap-1">
          <LanguageSwitcher />
          <Button variant="ghost" size="sm" onClick={logout}>
            <LogOut className="size-4 rtl:-scale-x-100" />
            <span className="hidden sm:inline">{t("common.logout")}</span>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-3xl p-4 sm:p-6">
        <h1 className="font-display text-2xl font-semibold">{t("chargeur.title")}</h1>
        <p className="mb-5 text-sm text-muted-foreground">{t("chargeur.subtitle")}</p>
        <div className="grid gap-4">
          {!isLoading && bons.length === 0 && (
            <p className="text-sm text-muted-foreground">{t("chargements.empty")}</p>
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
                      {camions.find((c) => c.id === bon.camionId)?.nom} · {bon.livreur} ·{" "}
                      {fmt.date(bon.date)}
                    </div>
                  </div>
                  <StatusBadge value={bon.statut} />
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_4rem_5.5rem_3.5rem] items-center gap-x-2 gap-y-2 text-sm">
                  <span className="text-xs text-muted-foreground">{t("common.product")}</span>
                  <span className="text-end text-xs text-muted-foreground">
                    {t("common.planned")}
                  </span>
                  <span className="text-end text-xs text-muted-foreground">
                    {t("common.loaded")}
                  </span>
                  <span className="text-end text-xs text-muted-foreground">{t("common.gap")}</span>
                  {bon.lignes.map((l) => {
                    const diff = l.charge - l.prevu;
                    return [
                      <span key={`${l.produitId}-n`} className="min-w-0 truncate font-medium">
                        {prod(l.produitId)?.nom}
                      </span>,
                      <span key={`${l.produitId}-p`} className="text-end">
                        {l.prevu}
                      </span>,
                      <Input
                        key={`${l.produitId}-c`}
                        type="number"
                        inputMode="numeric"
                        disabled={done}
                        aria-label={t("chargeur.loadedFor", { produit: prod(l.produitId)?.nom })}
                        value={l.charge}
                        onChange={(e) => setCharge(bon.id, l.produitId, Number(e.target.value))}
                        className={`h-9 text-end ${diff !== 0 ? "border-destructive text-destructive" : ""}`}
                      />,
                      <span
                        key={`${l.produitId}-d`}
                        dir="ltr"
                        className={`text-end font-semibold ${diff !== 0 ? "text-destructive" : "text-success"}`}
                      >
                        {diff > 0 ? `+${diff}` : diff}
                      </span>,
                    ];
                  })}
                </div>
                {bon.statut === "À charger" && bon.ecartMotif && (
                  <p className="text-sm text-destructive">
                    {t("chargeur.sentBack", { motif: bon.ecartMotif })}
                  </p>
                )}
                {!done ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <span
                      className={`text-sm ${ecarts ? "text-destructive" : "text-muted-foreground"}`}
                    >
                      {ecarts ? t("chargeur.gapsDetected", { n: ecarts }) : t("chargeur.noGap")}
                    </span>
                    <Button onClick={() => valider(bon)} disabled={validerMut.isPending}>
                      <CheckCircle2 className="size-4" />
                      {t("chargeur.validate")}
                    </Button>
                  </div>
                ) : (
                  <p
                    className={`text-sm ${bon.statut === "Écart" ? "text-destructive" : "text-success"}`}
                  >
                    {bon.statut === "Écart" ? t("chargeur.gapWaiting") : t("chargeur.validated")}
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
