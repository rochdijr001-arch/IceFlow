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
import { PageHeader } from "@/components/CrudPage";
import { useDettes, useEnregistrerPaiement } from "@/lib/queries";
import { useFormat } from "@/lib/format";
import { parseMoney, sumBy, toMillimes } from "@/lib/money";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/dettes")({
  head: pageHead("dettes"),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  // Archived clients are listed too: their debt is still due
  const { debiteurs: debtors } = useDettes();
  const paiement = useEnregistrerPaiement();
  const [pay, setPay] = useState<Record<string, string>>({});
  const total = sumBy(debtors, (p) => p.solde);
  const encaisser = (id: string, solde: number) => {
    const m = parseMoney(pay[id] ?? "");
    if (m === null || m <= 0) {
      toast.error(t("errors.invalidAmount"));
      return;
    }
    if (toMillimes(m) > toMillimes(solde)) {
      toast.error(t("errors.overpayment", { amount: fmt.money(solde) }));
      return;
    }
    paiement.mutate(
      { pdvId: id, montant: m },
      {
        onSuccess: () => {
          setPay((x) => ({ ...x, [id]: "" }));
          toast.success(t("dettes.toastPaid", { amount: fmt.money(m) }));
        },
      },
    );
  };
  return (
    <div>
      <PageHeader
        title={t("dettes.title")}
        subtitle={t("dettes.totalDue", { amount: fmt.money(total) })}
      />
      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-secondary/60">
                <TableHead>{t("dettes.pdv")}</TableHead>
                <TableHead>{t("common.phone")}</TableHead>
                <TableHead className="text-end">{t("dettes.balanceDue")}</TableHead>
                <TableHead className="text-end">{t("dettes.collect")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {debtors.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                    {t("dettes.empty")}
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
                  <TableCell className="text-end font-semibold whitespace-nowrap text-destructive">
                    {fmt.money(p.solde)}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      <Input
                        type="number"
                        step="0.001"
                        min={0}
                        max={p.solde}
                        inputMode="decimal"
                        className="w-32"
                        placeholder={t("dettes.amountPlaceholder")}
                        aria-label={t("dettes.amountFor", { nom: p.nom })}
                        value={pay[p.id] ?? ""}
                        onChange={(e) => setPay({ ...pay, [p.id]: e.target.value })}
                      />
                      <Button
                        size="sm"
                        disabled={paiement.isPending}
                        onClick={() => encaisser(p.id, p.solde)}
                      >
                        {t("dettes.collect")}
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
