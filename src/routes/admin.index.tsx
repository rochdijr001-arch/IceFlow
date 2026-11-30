import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { TrendingUp, CalendarDays, Wallet, HandCoins, Receipt } from "lucide-react";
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
import { useDepenses, usePaiementsDepuis, usePointsDeVente, useVentes } from "@/lib/queries";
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
  const monthStart = todayISO(new Date(now.getFullYear(), now.getMonth(), 1));
  const { ventes } = useVentes({ depuis: monthStart });
  const { paiements } = usePaiementsDepuis(monthStart);
  const { rows: pointsDeVente } = usePointsDeVente();
  const { rows: allDepenses } = useDepenses();

  const dayOf = (iso: string) => todayISO(new Date(iso));
  const ventesJour = ventes.filter((v) => dayOf(v.date) === today).reduce((a, v) => a + v.total, 0);
  const ventesMois = ventes.reduce((a, v) => a + v.total, 0);
  const encaisseJour = paiements
    .filter((p) => dayOf(p.date) === today)
    .reduce((a, p) => a + p.montant, 0);
  const dettes = pointsDeVente.filter((p) => p.solde > 0).reduce((a, p) => a + p.solde, 0);
  const depenses = allDepenses
    .filter((d) => d.date >= monthStart)
    .reduce((a, d) => a + d.montant, 0);
  const salesData = Array.from({ length: now.getDate() }, (_, i) => {
    const day = todayISO(new Date(now.getFullYear(), now.getMonth(), i + 1));
    return {
      j: String(i + 1),
      v: ventes.filter((v) => dayOf(v.date) === day).reduce((a, v) => a + v.total, 0),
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
  ];
  return (
    <div>
      <PageHeader
        title={t("dashboard.title")}
        subtitle={dateLongue.charAt(0).toUpperCase() + dateLongue.slice(1)}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((k) => (
          <Card key={k.key} className="gap-2 p-5">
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
