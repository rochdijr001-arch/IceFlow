import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { MapPin, Phone, CheckCircle2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/CrudPage";
import { usePointsDeVente, useTourneeLivreur, useVentes } from "@/lib/queries";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/livreur/")({
  head: pageHead("maTournee"),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { profile } = Route.useRouteContext();
  const { tournee: tr, camion, isLoading } = useTourneeLivreur(profile.id);
  const { rows: pointsDeVente } = usePointsDeVente();
  const { ventes } = useVentes({ tourneeId: tr?.id });
  if (isLoading) return <p className="text-muted-foreground">{t("common.loading")}</p>;
  if (!tr) return <p className="text-muted-foreground">{t("livreur.noTourneeToday")}</p>;
  const visited = new Set(ventes.map((v) => v.pdvId));
  return (
    <div>
      <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold">{t("livreur.maTournee")}</h1>
          <p className="truncate text-sm text-muted-foreground">{camion?.nom}</p>
        </div>
        <StatusBadge value={tr.statut} />
      </div>
      <p className="mb-3 text-sm">
        {t("livreur.visited", { visited: visited.size, total: tr.pdvIds.length })}
      </p>
      <div className="grid gap-3">
        {tr.pdvIds.map((id, i) => {
          const p = pointsDeVente.find((x) => x.id === id);
          if (!p) return null;
          const done = visited.has(id);
          return (
            <Card key={id} className="gap-2 p-4">
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                <span
                  className={`grid size-8 place-items-center rounded-full text-sm font-semibold ${done ? "bg-success/15 text-success" : "bg-accent text-accent-foreground"}`}
                >
                  {done ? <CheckCircle2 className="size-4" /> : i + 1}
                </span>
                <div className="min-w-0">
                  <div className="truncate font-medium">{p.nom}</div>
                  <div className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                    <MapPin className="size-3 shrink-0" />
                    {p.adresse}
                  </div>
                </div>
                <a
                  href={`tel:${p.telephone.replace(/\s/g, "")}`}
                  aria-label={t("livreur.call", { nom: p.nom })}
                  className="rounded-full p-2 text-primary hover:bg-accent"
                >
                  <Phone className="size-4" />
                </a>
              </div>
              {p.solde > 0 && (
                <p className="text-xs text-destructive">
                  {t("livreur.balanceDue", { amount: fmt.money(p.solde) })}
                </p>
              )}
            </Card>
          );
        })}
      </div>
      <Button asChild size="lg" className="mt-5 w-full bg-gradient-ice shadow-ice">
        <Link to="/livreur/vente">{t("livreur.newSale")}</Link>
      </Button>
    </div>
  );
}
