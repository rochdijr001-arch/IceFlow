import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Minus, Plus, Snowflake } from "lucide-react";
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
import {
  useEnregistrerPaiement,
  useEnregistrerVente,
  usePointsDeVente,
  useProduits,
  useTourneeLivreur,
  type VenteResult,
} from "@/lib/queries";
import { formatDA, formatDateFR } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/livreur/vente")({
  head: pageHead("Nouvelle vente", "Enregistrer une vente à un point de vente."),
  component: Page,
});

type Recu = VenteResult & {
  pdvId: string;
  lignes: { produitId: string; qte: number; prix: number }[];
};

function Page() {
  const { profile } = Route.useRouteContext();
  const { tournee: t, camion, isLoading } = useTourneeLivreur(profile.id);
  const { rows: produits } = useProduits();
  const { rows: pointsDeVente } = usePointsDeVente();
  const vente = useEnregistrerVente();
  const paiement = useEnregistrerPaiement();
  const [pdvId, setPdvId] = useState("");
  const [qtes, setQtes] = useState<Record<string, number>>({});
  const [cash, setCash] = useState("");
  const [recu, setRecu] = useState<Recu | null>(null);
  // Same id for every retry of one sale: the server ignores duplicates (flaky mobile network).
  const [venteId, setVenteId] = useState(() => crypto.randomUUID());
  if (isLoading) return <p className="text-muted-foreground">Chargement…</p>;
  if (!t || !camion) return <p className="text-muted-foreground">Aucune tournée active.</p>;
  if (t.statut === "Terminée")
    return (
      <p className="text-muted-foreground">
        Tournée clôturée.{" "}
        <Link to="/livreur/cloture" className="text-primary underline">
          Voir le résumé
        </Link>
      </p>
    );

  const total = produits.reduce((a, p) => a + (qtes[p.id] ?? 0) * p.prix, 0);
  const encaisse = cash === "" ? total : Number(cash);
  const change = (id: string, d: number) =>
    setQtes((q) => ({
      ...q,
      [id]: Math.min(camion.stock[id] ?? 0, Math.max(0, (q[id] ?? 0) + d)),
    }));
  const pdvs = t.pdvIds.map((id) => pointsDeVente.find((p) => p.id === id)).filter((p) => !!p);

  // No products + cash entered = collecting an old debt on this tournée
  const encaissementSeul = total === 0 && Number(cash) > 0;
  const pending = vente.isPending || paiement.isPending;
  const valider = () => {
    if (!pdvId) {
      toast.error("Choisissez un point de vente");
      return;
    }
    if (encaissementSeul) {
      const montant = Number(cash);
      paiement.mutate(
        { pdvId, montant, tourneeId: t.id },
        {
          onSuccess: (p) => {
            setRecu({
              id: p.id,
              numero: 0,
              total: 0,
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
    if (total === 0) {
      toast.error("Ajoutez au moins un produit, ou saisissez un montant pour encaisser une dette");
      return;
    }
    const lignes = produits
      .filter((p) => (qtes[p.id] ?? 0) > 0)
      .map((p) => ({ produitId: p.id, qte: qtes[p.id] ?? 0, prix: p.prix }));
    vente.mutate(
      { venteId, tourneeId: t.id, pdvId, lignes, encaisse },
      {
        onSuccess: (r) => {
          setRecu({ ...r, pdvId, lignes });
          setQtes({});
          setCash("");
          setPdvId("");
          setVenteId(crypto.randomUUID());
        },
      },
    );
  };

  return (
    <div className="pb-36">
      <h1 className="mb-4 font-display text-2xl font-semibold">Nouvelle vente</h1>
      <div className="mb-4 grid gap-1.5">
        <Label htmlFor="pdv">Point de vente</Label>
        <Select value={pdvId} onValueChange={setPdvId}>
          <SelectTrigger id="pdv" className="h-11 bg-card">
            <SelectValue placeholder="Choisir un point de vente" />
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
                  {formatDA(p.prix)} · dispo {dispo}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="icon"
                  variant="outline"
                  className="size-10 rounded-full"
                  aria-label={`Moins ${p.nom}`}
                  onClick={() => change(p.id, -1)}
                  disabled={q === 0}
                >
                  <Minus className="size-4" />
                </Button>
                <span className="w-8 text-center font-display text-lg font-semibold">{q}</span>
                <Button
                  size="icon"
                  className="size-10 rounded-full"
                  aria-label={`Plus ${p.nom}`}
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
      <div className="fixed inset-x-0 bottom-16 z-10 border-t bg-card/95 p-4 backdrop-blur">
        <div className="mx-auto grid max-w-lg gap-3">
          <div className="grid grid-cols-2 items-end gap-3">
            <div>
              <div className="text-xs text-muted-foreground">Total</div>
              <div className="font-display text-2xl font-semibold text-primary" data-testid="total">
                {formatDA(total)}
              </div>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="cash" className="text-xs">
                Montant encaissé (DA)
              </Label>
              <Input
                id="cash"
                type="number"
                inputMode="numeric"
                placeholder={String(total)}
                value={cash}
                onChange={(e) => setCash(e.target.value)}
              />
            </div>
          </div>
          {encaisse < total && (
            <p className="text-xs text-destructive">
              Reste à crédit : {formatDA(total - encaisse)}
            </p>
          )}
          <Button
            size="lg"
            className="bg-gradient-ice shadow-ice"
            onClick={valider}
            disabled={pending}
          >
            {pending
              ? "Enregistrement…"
              : encaissementSeul
                ? "Encaisser la dette"
                : "Valider la vente"}
          </Button>
        </div>
      </div>
      <Dialog open={!!recu} onOpenChange={(o) => !o && setRecu(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Snowflake className="size-5 text-primary" />
              {recu && recu.lignes.length === 0 ? "Reçu d'encaissement" : "Reçu de vente"}
            </DialogTitle>
          </DialogHeader>
          {recu && (
            <div className="grid gap-2 font-mono text-sm">
              <div className="text-muted-foreground">
                {recu.numero ? `N° ${recu.numero} · ` : ""}
                {formatDateFR(recu.date)}
              </div>
              <div className="font-sans font-medium">
                {pointsDeVente.find((p) => p.id === recu.pdvId)?.nom}
              </div>
              {recu.lignes.length > 0 && (
                <div className="border-y border-dashed py-2">
                  {recu.lignes.map((l) => (
                    <div key={l.produitId} className="flex justify-between gap-2">
                      <span className="truncate">
                        {l.qte} × {produits.find((p) => p.id === l.produitId)?.nom}
                      </span>
                      <span className="whitespace-nowrap">{formatDA(l.qte * l.prix)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex justify-between font-semibold">
                <span>Total</span>
                <span>{formatDA(recu.total)}</span>
              </div>
              <div className="flex justify-between">
                <span>Encaissé</span>
                <span>{formatDA(recu.encaisse)}</span>
              </div>
              {recu.total > recu.encaisse && (
                <div className="flex justify-between text-destructive">
                  <span>À crédit</span>
                  <span>{formatDA(recu.total - recu.encaisse)}</span>
                </div>
              )}
              {recu.encaisse > recu.total && (
                <div className="flex justify-between">
                  <span>Déduit de la dette</span>
                  <span>{formatDA(recu.encaisse - recu.total)}</span>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setRecu(null)}>Fermer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
