import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/CrudPage";
import {
  useCloture,
  useCloturerJournee,
  useMonCamion,
  usePaiementsJournee,
  usePointsDeVente,
  useProduits,
  useVentes,
} from "@/lib/queries";
import { useFormat } from "@/lib/format";
import { fromMillimes, parseMoney, sumBy, toMillimes } from "@/lib/money";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/livreur/cloture")({
  head: pageHead("cloture"),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { profile } = Route.useRouteContext();
  // The open cash day, else the last closed one (its summary stays visible until the next sale)
  const { journee: tr, camion, isLoading } = useMonCamion(profile.id);
  const { ventes } = useVentes({ journeeId: tr?.id });
  const { rows: produits } = useProduits();
  const { rows: pointsDeVente } = usePointsDeVente();
  const { cloture } = useCloture(tr?.id);
  const { paiements } = usePaiementsJournee(tr?.id);
  const cloturerMut = useCloturerJournee();
  const [remis, setRemis] = useState("");
  const [justification, setJustification] = useState("");
  if (isLoading) return <p className="text-muted-foreground">{t("common.loading")}</p>;
  if (!camion) return <p className="text-muted-foreground">{t("livreur.noTruck")}</p>;
  if (!tr) return <p className="text-muted-foreground">{t("cloture.noOpenDay")}</p>;
  const total = sumBy(ventes, (v) => v.total);
  const remises = sumBy(ventes, (v) => v.remiseMontant);
  // Same rule as the server: every cash payment on the tournée, sales and old debts
  const cash = sumBy(
    paiements.filter((p) => p.mode === "espèces"),
    (p) => p.montant,
  );
  const dettesEncaissees = sumBy(
    paiements.filter((p) => !p.venteId),
    (p) => p.montant,
  );
  const done = tr.statut === "Terminée";
  const remisSaisi = remis === "" ? cash : parseMoney(remis);
  const montantRemis = remisSaisi ?? 0;
  const ecart = fromMillimes(toMillimes(montantRemis) - toMillimes(cash));
  const cloturer = () => {
    if (remisSaisi === null) {
      toast.error(t("errors.invalidHandedIn"));
      return;
    }
    if (ecart !== 0 && !justification.trim()) {
      toast.error(t("cloture.toastJustify"));
      return;
    }
    cloturerMut.mutate(
      { remis: montantRemis, justification },
      { onSuccess: () => toast.success(t("cloture.toastClosed")) },
    );
  };
  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-semibold">{t("cloture.title")}</h1>
        <StatusBadge value={tr.statut} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Card className="gap-1 p-4">
          <span className="text-xs text-muted-foreground">
            {t("cloture.sales", { n: ventes.length })}
          </span>
          <span className="font-display text-lg font-semibold">{fmt.money(total)}</span>
        </Card>
        <Card className="gap-1 bg-gradient-ice p-4 text-primary-foreground shadow-ice">
          <span className="text-xs opacity-80">{t("cloture.cashToHandIn")}</span>
          <span className="font-display text-lg font-semibold">{fmt.money(cash)}</span>
        </Card>
      </div>
      {total > cash - dettesEncaissees && (
        <p className="mt-2 text-sm text-destructive">
          {t("cloture.creditGiven", { amount: fmt.money(total - (cash - dettesEncaissees)) })}
        </p>
      )}
      {remises > 0 && (
        <p className="mt-2 text-sm text-muted-foreground" data-testid="remises">
          {t("cloture.discountsGiven", { amount: fmt.money(remises) })}
        </p>
      )}
      {dettesEncaissees > 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          {t("cloture.debtsCollected", { amount: fmt.money(dettesEncaissees) })}
        </p>
      )}
      <h2 className="mt-6 mb-2 font-semibold">{t("cloture.salesList")}</h2>
      <Card className="gap-0 p-0">
        {ventes.length === 0 && (
          <p className="p-4 text-sm text-muted-foreground">{t("cloture.noSales")}</p>
        )}
        {ventes.map((v) => (
          <div
            key={v.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b p-3 text-sm last:border-0"
          >
            <span className="min-w-0">
              <span className="block truncate">
                {pointsDeVente.find((p) => p.id === v.pdvId)?.nom}
              </span>
              <span className="block text-xs text-muted-foreground tabular-nums">
                {v.numero ? `${t("vente.receiptNumber", { numero: v.numero })} · ` : ""}
                {fmt.dateTime(v.createdAt)}
              </span>
            </span>
            <span className="text-end font-medium">
              {fmt.money(v.total)}
              {v.remiseMontant > 0 && (
                <span className="block text-xs font-normal text-muted-foreground">
                  {t("cloture.saleDiscount", { amount: fmt.money(v.remiseMontant) })}
                </span>
              )}
            </span>
          </div>
        ))}
      </Card>
      <h2 className="mt-6 mb-2 font-semibold">{t("cloture.remainingStock")}</h2>
      <Card className="gap-0 p-0">
        {produits.map((p) => (
          <div
            key={p.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b p-3 text-sm last:border-0"
          >
            <span className="truncate">{p.nom}</span>
            <span className="font-medium">{fmt.number(camion.stock[p.id] ?? 0)}</span>
          </div>
        ))}
      </Card>
      {done ? (
        cloture && (
          <Card className="mt-6 gap-1 p-4 text-sm">
            <div className="flex justify-between">
              <span>{t("cloture.handedIn")}</span>
              <span className="font-medium">{fmt.money(cloture.remis)}</span>
            </div>
            <div
              className={`flex justify-between ${cloture.ecart !== 0 ? "text-destructive" : "text-success"}`}
            >
              <span>{t("cloture.gap")}</span>
              <span className="font-medium">{fmt.money(cloture.ecart)}</span>
            </div>
            {cloture.justification && (
              <p className="text-muted-foreground">{cloture.justification}</p>
            )}
          </Card>
        )
      ) : (
        <div className="mt-6 grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="remis">{t("cloture.handedInField")}</Label>
            <Input
              id="remis"
              type="number"
              step="0.001"
              inputMode="decimal"
              placeholder={String(cash)}
              value={remis}
              onChange={(e) => setRemis(e.target.value)}
            />
          </div>
          {ecart !== 0 && (
            <div className="grid gap-1.5">
              <Label htmlFor="justif" className="text-destructive">
                {t("cloture.gapJustify", { amount: fmt.money(ecart) })}
              </Label>
              <Textarea
                id="justif"
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
              />
            </div>
          )}
        </div>
      )}
      <Button
        size="lg"
        className="mt-6 w-full"
        disabled={done || cloturerMut.isPending}
        onClick={cloturer}
      >
        {done ? t("cloture.closed") : t("cloture.close")}
      </Button>
    </div>
  );
}
