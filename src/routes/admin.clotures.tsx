import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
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
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/clotures")({
  head: pageHead("clotures"),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { clotures } = useClotures();
  const valider = useValiderCloture();
  const [comments, setComments] = useState<Record<string, string>>({});
  const aTraiter = clotures.filter((c) => c.statut === "Conforme" || c.statut === "Écart").length;
  const decide = (id: string, decision: "Validée" | "Rejetée") =>
    valider.mutate(
      { clotureId: id, decision, commentaire: comments[id] ?? "" },
      {
        onSuccess: () =>
          toast.success(
            decision === "Validée" ? t("clotures.toastValidated") : t("clotures.toastRejected"),
          ),
      },
    );
  return (
    <div>
      <PageHeader
        title={t("clotures.title")}
        subtitle={t("clotures.toValidate", { n: aTraiter })}
      />
      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-secondary/60">
                <TableHead>{t("common.date")}</TableHead>
                <TableHead>{t("common.driver")}</TableHead>
                <TableHead className="text-end">{t("clotures.expected")}</TableHead>
                <TableHead className="text-end">{t("clotures.handedIn")}</TableHead>
                <TableHead className="text-end">{t("common.gap")}</TableHead>
                <TableHead>{t("clotures.justification")}</TableHead>
                <TableHead>{t("common.status")}</TableHead>
                <TableHead className="text-end">{t("clotures.decision")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {clotures.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                    {t("clotures.empty")}
                  </TableCell>
                </TableRow>
              )}
              {clotures.map((c) => {
                const ouverte = c.statut === "Conforme" || c.statut === "Écart";
                return (
                  <TableRow key={c.id} data-testid={`cloture-${c.livreur}`}>
                    <TableCell className="whitespace-nowrap">
                      {c.date ? fmt.date(c.date) : ""}
                    </TableCell>
                    <TableCell className="font-medium">{c.livreur}</TableCell>
                    <TableCell className="text-end whitespace-nowrap">
                      {fmt.money(c.attendu)}
                    </TableCell>
                    <TableCell className="text-end whitespace-nowrap">
                      {fmt.money(c.remis)}
                    </TableCell>
                    <TableCell
                      className={`text-end font-semibold whitespace-nowrap ${c.ecart !== 0 ? "text-destructive" : "text-success"}`}
                    >
                      {fmt.money(c.ecart)}
                    </TableCell>
                    <TableCell className="max-w-56 text-sm text-muted-foreground">
                      {c.justification ?? t("common.dash")}
                      {c.commentaireAdmin && (
                        <div className="text-foreground">
                          {t("clotures.adminComment", { comment: c.commentaireAdmin })}
                        </div>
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
                            placeholder={t("clotures.commentPlaceholder")}
                            aria-label={t("clotures.commentFor", { livreur: c.livreur })}
                            value={comments[c.id] ?? ""}
                            onChange={(e) => setComments({ ...comments, [c.id]: e.target.value })}
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={valider.isPending}
                            onClick={() => decide(c.id, "Rejetée")}
                          >
                            {t("clotures.reject")}
                          </Button>
                          <Button
                            size="sm"
                            disabled={valider.isPending}
                            onClick={() => decide(c.id, "Validée")}
                          >
                            {t("clotures.validate")}
                          </Button>
                        </div>
                      ) : (
                        <span className="block text-end text-xs text-muted-foreground">
                          {t("clotures.done")}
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
