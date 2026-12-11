import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { TrendingUp, CalendarDays, Wallet, HandCoins, Receipt, BadgePercent } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/CrudPage";
import { useDepenses, useDettes, usePaiementsDepuis, useVentes } from "@/lib/queries";
import { sumBy } from "@/lib/money";
import { todayISO } from "@/lib/types";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/")({
  head: pageHead("dashboard"),
  component: Dashboard,
});

function Dashboard() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const now = new Date();
  const today = todayISO(now);
  const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  // Local date for the expense dates, local midnight as an instant for the timestamps
  const monthStart = todayISO(firstOfMonth);
  const monthStartTs = firstOfMonth.toISOString();
  const { ventes } = useVentes({ depuis: monthStartTs });
  const { paiements } = usePaiementsDepuis(monthStartTs);
  // Archived clients that still owe money count in the debts total
  const { debiteurs } = useDettes();
  const { rows: allDepenses } = useDepenses();

  const dayOf = (iso: string) => todayISO(new Date(iso));
  // Amounts are summed in millimes, so 3-decimal dinars never drift
  const ventesJour = sumBy(
    ventes.filter((v) => dayOf(v.date) === today),
    (v) => v.total,
  );
  // Net sales (after discounts); discounts granted shown separately
  const ventesMois = sumBy(ventes, (v) => v.total);
  const remisesMois = sumBy(ventes, (v) => v.remiseMontant);
  const encaisseJour = sumBy(
    paiements.filter((p) => dayOf(p.date) === today),
    (p) => p.montant,
  );
  const dettes = sumBy(debiteurs, (p) => p.solde);
  const depenses = sumBy(
    allDepenses.filter((d) => d.date >= monthStart),
    (d) => d.montant,
  );
  const salesData = Array.from({ length: now.getDate() }, (_, i) => {
    const day = todayISO(new Date(now.getFullYear(), now.getMonth(), i + 1));
    return {
      j: String(i + 1),
      v: sumBy(
        ventes.filter((v) => dayOf(v.date) === day),
        (v) => v.total,
      ),
    };
  });
  const mois = fmt.date(now, { month: "long" });
  const moisCourt = fmt.date(now, { month: "short" });
  const dateLongue = fmt.date(now, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const kpis = [
    { key: "salesToday", value: ventesJour, icon: TrendingUp },
    { key: "salesMonth", value: ventesMois, icon: CalendarDays },
    { key: "cashToday", value: encaisseJour, icon: Wallet },
    { key: "debts", value: dettes, icon: HandCoins, warn: true },
    { key: "expensesMonth", value: depenses, icon: Receipt },
    { key: "discountsMonth", value: remisesMois, icon: BadgePercent },
  ];
  return (
    <div>
      <PageHeader
        title={t("dashboard.title")}
        subtitle={dateLongue.charAt(0).toUpperCase() + dateLongue.slice(1)}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {kpis.map((k) => (
          <Card key={k.key} className="gap-2 p-5" data-testid={`kpi-${k.key}`}>
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              {t(`dashboard.${k.key}`)}
              <k.icon className={`size-4 ${k.warn ? "text-destructive" : "text-primary"}`} />
            </div>
            <div className="font-display text-2xl font-semibold">{fmt.money(k.value)}</div>
          </Card>
        ))}
      </div>
      <Card className="mt-6 p-5">
        <h2 className="font-display text-lg font-semibold">
          {t("dashboard.salesOf", { month: mois })}
        </h2>
        {/* Time axis reads left to right in both languages */}
        <div className="mt-4 h-72" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={salesData}>
              <defs>
                <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.4} />
                  <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="j" stroke="var(--muted-foreground)" fontSize={12} />
              <YAxis
                stroke="var(--muted-foreground)"
                fontSize={12}
                tickFormatter={(v: number) => fmt.compact(v)}
              />
              <Tooltip
                formatter={(v: number) => fmt.money(v)}
                labelFormatter={(l) => `${l} ${moisCourt}`}
              />
              <Area
                type="monotone"
                dataKey="v"
                name={t("dashboard.salesSeries")}
                stroke="var(--chart-1)"
                strokeWidth={2.5}
                fill="url(#g)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
