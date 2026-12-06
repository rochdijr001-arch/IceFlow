import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Check, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader, StatusBadge } from "@/components/CrudPage";
import {
  useApprouverChargement,
  useBons,
  useCamions,
  useCreerBon,
  useProduits,
  useRejeterChargement,
} from "@/lib/queries";
import { todayISO } from "@/lib/types";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/chargements")({
  head: pageHead("chargements"),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { bons } = useBons();
  const { camions } = useCamions();
  const { rows: produits } = useProduits();
  const creer = useCreerBon();
  const approuver = useApprouverChargement();
  const rejeter = useRejeterChargement();
  const [open, setOpen] = useState(false);
  const [camionId, setCamionId] = useState("");
  const [date, setDate] = useState(todayISO());
  const [prevus, setPrevus] = useState<Record<string, number>>({});
  const [motifs, setMotifs] = useState<Record<string, string>>({});
  const prod = (id: string) => produits.find((p) => p.id === id);

  const submit = () => {
    const lignes = Object.entries(prevus)
      .filter(([, q]) => q > 0)
      .map(([produitId, prevu]) => ({ produitId, prevu }));
    if (!camionId) {
      toast.error(t("chargements.toastChooseTruck"));
      return;
    }
    if (!lignes.length) {
      toast.error(t("chargements.toastNeedQty"));
      return;
    }
    creer.mutate(
      { camionId, date, lignes },
      {
        onSuccess: (b) => {
          toast.success(t("chargements.toastCreated", { numero: b.numero }));
          setOpen(false);
          setPrevus({});
          setCamionId("");
        },
      },
    );
  };

  return (
    <div>
      <PageHeader
        title={t("chargements.title")}
        subtitle={t("chargements.subtitle")}
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" />
            <span className="hidden sm:inline">{t("chargements.add")}</span>
          </Button>
        }
      />
      <div className="grid gap-4">
        {bons.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("chargements.empty")}</p>
        )}
        {bons.map((bon) => (
          <Card key={bon.id} className="gap-3 p-4 sm:p-5" data-testid={`bon-${bon.numero}`}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
              <div className="min-w-0">
                <div className="font-display text-lg font-semibold">{bon.numero}</div>
                <div className="truncate text-sm text-muted-foreground">
                  {camions.find((c) => c.id === bon.camionId)?.nom} ·{" "}
                  {bon.livreur || t("common.noDriver")} · {fmt.date(bon.date)}
                </div>
              </div>
              <StatusBadge value={bon.statut} />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_4rem_4rem_3.5rem] gap-x-2 gap-y-1 text-sm">
              <span className="text-xs text-muted-foreground">{t("common.product")}</span>
              <span className="text-end text-xs text-muted-foreground">{t("common.planned")}</span>
              <span className="text-end text-xs text-muted-foreground">{t("common.loaded")}</span>
              <span className="text-end text-xs text-muted-foreground">{t("common.gap")}</span>
              {bon.lignes.map((l) => {
                const charge = bon.statut === "À charger" ? null : l.charge;
                const diff = charge === null ? 0 : charge - l.prevu;
                return [
                  <span key={`${l.produitId}-n`} className="min-w-0 truncate font-medium">
                    {prod(l.produitId)?.nom}
                  </span>,
                  <span key={`${l.produitId}-p`} className="text-end">
                    {l.prevu}
                  </span>,
                  <span key={`${l.produitId}-c`} className="text-end">
                    {charge ?? t("common.dash")}
                  </span>,
                  <span
                    key={`${l.produitId}-d`}
                    dir="ltr"
                    className={`text-end font-semibold ${diff !== 0 ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {charge === null ? "" : diff > 0 ? `+${diff}` : diff}
                  </span>,
                ];
              })}
            </div>
            {bon.statut === "À charger" && (
              <p className="text-sm text-muted-foreground">{t("chargements.waitingDriver")}</p>
            )}
            {bon.statut === "Écart" && (
              <div className="grid gap-2 border-t pt-3">
                <p className="text-sm text-destructive">{t("chargements.gapPending")}</p>
                <Input
                  placeholder={t("chargements.reasonPlaceholder")}
                  aria-label={t("chargements.reasonFor", { numero: bon.numero })}
                  value={motifs[bon.id] ?? ""}
                  onChange={(e) => setMotifs({ ...motifs, [bon.id]: e.target.value })}
                />
                <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                  <Button
                    variant="outline"
                    disabled={rejeter.isPending}
                    onClick={() =>
                      rejeter.mutate(
                        { bonId: bon.id, motif: motifs[bon.id] ?? "" },
                        {
                          onSuccess: () =>
                            toast.success(t("chargements.toastSentBack", { numero: bon.numero })),
                        },
                      )
                    }
                  >
                    <Undo2 className="size-4 rtl:-scale-x-100" />
                    {t("chargements.sendBack")}
                  </Button>
                  <Button
                    disabled={approuver.isPending}
                    onClick={() =>
                      approuver.mutate(bon.id, {
                        onSuccess: () =>
                          toast.success(t("chargements.toastApproved", { numero: bon.numero })),
                      })
                    }
                  >
                    <Check className="size-4" />
                    {t("chargements.approve")}
                  </Button>
                </div>
              </div>
            )}
          </Card>
        ))}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("chargements.newTitle")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="camion">{t("common.truck")}</Label>
              <Select value={camionId} onValueChange={setCamionId}>
                <SelectTrigger id="camion">
                  <SelectValue placeholder={t("common.choose")} />
                </SelectTrigger>
                <SelectContent>
                  {camions.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.nom}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="date">{t("common.date")}</Label>
              <Input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            {produits.map((p) => (
              <div key={p.id} className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-2">
                <Label htmlFor={`prevu-${p.id}`}>
                  {t("chargements.plannedFor", { produit: p.nom })}
                </Label>
                <Input
                  id={`prevu-${p.id}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  className="text-end"
                  value={prevus[p.id] || ""}
                  onChange={(e) =>
                    setPrevus({ ...prevus, [p.id]: Math.max(0, Number(e.target.value)) })
                  }
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={submit} disabled={creer.isPending}>
              {t("chargements.create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
