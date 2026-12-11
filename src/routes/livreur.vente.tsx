import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BadgePercent, Minus, Plus, Snowflake, X } from "lucide-react";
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
import { ZoneChips } from "@/components/ZoneChips";
import {
  useEnregistrerPaiement,
  useEnregistrerVente,
  useMonCamion,
  useParametres,
  usePointsDeVente,
  useProduits,
  useZones,
  type VenteResult,
} from "@/lib/queries";
import { useFormat } from "@/lib/format";
import { parseMoney, sumBy } from "@/lib/money";
import { pageHead } from "@/lib/head";
import { calculerRemise, type RemiseType } from "@/lib/remise";
import { clientsDeLaZone, useZoneCourante } from "@/lib/zone";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/livreur/vente")({
  head: pageHead("vente"),
  // ?pdv=<id>: opened from the client list with that client already chosen
  validateSearch: (s: Record<string, unknown>): { pdv?: string } =>
    typeof s["pdv"] === "string" && s["pdv"] ? { pdv: s["pdv"] } : {},
  component: Page,
});

type Recu = VenteResult & {
  pdvId: string;
  lignes: { produitId: string; qte: number; prix: number }[];
};

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { profile } = Route.useRouteContext();
  const search = Route.useSearch();
  const { camion, isLoading } = useMonCamion(profile.id);
  const { rows: produits } = useProduits();
  const { rows: pointsDeVente } = usePointsDeVente();
  const { rows: zones } = useZones();
  const [zone, setZone] = useZoneCourante(zones);
  const vente = useEnregistrerVente();
  const paiement = useEnregistrerPaiement();
  const { parametres } = useParametres();
  const [pdvId, setPdvId] = useState(search.pdv ?? "");
  const [qtes, setQtes] = useState<Record<string, number>>({});
  const [cash, setCash] = useState("");
  // Discount: hidden behind one button, typed as % or DT
  const [remiseOuverte, setRemiseOuverte] = useState(false);
  const [remiseType, setRemiseType] = useState<RemiseType>("pourcentage");
  const [remiseSaisie, setRemiseSaisie] = useState("");
  const [recu, setRecu] = useState<Recu | null>(null);
  // Same id for every retry of one sale: the server ignores duplicates (flaky mobile network).
  const [venteId, setVenteId] = useState(() => crypto.randomUUID());
  if (isLoading) return <p className="text-muted-foreground">{t("common.loading")}</p>;
  // The server opens the cash day at the first sale, on the driver's truck
  if (!camion) return <p className="text-muted-foreground">{t("livreur.noTruck")}</p>;

  // Amounts in dinars, rounded to the millime
  const brut = sumBy(produits, (p) => (qtes[p.id] ?? 0) * p.prix);
  const maxPct = parametres?.remiseMaxPct ?? 0;
  const remiseValeur = remiseSaisie === "" ? null : parseMoney(remiseSaisie);
  const remiseSaisieInvalide = remiseSaisie !== "" && remiseValeur === null;
  // Preview only: the server recomputes the discount and checks the cap
  const remise = calculerRemise(brut, remiseType, remiseValeur, maxPct);
  const total = remise.net;
  const remiseErreur = remiseSaisieInvalide
    ? t("vente.remiseInvalide")
    : remise.erreur === "plafond"
      ? t("vente.remisePlafond", { max: fmt.number(maxPct) })
      : remise.erreur === "depasseTotal"
        ? t("vente.remiseDepasseTotal")
        : remise.erreur
          ? t("vente.remiseInvalide")
          : null;
  const resetRemise = () => {
    setRemiseSaisie("");
    setRemiseOuverte(false);
  };
  // null = the typed amount is not a valid number (never sent as NaN)
  const saisi = cash === "" ? null : parseMoney(cash);
  const cashInvalide = cash !== "" && saisi === null;
  const encaisse = saisi ?? total;
  const change = (id: string, d: number) =>
    setQtes((q) => ({
      ...q,
      [id]: Math.min(camion.stock[id] ?? 0, Math.max(0, (q[id] ?? 0) + d)),
    }));
  // Clients of the chosen zone; the selected client stays listed even after a zone change
  const pdvs = clientsDeLaZone(pointsDeVente, zone);
  const choisi = pointsDeVente.find((p) => p.id === pdvId);
  if (choisi && !pdvs.includes(choisi)) pdvs.unshift(choisi);
  // No products + cash entered = collecting an old debt
  const encaissementSeul = brut === 0 && (saisi ?? 0) > 0;
  const pending = vente.isPending || paiement.isPending;

  const valider = () => {
    if (!pdvId) {
      toast.error(t("vente.toastChoosePdv"));
      return;
    }
    if (cashInvalide) {
      toast.error(t("errors.invalidAmount"));
      return;
    }
    if (encaissementSeul) {
      const montant = saisi ?? 0;
      paiement.mutate(
        { pdvId, montant },
        {
          onSuccess: (p) => {
            setRecu({
              id: p.id,
              numero: 0,
              total: 0,
              total_brut: 0,
              remise_montant: 0,
              remise_type: null,
              remise_valeur: null,
              encaisse: montant,
              date: p.created_at,
              pdvId,
              lignes: [],
            });
            setCash("");
            setPdvId("");
          },
        },
      );
      return;
    }
    if (brut === 0) {
      toast.error(t("vente.toastNeedProduct"));
      return;
    }
    if (remiseErreur) {
      toast.error(remiseErreur);
      return;
    }
    const lignes = produits
      .filter((p) => (qtes[p.id] ?? 0) > 0)
      .map((p) => ({ produitId: p.id, qte: qtes[p.id] ?? 0, prix: p.prix }));
    vente.mutate(
      {
        venteId,
        pdvId,
        lignes,
        encaisse,
        remise:
          remise.montant > 0 && remiseValeur ? { type: remiseType, valeur: remiseValeur } : null,
      },
      {
        onSuccess: (r) => {
          setRecu({ ...r, pdvId, lignes });
          setQtes({});
          setCash("");
          resetRemise();
          setPdvId("");
          setVenteId(crypto.randomUUID());
        },
      },
    );
  };

  return (
    <div className="pb-36">
      <h1 className="mb-4 font-display text-2xl font-semibold">{t("vente.title")}</h1>
      <ZoneChips zones={zones} clients={pointsDeVente} value={zone} onChange={setZone} />
      <div className="mb-4 grid gap-1.5">
        <Label htmlFor="pdv">{t("vente.pdv")}</Label>
        <Select value={pdvId} onValueChange={setPdvId}>
          <SelectTrigger id="pdv" className="h-11 bg-card">
            <SelectValue placeholder={t("vente.choosePdv")} />
          </SelectTrigger>
          <SelectContent>
            {pdvs.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.nom}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-2">
        {produits.map((p) => {
          const q = qtes[p.id] ?? 0;
          const dispo = camion.stock[p.id] ?? 0;
          return (
            <Card key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3">
              <div className="min-w-0">
                <div className="truncate font-medium">{p.nom}</div>
                <div className="text-xs text-muted-foreground">
                  {fmt.money(p.prix)} · {t("vente.available", { n: dispo })}
                </div>
              </div>
              {/* − 0 + stays in this order in both languages, like a numeric keypad */}
              <div className="flex items-center gap-2" dir="ltr">
                <Button
                  size="icon"
                  variant="outline"
                  className="size-10 rounded-full"
                  aria-label={t("vente.minus", { produit: p.nom })}
                  onClick={() => change(p.id, -1)}
                  disabled={q === 0}
                >
                  <Minus className="size-4" />
                </Button>
                <span className="w-8 text-center font-display text-lg font-semibold">{q}</span>
                <Button
                  size="icon"
                  className="size-10 rounded-full"
                  aria-label={t("vente.plus", { produit: p.nom })}
                  onClick={() => change(p.id, 1)}
                  disabled={q >= dispo}
                >
                  <Plus className="size-4" />
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
      {/* Discount: one button, then % / DT and the value; capped by the admin setting */}
      {maxPct > 0 &&
        (remiseOuverte ? (
          <Card className="mt-3 gap-3 p-3" data-testid="remise">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-medium">
                <BadgePercent className="size-5 text-primary" />
                {t("vente.remise")}
              </span>
              <Button
                size="icon"
                variant="ghost"
                className="size-10"
                aria-label={t("vente.remiseRetirer")}
                onClick={resetRemise}
              >
                <X className="size-5" />
              </Button>
            </div>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
              <div
                role="radiogroup"
                aria-label={t("vente.remiseType")}
                className="flex rounded-lg border p-0.5"
                dir="ltr"
              >
                {(["pourcentage", "montant"] as const).map((ty) => (
                  <button
                    key={ty}
                    type="button"
                    role="radio"
                    aria-checked={remiseType === ty}
                    onClick={() => setRemiseType(ty)}
                    className={cn(
                      "h-10 min-w-12 rounded-md px-3 text-base font-semibold",
                      remiseType === ty
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {ty === "pourcentage" ? "%" : t("vente.remiseDT")}
                  </button>
                ))}
              </div>
              <Input
                aria-label={t("vente.remiseValeur")}
                type="number"
                step={remiseType === "pourcentage" ? "0.5" : "0.001"}
                min="0"
                inputMode="decimal"
                className="h-11 text-lg"
                value={remiseSaisie}
                onChange={(e) => setRemiseSaisie(e.target.value)}
              />
            </div>
            {remiseErreur ? (
              <p className="text-sm text-destructive">{remiseErreur}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("vente.remiseMax", { max: fmt.number(maxPct) })}
              </p>
            )}
          </Card>
        ) : (
          <Button
            variant="outline"
            size="lg"
            className="mt-3 h-12 w-full"
            onClick={() => setRemiseOuverte(true)}
          >
            <BadgePercent className="size-5" />
            {t("vente.remiseAjouter")}
          </Button>
        ))}
      <div className="fixed inset-x-0 bottom-16 z-10 border-t bg-card/95 p-4 backdrop-blur">
        <div className="mx-auto grid max-w-lg gap-3">
          <div className="grid grid-cols-2 items-end gap-3">
            <div>
              <div className="text-xs text-muted-foreground">{t("common.total")}</div>
              <div className="font-display text-2xl font-semibold text-primary" data-testid="total">
                {fmt.money(total)}
              </div>
              {remise.montant > 0 && !remise.erreur && (
                <div className="text-xs text-muted-foreground" data-testid="remise-apercu">
                  {t("vente.remiseApercu", {
                    brut: fmt.money(brut),
                    remise: fmt.money(remise.montant),
                  })}
                </div>
              )}
            </div>
            <div className="grid gap-1">
              <Label htmlFor="cash" className="text-xs">
                {t("vente.cashReceived")}
              </Label>
              <Input
                id="cash"
                type="number"
                step="0.001"
                inputMode="decimal"
                placeholder={String(total)}
                value={cash}
                onChange={(e) => setCash(e.target.value)}
              />
            </div>
          </div>
          {encaisse < total && (
            <p className="text-xs text-destructive">
              {t("vente.remainingCredit", { amount: fmt.money(total - encaisse) })}
            </p>
          )}
          <Button
            size="lg"
            className="bg-gradient-ice shadow-ice"
            onClick={valider}
            disabled={pending}
          >
            {pending
              ? t("common.saving")
              : encaissementSeul
                ? t("vente.collectDebt")
                : t("vente.validate")}
          </Button>
        </div>
      </div>
      <Dialog open={!!recu} onOpenChange={(o) => !o && setRecu(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Snowflake className="size-5 text-primary" />
              {recu && recu.lignes.length === 0
                ? t("vente.receiptPayment")
                : t("vente.receiptSale")}
            </DialogTitle>
          </DialogHeader>
          {recu && (
            <div className="grid gap-2 text-sm tabular-nums">
              <div className="text-muted-foreground">
                {recu.numero ? `${t("vente.receiptNumber", { numero: recu.numero })} · ` : ""}
                {fmt.dateTime(recu.date)}
              </div>
              <div className="font-medium">
                {pointsDeVente.find((p) => p.id === recu.pdvId)?.nom}
              </div>
              {recu.lignes.length > 0 && (
                <div className="border-y border-dashed py-2">
                  {recu.lignes.map((l) => (
                    <div key={l.produitId} className="flex justify-between gap-2">
                      <span className="truncate">
                        {l.qte} × {produits.find((p) => p.id === l.produitId)?.nom}
                      </span>
                      <span className="whitespace-nowrap">{fmt.money(l.qte * l.prix)}</span>
                    </div>
                  ))}
                </div>
              )}
              {recu.remise_montant > 0 && (
                <>
                  <div className="flex justify-between">
                    <span>{t("vente.sousTotal")}</span>
                    <span>{fmt.money(recu.total_brut)}</span>
                  </div>
                  <div className="flex justify-between text-success">
                    <span>
                      {recu.remise_type === "pourcentage" && recu.remise_valeur !== null
                        ? t("vente.remisePct", { pct: fmt.number(recu.remise_valeur) })
                        : t("vente.remise")}
                    </span>
                    <span>−{fmt.money(recu.remise_montant)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between font-semibold">
                <span>{recu.remise_montant > 0 ? t("vente.totalNet") : t("common.total")}</span>
                <span>{fmt.money(recu.total)}</span>
              </div>
              <div className="flex justify-between">
                <span>{t("vente.received")}</span>
                <span>{fmt.money(recu.encaisse)}</span>
              </div>
              {recu.total > recu.encaisse && (
                <div className="flex justify-between text-destructive">
                  <span>{t("vente.onCredit")}</span>
                  <span>{fmt.money(recu.total - recu.encaisse)}</span>
                </div>
              )}
              {recu.encaisse > recu.total && (
                <div className="flex justify-between">
                  <span>{t("vente.deductedFromDebt")}</span>
                  <span>{fmt.money(recu.encaisse - recu.total)}</span>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setRecu(null)}>{t("common.close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
