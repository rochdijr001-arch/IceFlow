import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/CrudPage";
import { useEnregistrerPaiement, usePointsDeVente } from "@/lib/queries";
import { formatDA } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/dettes")({
  head: pageHead("Dettes clients", "Soldes impayés des points de vente."),
  component: Page,
});

function Page() {
  const { rows: pointsDeVente } = usePointsDeVente();
  const paiement = useEnregistrerPaiement();
  const [pay, setPay] = useState<Record<string, number>>({});
  const debtors = pointsDeVente.filter((p) => p.solde > 0).sort((a, b) => b.solde - a.solde);
  const total = debtors.reduce((a, p) => a + p.solde, 0);
  const encaisser = (id: string) => {
    const m = pay[id] ?? 0;
    if (m <= 0) return;
    paiement.mutate(
      { pdvId: id, montant: m },
      {
        onSuccess: () => {
          setPay((x) => ({ ...x, [id]: 0 }));
          toast.success(`Paiement de ${formatDA(m)} enregistré`);
        },
      },
    );
  };
  return (
    <div>
      <PageHeader title="Dettes clients" subtitle={`Total dû : ${formatDA(total)}`} />
      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-secondary/60">
                <TableHead>Point de vente</TableHead>
                <TableHead>Téléphone</TableHead>
                <TableHead className="text-right">Solde dû</TableHead>
                <TableHead className="text-right">Encaisser</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {debtors.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                    Aucune dette en cours 🎉
                  </TableCell>
                </TableRow>
              )}
              {debtors.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">
                    {p.nom}
                    <div className="text-xs text-muted-foreground">{p.responsable}</div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{p.telephone}</TableCell>
                  <TableCell className="text-right font-semibold whitespace-nowrap text-destructive">
                    {formatDA(p.solde)}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      <Input
                        type="number"
                        className="w-28"
                        placeholder="Montant"
                        aria-label={`Montant ${p.nom}`}
                        value={pay[p.id] || ""}
                        onChange={(e) => setPay({ ...pay, [p.id]: Number(e.target.value) })}
                      />
                      <Button
                        size="sm"
                        disabled={paiement.isPending}
                        onClick={() => encaisser(p.id)}
                      >
                        Encaisser
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
