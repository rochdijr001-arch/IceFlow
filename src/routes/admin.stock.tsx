import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Warehouse, Truck, ArrowDownUp, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/CrudPage";
import {
  useAjusterStock,
  useCamions,
  useEnregistrerRetour,
  useProduits,
  useStockDepot,
} from "@/lib/queries";
import { available } from "@/lib/chargement";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/stock")({
  head: pageHead("stock"),
  component: Page,
});

type TypeMvt = "entree" | "perte" | "ajustement";
const TYPES: TypeMvt[] = ["entree", "perte", "ajustement"];

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { rows: produits } = useProduits();
  const { depot } = useStockDepot();
  const { camions } = useCamions();
  const ajuster = useAjusterStock();
  const retour = useEnregistrerRetour();

  // Stock movement dialog (depot)
  const [mvtOpen, setMvtOpen] = useState(false);
  const [mvt, setMvt] = useState({ produitId: "", type: "entree" as TypeMvt, qte: "", motif: "" });
  const saveMvt = () => {
    const q = Math.trunc(Number(mvt.qte));
    if (!mvt.produitId || !q || (mvt.type !== "ajustement" && q < 0)) {
      toast.error(t("stock.toastQty"));
      return;
    }
    if (!mvt.motif.trim()) {
      toast.error(t("stock.toastReason"));
      return;
    }
    const delta = mvt.type === "perte" ? -Math.abs(q) : mvt.type === "entree" ? Math.abs(q) : q;
    ajuster.mutate(
      { produitId: mvt.produitId, delta, type: mvt.type, motif: mvt.motif.trim() },
      {
        onSuccess: () => {
          toast.success(t("stock.toastSaved"));
          setMvtOpen(false);
          setMvt({ produitId: "", type: "entree", qte: "", motif: "" });
        },
      },
    );
  };

  // Truck → depot return dialog
  const [retOpen, setRetOpen] = useState(false);
  const [retCamion, setRetCamion] = useState("");
  const [retQtes, setRetQtes] = useState<Record<string, number>>({});
  const camionRet = camions.find((c) => c.id === retCamion);
  const saveRetour = () => {
    const lignes = Object.entries(retQtes)
      .filter(([, q]) => q > 0)
      .map(([produitId, qte]) => ({ produitId, qte }));
    if (!camionRet || !lignes.length) {
      toast.error(t("stock.toastQty"));
      return;
    }
    retour.mutate(
      { camionId: camionRet.id, lignes, motif: t("stock.returnReason") },
      {
        onSuccess: () => {
          toast.success(t("stock.toastReturned", { camion: camionRet.nom }));
          setRetOpen(false);
          setRetQtes({});
          setRetCamion("");
        },
      },
    );
  };

  return (
    <div>
      <PageHeader
        title={t("stock.title")}
        subtitle={t("stock.subtitle")}
        action={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setRetOpen(true)}>
              <Undo2 className="size-4 rtl:-scale-x-100" />
              <span className="hidden sm:inline">{t("stock.return")}</span>
            </Button>
            <Button onClick={() => setMvtOpen(true)}>
              <ArrowDownUp className="size-4" />
              <span className="hidden sm:inline">{t("stock.movement")}</span>
            </Button>
          </div>
        }
      />
      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-secondary/60">
                <TableHead>{t("common.product")}</TableHead>
                <TableHead className="text-end">
                  <span className="inline-flex items-center gap-1">
                    <Warehouse className="size-4" />
                    {t("common.depot")}
                  </span>
                </TableHead>
                {camions.map((c) => (
                  <TableHead key={c.id} className="text-end whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      <Truck className="size-4" />
                      {c.nom.split(" – ")[0]}
                    </span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {produits.map((p) => {
                const d = depot[p.id];
                const libre = available(d);
                return (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      {p.nom}
                      <div className="text-xs text-muted-foreground">{p.unite}</div>
                    </TableCell>
                    <TableCell
                      className={`text-end font-semibold ${libre < 50 ? "text-destructive" : ""}`}
                    >
                      {fmt.number(d?.qte ?? 0)}
                      {(d?.reserve ?? 0) > 0 && (
                        <div className="text-xs font-normal text-muted-foreground">
                          {t("stock.reserved", { n: fmt.number(d?.reserve ?? 0) })}
                        </div>
                      )}
                    </TableCell>
                    {camions.map((c) => (
                      <TableCell key={c.id} className="text-end">
                        {fmt.number(c.stock[p.id] ?? 0)}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">{t("stock.lowHint")}</p>

      <Dialog open={mvtOpen} onOpenChange={setMvtOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("stock.movement")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="mvt-produit">{t("common.product")}</Label>
              <Select value={mvt.produitId} onValueChange={(v) => setMvt({ ...mvt, produitId: v })}>
                <SelectTrigger id="mvt-produit">
                  <SelectValue placeholder={t("common.choose")} />
                </SelectTrigger>
                <SelectContent>
                  {produits.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.nom}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="mvt-type">{t("stock.type")}</Label>
              <Select
                value={mvt.type}
                onValueChange={(v) => setMvt({ ...mvt, type: v as TypeMvt })}
              >
                <SelectTrigger id="mvt-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPES.map((ty) => (
                    <SelectItem key={ty} value={ty}>
                      {t(`stock.types.${ty}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="mvt-qte">
                {mvt.type === "ajustement" ? t("stock.qtySigned") : t("stock.qty")}
              </Label>
              <Input
                id="mvt-qte"
                type="number"
                inputMode="numeric"
                step={1}
                value={mvt.qte}
                onChange={(e) => setMvt({ ...mvt, qte: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="mvt-motif">{t("stock.reason")}</Label>
              <Input
                id="mvt-motif"
                value={mvt.motif}
                onChange={(e) => setMvt({ ...mvt, motif: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMvtOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={saveMvt} disabled={ajuster.isPending}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={retOpen} onOpenChange={setRetOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("stock.return")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="ret-camion">{t("common.truck")}</Label>
              <Select
                value={retCamion}
                onValueChange={(v) => {
                  setRetCamion(v);
                  setRetQtes({});
                }}
              >
                <SelectTrigger id="ret-camion">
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
            {camionRet &&
              produits
                .filter((p) => (camionRet.stock[p.id] ?? 0) > 0)
                .map((p) => {
                  const max = camionRet.stock[p.id] ?? 0;
                  return (
                    <div
                      key={p.id}
                      className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-2"
                    >
                      <Label htmlFor={`ret-${p.id}`}>
                        {t("stock.returnFor", { produit: p.nom })}
                        <span className="block text-xs font-normal text-muted-foreground">
                          {t("stock.inTruck", { n: max })}
                        </span>
                      </Label>
                      <Input
                        id={`ret-${p.id}`}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={max}
                        step={1}
                        className="text-end"
                        value={retQtes[p.id] || ""}
                        onChange={(e) =>
                          setRetQtes({
                            ...retQtes,
                            [p.id]: Math.min(
                              max,
                              Math.max(0, Math.trunc(Number(e.target.value) || 0)),
                            ),
                          })
                        }
                      />
                    </div>
                  );
                })}
            {camionRet && produits.every((p) => (camionRet.stock[p.id] ?? 0) === 0) && (
              <p className="text-sm text-muted-foreground">{t("stock.truckEmpty")}</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRetOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={saveRetour} disabled={retour.isPending}>
              {t("stock.returnSave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
