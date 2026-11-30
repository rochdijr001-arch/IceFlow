import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/CrudPage";
import {
  useCloture,
  useCloturerTournee,
  usePaiementsTournee,
  usePointsDeVente,
  useProduits,
  useTourneeLivreur,
  useVentes,
} from "@/lib/queries";
import { formatDA } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/livreur/cloture")({
  head: pageHead("Clôturer la tournée", "Résumé des ventes, de la caisse et du stock restant."),
  component: Page,
});

function Page() {
  const { profile } = Route.useRouteContext();
  const { tournee: t, camion, isLoading } = useTourneeLivreur(profile.id);
  const { ventes } = useVentes({ tourneeId: t?.id });
  const { rows: produits } = useProduits();
  const { rows: pointsDeVente } = usePointsDeVente();
  const { cloture } = useCloture(t?.id);
  const { paiements } = usePaiementsTournee(t?.id);
  const cloturerMut = useCloturerTournee();
  const [remis, setRemis] = useState("");
  const [justification, setJustification] = useState("");
  if (isLoading) return <p className="text-muted-foreground">Chargement…</p>;
  if (!t || !camion) return <p className="text-muted-foreground">Aucune tournée active.</p>;
  const total = ventes.reduce((a, v) => a + v.total, 0);
  // Same rule as the server: every cash payment on the tournée, sales and old debts
  const cash = paiements.filter((p) => p.mode === "espèces").reduce((a, p) => a + p.montant, 0);
  const dettesEncaissees = paiements.filter((p) => !p.venteId).reduce((a, p) => a + p.montant, 0);
  const done = t.statut === "Terminée";
  const montantRemis = remis === "" ? cash : Number(remis);
  const ecart = montantRemis - cash;
  const cloturer = () => {
    if (ecart !== 0 && !justification.trim()) {
      toast.error("Justifiez l'écart de caisse");
      return;
    }
    cloturerMut.mutate(
      { tourneeId: t.id, remis: montantRemis, justification },
      { onSuccess: () => toast.success("Tournée clôturée") },
    );
  };
  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-semibold">Clôture</h1>
        <StatusBadge value={t.statut} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Card className="gap-1 p-4">
          <span className="text-xs text-muted-foreground">Ventes ({ventes.length})</span>
          <span className="font-display text-lg font-semibold">{formatDA(total)}</span>
        </Card>
        <Card className="gap-1 bg-gradient-ice p-4 text-primary-foreground shadow-ice">
          <span className="text-xs opacity-80">Caisse à remettre</span>
          <span className="font-display text-lg font-semibold">{formatDA(cash)}</span>
        </Card>
      </div>
      {total > cash - dettesEncaissees && (
        <p className="mt-2 text-sm text-destructive">
          Crédit accordé : {formatDA(total - (cash - dettesEncaissees))}
        </p>
      )}
      {dettesEncaissees > 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          Dont dettes encaissées : {formatDA(dettesEncaissees)}
        </p>
      )}
      <h2 className="mt-6 mb-2 font-semibold">Ventes</h2>
      <Card className="gap-0 p-0">
        {ventes.length === 0 && <p className="p-4 text-sm text-muted-foreground">Aucune vente.</p>}
        {ventes.map((v) => (
          <div
            key={v.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b p-3 text-sm last:border-0"
          >
            <span className="truncate">{pointsDeVente.find((p) => p.id === v.pdvId)?.nom}</span>
            <span className="font-medium">{formatDA(v.total)}</span>
          </div>
        ))}
      </Card>
      <h2 className="mt-6 mb-2 font-semibold">Stock restant</h2>
      <Card className="gap-0 p-0">
        {produits.map((p) => (
          <div
            key={p.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b p-3 text-sm last:border-0"
          >
            <span className="truncate">{p.nom}</span>
            <span className="font-medium">{camion.stock[p.id] ?? 0}</span>
          </div>
        ))}
      </Card>
      {done ? (
        cloture && (
          <Card className="mt-6 gap-1 p-4 text-sm">
            <div className="flex justify-between">
              <span>Montant remis</span>
              <span className="font-medium">{formatDA(cloture.remis)}</span>
            </div>
            <div
              className={`flex justify-between ${cloture.ecart !== 0 ? "text-destructive" : "text-success"}`}
            >
              <span>Écart</span>
              <span className="font-medium">{formatDA(cloture.ecart)}</span>
            </div>
            {cloture.justification && (
              <p className="text-muted-foreground">{cloture.justification}</p>
            )}
          </Card>
        )
      ) : (
        <div className="mt-6 grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="remis">Montant remis (DA)</Label>
            <Input
              id="remis"
              type="number"
              inputMode="numeric"
              placeholder={String(cash)}
              value={remis}
              onChange={(e) => setRemis(e.target.value)}
            />
          </div>
          {ecart !== 0 && (
            <div className="grid gap-1.5">
              <Label htmlFor="justif" className="text-destructive">
                Écart de {formatDA(ecart)} : justification obligatoire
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
        {done ? "Tournée clôturée" : "Clôturer la tournée"}
      </Button>
    </div>
  );
}
