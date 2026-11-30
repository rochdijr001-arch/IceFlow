import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Warehouse, Truck } from "lucide-react";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/CrudPage";
import { useCamions, useProduits, useStockDepot } from "@/lib/queries";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/stock")({
  head: pageHead("stock"),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { rows: produits } = useProduits();
  const { stockDepot } = useStockDepot();
  const { camions } = useCamions();
  return (
    <div>
      <PageHeader title={t("stock.title")} subtitle={t("stock.subtitle")} />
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
                const d = stockDepot[p.id] ?? 0;
                return (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      {p.nom}
                      <div className="text-xs text-muted-foreground">{p.unite}</div>
                    </TableCell>
                    <TableCell
                      className={`text-end font-semibold ${d < 50 ? "text-destructive" : ""}`}
                    >
                      {fmt.number(d)}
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
    </div>
  );
}
