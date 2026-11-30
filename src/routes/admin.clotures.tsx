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
import { PageHeader, StatusBadge } from "@/components/CrudPage";
import { useClotures, useValiderCloture } from "@/lib/queries";
import { formatDA } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/clotures")({
  head: pageHead("Clôtures", "Validation des clôtures de tournée et écarts de caisse."),
  component: Page,
});

function Page() {
  const { clotures } = useClotures();
  const valider = useValiderCloture();
  const [comments, setComments] = useState<Record<string, string>>({});
  const aTraiter = clotures.filter((c) => c.statut === "Conforme" || c.statut === "Écart").length;
  const decide = (id: string, decision: "Validée" | "Rejetée") =>
    valider.mutate(
      { clotureId: id, decision, commentaire: comments[id] ?? "" },
      { onSuccess: () => toast.success(`Clôture ${decision.toLowerCase()}`) },
    );
  return (
    <div>
      <PageHeader title="Clôtures" subtitle={`${aTraiter} à valider`} />
      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-secondary/60">
                <TableHead>Date</TableHead>
                <TableHead>Livreur</TableHead>
                <TableHead className="text-right">Attendu</TableHead>
                <TableHead className="text-right">Remis</TableHead>
                <TableHead className="text-right">Écart</TableHead>
                <TableHead>Justification</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="text-right">Décision</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {clotures.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                    Aucune clôture
                  </TableCell>
                </TableRow>
              )}
              {clotures.map((c) => {
                const ouverte = c.statut === "Conforme" || c.statut === "Écart";
                return (
                  <TableRow key={c.id} data-testid={`cloture-${c.livreur}`}>
                    <TableCell className="whitespace-nowrap">{c.date}</TableCell>
                    <TableCell className="font-medium">{c.livreur}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {formatDA(c.attendu)}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {formatDA(c.remis)}
                    </TableCell>
                    <TableCell
                      className={`text-right font-semibold whitespace-nowrap ${c.ecart !== 0 ? "text-destructive" : "text-success"}`}
                    >
                      {formatDA(c.ecart)}
                    </TableCell>
                    <TableCell className="max-w-56 text-sm text-muted-foreground">
                      {c.justification ?? "—"}
                      {c.commentaireAdmin && (
                        <div className="text-foreground">Admin : {c.commentaireAdmin}</div>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge value={c.statut} />
                    </TableCell>
                    <TableCell>
                      {ouverte ? (
                        <div className="flex justify-end gap-2">
                          <Input
                            className="w-36"
                            placeholder="Commentaire"
                            aria-label={`Commentaire ${c.livreur}`}
                            value={comments[c.id] ?? ""}
                            onChange={(e) => setComments({ ...comments, [c.id]: e.target.value })}
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={valider.isPending}
                            onClick={() => decide(c.id, "Rejetée")}
                          >
                            Rejeter
                          </Button>
                          <Button
                            size="sm"
                            disabled={valider.isPending}
                            onClick={() => decide(c.id, "Validée")}
                          >
                            Valider
                          </Button>
                        </div>
                      ) : (
                        <span className="block text-right text-xs text-muted-foreground">
                          Traitée
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
