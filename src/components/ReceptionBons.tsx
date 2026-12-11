import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/CrudPage";
import { useBons, useCamions, useConfirmerReception, useProduits } from "@/lib/queries";
import { canDriverConfirm, invalidReceived, shortLines } from "@/lib/chargement";
import type { Bon } from "@/lib/types";
import { addDays, jourTunis, useFormat } from "@/lib/format";

// Shown on the driver's « Camion » tab. The admin creates and approves the slip (depot stock
// reserved); the driver counts what reached the truck and confirms. RLS returns only non-draft
// slips of the driver's trucks. To keep the tab short, finished slips (received, refused,
// cancelled) only stay listed for today and yesterday.
export function ReceptionBons() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { bons, isLoading } = useBons();
  const { camions } = useCamions();
  const { rows: produits } = useProduits();
  const confirmer = useConfirmerReception();
  // Quantities typed by the driver, per slip and product, until confirmation
  const [saisie, setSaisie] = useState<Record<string, Record<string, number>>>({});
  const myTrucks = camions.map((c) => c.id);
  const prod = (id: string) => produits.find((p) => p.id === id);
  const withSaisie = (bon: Bon): Bon => ({
    ...bon,
    lignes: bon.lignes.map((l) => ({
      ...l,
      // Until confirmed, the received quantity defaults to the approved one
      charge:
        saisie[bon.id]?.[l.produitId] ??
        (bon.statut === "confirmed_by_driver" ? l.charge : l.prevu),
    })),
  });
  const setRecu = (bonId: string, produitId: string, v: number) =>
    setSaisie((s) => ({
      ...s,
      [bonId]: { ...s[bonId], [produitId]: Math.max(0, Math.trunc(v || 0)) },
    }));
  const confirm = (bon: Bon) => {
    if (invalidReceived(bon.lignes).length) {
      toast.error(t("reception.toastTooMuch"));
      return;
    }
    confirmer.mutate(bon, {
      onSuccess: () => {
        setSaisie((s) => {
          const { [bon.id]: _, ...rest } = s;
          return rest;
        });
        toast.success(t("reception.toastConfirmed", { numero: bon.numero }));
      },
    });
  };
  const depuis = addDays(jourTunis(), -1);
  const visibles = bons.filter(
    (b) => b.statut === "approved" || b.statut === "pending_admin_approval" || b.date >= depuis,
  );
  // Approved slips first (action needed), then the others
  const ordered = [...visibles].sort(
    (a, b) => Number(b.statut === "approved") - Number(a.statut === "approved"),
  );
  return (
    <section className="mb-6" aria-labelledby="reception-title">
      <h2 id="reception-title" className="font-display text-lg font-semibold">
        {t("reception.title")}
      </h2>
      <p className="mb-3 text-sm text-muted-foreground">{t("reception.subtitle")}</p>
      <div className="grid gap-4">
        {!isLoading && visibles.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("reception.empty")}</p>
        )}
        {ordered.map((raw) => {
          const bon = withSaisie(raw);
          const editable = canDriverConfirm(bon, myTrucks);
          const showReceived = editable || bon.statut === "confirmed_by_driver";
          const ecarts = shortLines(bon.lignes).length;
          return (
            <Card key={bon.id} className="gap-3 p-4" data-testid={`bon-${bon.numero}`}>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                <div className="min-w-0">
                  <div className="font-display text-lg font-semibold">{bon.numero}</div>
                  <div className="truncate text-sm text-muted-foreground">
                    {camions.find((c) => c.id === bon.camionId)?.nom} · {fmt.date(bon.date)}
                  </div>
                </div>
                <StatusBadge value={bon.statut} />
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_3rem_5.5rem_3rem] items-center gap-x-2 gap-y-2 text-base">
                <span className="text-xs text-muted-foreground">{t("common.product")}</span>
                <span className="text-end text-xs text-muted-foreground">
                  {t("common.planned")}
                </span>
                <span className="text-end text-xs text-muted-foreground">
                  {showReceived ? t("reception.received") : ""}
                </span>
                <span className="text-end text-xs text-muted-foreground">
                  {showReceived ? t("common.gap") : ""}
                </span>
                {bon.lignes.map((l) => {
                  const diff = l.charge - l.prevu;
                  return [
                    <span key={`${l.produitId}-n`} className="min-w-0 truncate font-medium">
                      {prod(l.produitId)?.nom}
                    </span>,
                    <span key={`${l.produitId}-p`} className="text-end">
                      {l.prevu}
                    </span>,
                    editable ? (
                      <Input
                        key={`${l.produitId}-c`}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={l.prevu}
                        step={1}
                        aria-label={t("reception.receivedFor", { produit: prod(l.produitId)?.nom })}
                        value={l.charge}
                        onChange={(e) => setRecu(bon.id, l.produitId, Number(e.target.value))}
                        className={`h-12 text-end text-lg font-semibold ${diff !== 0 ? "border-destructive text-destructive" : ""}`}
                      />
                    ) : (
                      <span key={`${l.produitId}-c`} className="text-end">
                        {showReceived ? l.charge : ""}
                      </span>
                    ),
                    <span
                      key={`${l.produitId}-d`}
                      dir="ltr"
                      className={`text-end font-semibold ${diff !== 0 ? "text-destructive" : "text-success"}`}
                    >
                      {showReceived ? (diff > 0 ? `+${diff}` : diff) : ""}
                    </span>,
                  ];
                })}
              </div>
              {bon.rejetMotif && (
                <p className="text-sm text-destructive">
                  {t("reception.reason", { motif: bon.rejetMotif })}
                </p>
              )}
              {editable ? (
                <div className="flex flex-col gap-2">
                  <span
                    className={`text-sm ${ecarts ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {ecarts ? t("reception.gapsDetected", { n: ecarts }) : t("reception.noGap")}
                  </span>
                  <Button
                    size="lg"
                    className="h-12 text-base"
                    onClick={() => confirm(bon)}
                    disabled={confirmer.isPending}
                  >
                    <CheckCircle2 className="size-4" />
                    {t("reception.confirm")}
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {bon.autoConfirme
                    ? t("reception.hint.auto")
                    : t(`reception.hint.${bon.statut}`, { defaultValue: "" })}
                </p>
              )}
            </Card>
          );
        })}
      </div>
    </section>
  );
}
