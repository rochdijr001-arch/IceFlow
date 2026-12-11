import { createFileRoute } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Check, X, Send, Ban } from "lucide-react";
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
  useAnnulerBon,
  useApprouverChargement,
  useBons,
  useCamions,
  useCreerBon,
  useParametres,
  useProduits,
  useRejeterChargement,
  useSoumettreBon,
  useStockDepot,
} from "@/lib/queries";
import { adminActions, available, uncovered } from "@/lib/chargement";
import { todayISO, type Bon } from "@/lib/types";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/chargements")({
  head: pageHead("chargements"),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { bons } = useBons();
  const { camions } = useCamions();
  const { parametres } = useParametres();
  const auto = !!parametres?.chargementAutoAccepte;
  const { rows: produits } = useProduits();
  const { depot } = useStockDepot();
  const creer = useCreerBon();
  const soumettre = useSoumettreBon();
  const approuver = useApprouverChargement();
  const rejeter = useRejeterChargement();
  const annuler = useAnnulerBon();
  const [open, setOpen] = useState(false);
  const [camionId, setCamionId] = useState("");
  const [date, setDate] = useState(todayISO());
  const [prevus, setPrevus] = useState<Record<string, number>>({});
  const [motifs, setMotifs] = useState<Record<string, string>>({});
  const prod = (id: string) => produits.find((p) => p.id === id);
  const free = Object.fromEntries(produits.map((p) => [p.id, available(depot[p.id])]));
  const busy = soumettre.isPending || approuver.isPending || rejeter.isPending || annuler.isPending;

  const submit = (soumettreDirect: boolean) => {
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
      { camionId, date, lignes, soumettre: soumettreDirect },
      {
        onSuccess: (b) => {
          toast.success(
            t(
              b.statut === "confirmed_by_driver"
                ? "chargements.toastAutoConfirmed"
                : soumettreDirect
                  ? "chargements.toastSubmitted"
                  : "chargements.toastDraft",
              { numero: b.numero },
            ),
          );
          setOpen(false);
          setPrevus({});
          setCamionId("");
        },
      },
    );
  };

  const refuser = (bon: Bon) => {
    const motif = (motifs[bon.id] ?? "").trim();
    if (!motif) {
      toast.error(t("chargements.toastReasonRequired"));
      return;
    }
    rejeter.mutate(
      { bonId: bon.id, motif },
      { onSuccess: () => toast.success(t("chargements.toastRejected", { numero: bon.numero })) },
    );
  };

  const groups: { key: string; bons: Bon[] }[] = [
    { key: "pending", bons: bons.filter((b) => b.statut === "pending_admin_approval") },
    { key: "drafts", bons: bons.filter((b) => b.statut === "draft") },
    { key: "approved", bons: bons.filter((b) => b.statut === "approved") },
    {
      key: "history",
      bons: bons.filter((b) => ["confirmed_by_driver", "rejected", "cancelled"].includes(b.statut)),
    },
  ];

  const card = (bon: Bon) => {
    const actions = adminActions(bon.statut);
    const confirmed = bon.statut === "confirmed_by_driver";
    const missing = actions.approve ? uncovered(bon.lignes, free) : [];
    return (
      <Card key={bon.id} className="gap-4 p-4 sm:p-5" data-testid={`bon-${bon.numero}`}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <div className="min-w-0">
            <div className="font-display text-xl font-semibold">{bon.numero}</div>
            <div className="text-sm break-words text-muted-foreground">
              {camions.find((c) => c.id === bon.camionId)?.nom} ·{" "}
              {bon.livreur || t("common.noDriver")} · {fmt.date(bon.date)}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {bon.autoConfirme && (
              <span
                className="rounded-full border border-primary/40 px-2 py-0.5 text-xs font-medium text-primary"
                title={t("reception.hint.auto")}
              >
                {t("chargements.auto")}
              </span>
            )}
            <StatusBadge value={bon.statut} />
          </div>
        </div>
        {/* One tile per product: the planned quantity in large type, details underneath */}
        <ul className="grid gap-2 sm:grid-cols-2">
          {bon.lignes.map((l) => {
            const diff = confirmed ? l.charge - l.prevu : 0;
            const libre = free[l.produitId] ?? 0;
            const short = actions.approve && libre < l.prevu;
            return (
              <li
                key={l.produitId}
                className={cn(
                  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-secondary/40 p-3",
                  (short || diff !== 0) && "border-destructive/50 bg-destructive/5",
                )}
              >
                <div className="min-w-0">
                  <div className="font-medium break-words">{prod(l.produitId)?.nom}</div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-muted-foreground tabular-nums">
                    {confirmed ? (
                      <span>
                        {t("chargements.received")} : {l.charge}
                      </span>
                    ) : actions.approve ? (
                      <span className={short ? "font-semibold text-destructive" : ""}>
                        {t("chargements.free")} : {libre}
                      </span>
                    ) : null}
                    {confirmed && diff !== 0 && (
                      <span className="font-semibold text-destructive">
                        {t("common.gap")} : <span dir="ltr">{diff > 0 ? `+${diff}` : diff}</span>
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-end">
                  <div className="text-xs text-muted-foreground">{t("common.planned")}</div>
                  <div className="font-display text-3xl leading-none font-semibold tabular-nums">
                    {l.prevu}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {bon.rejetMotif && (
          <p className="text-sm text-destructive">
            {t("chargements.reason", { motif: bon.rejetMotif })}
          </p>
        )}
        {bon.statut === "approved" && (
          <p className="text-sm text-muted-foreground">{t("chargements.waitingDriver")}</p>
        )}
        {missing.length > 0 && (
          <p className="text-sm text-destructive">{t("chargements.notEnoughStock")}</p>
        )}
        {actions.reject && (
          <Input
            className="h-12 text-base"
            placeholder={t("chargements.reasonPlaceholder")}
            aria-label={t("chargements.reasonFor", { numero: bon.numero })}
            value={motifs[bon.id] ?? ""}
            onChange={(e) => setMotifs({ ...motifs, [bon.id]: e.target.value })}
          />
        )}
        {(actions.submit || actions.approve || actions.cancel) && (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end [&_button]:h-12 [&_button]:text-base sm:[&_button]:h-10 sm:[&_button]:text-sm">
            {actions.cancel && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  annuler.mutate(bon.id, {
                    onSuccess: () =>
                      toast.success(t("chargements.toastCancelled", { numero: bon.numero })),
                  })
                }
              >
                <Ban className="size-4" />
                {t("chargements.cancel")}
              </Button>
            )}
            {actions.reject && (
              <Button variant="outline" disabled={busy} onClick={() => refuser(bon)}>
                <X className="size-4" />
                {t("chargements.reject")}
              </Button>
            )}
            {actions.submit && (
              <Button
                className="order-first col-span-2 sm:order-none"
                disabled={busy}
                onClick={() =>
                  soumettre.mutate(bon.id, {
                    onSuccess: (b) =>
                      toast.success(
                        t(
                          b.statut === "confirmed_by_driver"
                            ? "chargements.toastAutoConfirmed"
                            : "chargements.toastSubmitted",
                          { numero: bon.numero },
                        ),
                      ),
                  })
                }
              >
                <Send className="size-4 rtl:-scale-x-100" />
                {t("chargements.submit")}
              </Button>
            )}
            {actions.approve && (
              <Button
                className="order-first col-span-2 sm:order-none"
                disabled={busy || missing.length > 0}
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
            )}
          </div>
        )}
      </Card>
    );
  };

  const section = (key: string, list: Bon[]): ReactNode =>
    (key === "pending" || list.length > 0) && (
      <section key={key} className="grid gap-3" aria-labelledby={`section-${key}`}>
        <h2 id={`section-${key}`} className="font-display text-lg font-semibold">
          {t(`chargements.section.${key}`)}{" "}
          <span className="text-sm font-normal text-muted-foreground">({list.length})</span>
        </h2>
        {list.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("chargements.nothingPending")}</p>
        )}
        {list.map(card)}
      </section>
    );

  return (
    <div>
      <PageHeader
        title={t("chargements.title")}
        subtitle={t("chargements.subtitle")}
        action={
          <Button onClick={() => setOpen(true)} className="h-11">
            <Plus className="size-5" />
            {t("chargements.add")}
          </Button>
        }
      />
      {auto && (
        <p
          className="mb-6 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm"
          data-testid="auto-banner"
        >
          {t("chargements.autoBanner")}
        </p>
      )}
      <div className="grid gap-8">
        {bons.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("chargements.empty")}</p>
        )}
        {bons.length > 0 && groups.map((g) => section(g.key, g.bons))}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("chargements.newTitle")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="camion">{t("common.truck")}</Label>
              <Select value={camionId} onValueChange={setCamionId}>
                <SelectTrigger id="camion" className="h-12 text-base">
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
              <Input
                id="date"
                type="date"
                className="h-12 text-base"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            {produits.map((p) => (
              <div
                key={p.id}
                className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-3 rounded-xl border p-3"
              >
                <Label htmlFor={`prevu-${p.id}`}>
                  {t("chargements.plannedFor", { produit: p.nom })}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {t("chargements.freeInDepot", { n: free[p.id] ?? 0 })}
                  </span>
                </Label>
                <Input
                  id={`prevu-${p.id}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  className="h-12 text-end font-display text-2xl font-semibold"
                  placeholder="0"
                  value={prevus[p.id] || ""}
                  onChange={(e) =>
                    setPrevus({
                      ...prevus,
                      [p.id]: Math.max(0, Math.trunc(Number(e.target.value) || 0)),
                    })
                  }
                />
              </div>
            ))}
          </div>
          <DialogFooter className="gap-2 [&_button]:h-12 sm:[&_button]:h-10">
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button variant="secondary" onClick={() => submit(false)} disabled={creer.isPending}>
              {t("chargements.saveDraft")}
            </Button>
            <Button onClick={() => submit(true)} disabled={creer.isPending}>
              {t("chargements.create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
