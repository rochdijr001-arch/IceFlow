import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { ReceptionBons } from "@/components/ReceptionBons";
import { useMonCamion, useProduits } from "@/lib/queries";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/livreur/camion")({
  head: pageHead("monCamion"),
  // Truck stock and loadings to receive (the former « Réception » tab)
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { profile } = Route.useRouteContext();
  const { camion, isLoading } = useMonCamion(profile.id);
  const { rows: produits } = useProduits();
  if (isLoading) return <p className="text-muted-foreground">{t("common.loading")}</p>;
  if (!camion) return <p className="text-muted-foreground">{t("livreur.noTruck")}</p>;
  const valeur = produits.reduce((a, p) => a + (camion.stock[p.id] ?? 0) * p.prix, 0);
  return (
    <div>
      <h1 className="font-display text-2xl font-semibold">{t("livreur.monCamion")}</h1>
      <p className="mb-4 text-sm text-muted-foreground">{camion.nom}</p>
      {/* Loadings to receive first: confirming one is the only action on this tab */}
      <ReceptionBons />
      <h2 className="mb-3 font-display text-lg font-semibold">{t("livreur.stock")}</h2>
      <Card className="mb-4 bg-gradient-ice p-4 text-primary-foreground shadow-ice">
        <span className="text-sm opacity-80">{t("livreur.stockValue")}</span>
        <span className="font-display text-2xl font-semibold">{fmt.money(valeur)}</span>
      </Card>
      <div className="grid gap-2">
        {produits.map((p) => {
          const q = camion.stock[p.id] ?? 0;
          return (
            <Card key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-4">
              <div className="min-w-0">
                <div className="truncate font-medium">{p.nom}</div>
                <div className="text-xs text-muted-foreground">
                  {t(`categorie.${p.categorie}`, { defaultValue: p.categorie })} · {p.unite}
                </div>
              </div>
              <span
                className={`font-display text-xl font-semibold ${q === 0 ? "text-destructive" : ""}`}
              >
                {fmt.number(q)}
              </span>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
