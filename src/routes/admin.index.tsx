import { createFileRoute } from "@tanstack/react-router";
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
import { formatDA, todayISO } from "@/lib/types";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/")({
  head: pageHead("Tableau de bord", "Ventes, encaissements, dettes et dépenses en un coup d'œil."),
  component: Dashboard,
});

function Dashboard() {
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
  const mois = now.toLocaleDateString("fr-FR", { month: "long" });
  const moisCourt = now.toLocaleDateString("fr-FR", { month: "short" });
  const dateLongue = now.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const kpis = [
    { label: "Ventes du jour", value: ventesJour, icon: TrendingUp },
    { label: "Ventes du mois", value: ventesMois, icon: CalendarDays },
    { label: "Encaissements (jour)", value: encaisseJour, icon: Wallet },
    { label: "Dettes clients", value: dettes, icon: HandCoins, warn: true },
    { label: "Dépenses (mois)", value: depenses, icon: Receipt },
  ];
  return (
    <div>
      <PageHeader
        title="Tableau de bord"
        subtitle={dateLongue.charAt(0).toUpperCase() + dateLongue.slice(1)}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((k) => (
          <Card key={k.label} className="gap-2 p-5">
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              {k.label}
              <k.icon className={`size-4 ${k.warn ? "text-destructive" : "text-primary"}`} />
            </div>
            <div className="font-display text-2xl font-semibold">{formatDA(k.value)}</div>
          </Card>
        ))}
      </div>
      <Card className="mt-6 p-5">
        <h2 className="font-display text-lg font-semibold">Ventes de {mois}</h2>
        <div className="mt-4 h-72">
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
                tickFormatter={(v: number) => `${v / 1000}k`}
              />
              <Tooltip
                formatter={(v: number) => formatDA(v)}
                labelFormatter={(l) => `${l} ${moisCourt}`}
              />
              <Area
                type="monotone"
                dataKey="v"
                name="Ventes"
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
