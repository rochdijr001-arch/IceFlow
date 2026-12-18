import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BadgePercent, Snowflake, Trash2, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PaveNumerique } from "@/components/PaveNumerique";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  useEnregistrerPaiement,
  useEnregistrerVente,
  useMonCamion,
  useParametres,
  usePointsDeVente,
  useProduits,
  type VenteResult,
} from "@/lib/queries";
import { useFormat } from "@/lib/format";
import { parseMoney, sumBy } from "@/lib/money";
import { pageHead } from "@/lib/head";
import { calculerRemise, type RemiseType } from "@/lib/remise";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/livreur/vente")({
  head: pageHead("vente"),
  // ?pdv=<id>: always opened from the client list (Vente tab) with the client chosen
  validateSearch: (s: Record<string, unknown>): { pdv?: string } =>
    typeof s["pdv"] === "string" && s["pdv"] ? { pdv: s["pdv"] } : {},
  beforeLoad: ({ search }) => {
    if (!search.pdv) throw redirect({ to: "/livreur" });
  },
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
  const navigate = useNavigate();
  const vente = useEnregistrerVente();
  const paiement = useEnregistrerPaiement();
  const { parametres } = useParametres();
  const pdvId = search.pdv ?? "";
  const [qtes, setQtes] = useState<Record<string, number>>({});
  // Product being typed on the keypad ("" = none: the payment bar is shown instead)
  const [selection, setSelection] = useState("");
  const tuiles = useRef<Record<string, HTMLButtonElement | null>>({});
  const panneau = useRef<HTMLDivElement>(null);
  // Keeps the selected product visible: below the sticky header (56px), above the keypad
  useEffect(() => {
    const tuile = tuiles.current[selection]?.getBoundingClientRect();
    if (!tuile || !panneau.current) return;
    const haut = tuile.top - 64;
    const bas = tuile.bottom + 8 - panneau.current.getBoundingClientRect().top;
    if (haut < 0) window.scrollBy(0, haut);
    else if (bas > 0) window.scrollBy(0, Math.min(bas, haut));
  }, [selection]);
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
  const dispo = (id: string) => camion.stock[id] ?? 0;
  const setQte = (id: string, qte: number) => {
    setQtes((q) => ({ ...q, [id]: qte }));
    setSelection("");
  };
  const panier = produits.filter((p) => (qtes[p.id] ?? 0) > 0);
  const selectionne = produits.find((p) => p.id === selection);
  const choisi = pointsDeVente.find((p) => p.id === pdvId);
  // No products + cash entered = collecting an old debt
  const encaissementSeul = brut === 0 && (saisi ?? 0) > 0;
  const pending = vente.isPending || paiement.isPending;

  // After the receipt, back to the client list for the next client
  const fermerRecu = () => {
    setRecu(null);
    navigate({ to: "/livreur" });
  };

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
    // The truck stock may have changed since the line was added
    const enTrop = panier.find((p) => (qtes[p.id] ?? 0) > dispo(p.id));
    if (enTrop) {
      toast.error(
        t("vente.toastStockDepasse", { produit: enTrop.nom, n: fmt.number(dispo(enTrop.id)) }),
      );
      return;
    }
    const lignes = panier.map((p) => ({ produitId: p.id, qte: qtes[p.id] ?? 0, prix: p.prix }));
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
          setVenteId(crypto.randomUUID());
        },
      },
    );
  };

  return (
    <div className={selectionne ? "pb-88" : "pb-36"}>
      <h1 className="sr-only">{t("vente.title")}</h1>
      {/* The client chosen in the list; one tap goes back to the list to change it */}
      <Card className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3">
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">{t("vente.pdv")}</div>
          <div className="truncate font-display text-lg font-semibold" data-testid="client">
            {choisi?.nom ?? "…"}
          </div>
          {choisi && choisi.solde > 0 && (
            <div className="text-xs text-destructive">
              {t("livreur.balanceDue", { amount: fmt.money(choisi.solde) })}
            </div>
          )}
        </div>
        <Button asChild variant="outline" className="h-11">
          <Link to="/livreur">
            <Users className="size-4" />
            {t("livreur.changeClient")}
          </Link>
        </Button>
      </Card>
      <div role="group" aria-label={t("vente.produits")} className="grid grid-cols-2 gap-2">
        {produits.map((p) => {
          const q = qtes[p.id] ?? 0;
          const reste = dispo(p.id);
          const actif = p.id === selection;
          return (
            <button
              key={p.id}
              ref={(el) => {
                tuiles.current[p.id] = el;
              }}
              type="button"
              aria-pressed={actif}
              // Out of stock: nothing to sell, unless a line must still be corrected
              disabled={pending || (reste === 0 && q === 0)}
              onClick={() => setSelection(p.id)}
              className={cn(
                "relative flex min-h-24 touch-manipulation flex-col justify-between gap-1 rounded-xl border-2 bg-card p-3 text-start shadow-sm disabled:opacity-50",
                actif ? "border-primary bg-accent" : q > 0 ? "border-primary/40" : "border-border",
              )}
            >
              <span className={cn("leading-tight font-medium break-words", q > 0 && "pe-9")}>
                {p.nom}
              </span>
              <span>
                <span className="block font-semibold tabular-nums">{fmt.money(p.prix)}</span>
                <span
                  className={cn(
                    "block text-sm",
                    reste === 0 ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {reste === 0
                    ? t("vente.rupture")
                    : t("vente.available", { n: fmt.number(reste) })}
                </span>
              </span>
              {q > 0 && (
                <span className="absolute end-2 top-2 grid h-8 min-w-8 place-items-center rounded-full bg-primary px-2 font-semibold text-primary-foreground tabular-nums">
                  {q}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <Card className="mt-3 gap-0 p-0" data-testid="panier">
        <h2 className="px-3 pt-3 pb-1 font-medium">{t("vente.panier")}</h2>
        {panier.length === 0 ? (
          <p className="px-3 pb-3 text-sm text-muted-foreground">{t("vente.panierVide")}</p>
        ) : (
          <ul>
            {panier.map((p) => {
              const q = qtes[p.id] ?? 0;
              return (
                <li
                  key={p.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center border-t first:border-t-0"
                >
                  {/* Tapping the line reopens the keypad on that product */}
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setSelection(p.id)}
                    className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 ps-3 text-start"
                  >
                    <span className="truncate">
                      <span className="font-semibold tabular-nums">{q} ×</span> {p.nom}
                    </span>
                    <span className="font-medium whitespace-nowrap tabular-nums">
                      {fmt.money(sumBy([p], (x) => q * x.prix))}
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    className="size-14 text-muted-foreground [&_svg]:size-5"
                    aria-label={t("vente.retirerProduit", { produit: p.nom })}
                    disabled={pending}
                    onClick={() => setQte(p.id, 0)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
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
      {/* Under the thumb: the keypad while a product is selected, the payment otherwise */}
      <div
        ref={panneau}
        className="fixed inset-x-0 bottom-16 z-10 border-t bg-card/95 p-3 backdrop-blur"
      >
        {selectionne ? (
          <div className="mx-auto max-w-lg">
            <PaveNumerique
              key={selectionne.id}
              nom={selectionne.nom}
              dispo={dispo(selectionne.id)}
              dansPanier={qtes[selectionne.id] ?? 0}
              onValider={(q) => setQte(selectionne.id, q)}
              onFermer={() => setSelection("")}
            />
          </div>
        ) : (
          <div className="mx-auto grid max-w-lg gap-3">
            <div className="grid grid-cols-2 items-end gap-3">
              <div>
                <div className="text-xs text-muted-foreground">{t("common.total")}</div>
                <div
                  className="font-display text-2xl font-semibold text-primary"
                  data-testid="total"
                >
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
        )}
      </div>
      <Dialog open={!!recu} onOpenChange={(o) => !o && fermerRecu()}>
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
            <Button onClick={fermerRecu}>{t("common.close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
