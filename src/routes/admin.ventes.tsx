import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/CrudPage";
import {
  useCamions,
  useHistoriqueVentes,
  usePointsDeVente,
  useProfiles,
  useZones,
  type FiltresHistorique,
  type LigneHistorique,
} from "@/lib/queries";
import { formatDateTime, jourTunis, useFormat } from "@/lib/format";
import { csvMoney, downloadCsv, toCsv } from "@/lib/csv";
import { sumBy } from "@/lib/money";
import { pageHead } from "@/lib/head";
import { nomZone } from "@/lib/zone";

export const Route = createFileRoute("/admin/ventes")({
  head: pageHead("ventes"),
  component: Page,
});

/** Rows drawn on screen; the totals and the CSV always cover every matching sale. */
const MAX_AFFICHEES = 500;
// Radix Select cannot hold "": this value stands for "no filter"
const TOUS = "__tous";

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const today = jourTunis();
  const debutMois = `${today.slice(0, 8)}01`;
  const vide: FiltresHistorique = {
    du: debutMois,
    au: today,
    livreurId: "",
    camionId: "",
    pdvId: "",
    zoneId: "",
  };
  const [filtres, setFiltres] = useState<FiltresHistorique>(vide);
  const set = (k: keyof FiltresHistorique, v: string) =>
    setFiltres((f) => ({ ...f, [k]: v === TOUS ? "" : v }));

  const { lignes, isLoading, valide } = useHistoriqueVentes(filtres);
  const { profiles } = useProfiles();
  const { camions } = useCamions();
  const { rows: clients } = usePointsDeVente();
  const { rows: zones } = useZones();
  const livreurs = profiles.filter((p) => p.role === "livreur");

  // Totals in millimes (sumBy), over every matching sale
  const totaux = useMemo(
    () => ({
      brut: sumBy(lignes, (l) => l.totalBrut),
      remise: sumBy(lignes, (l) => l.remiseMontant),
      net: sumBy(lignes, (l) => l.total),
      encaisse: sumBy(lignes, (l) => l.encaisse),
      credit: sumBy(lignes, (l) => l.credit),
    }),
    [lignes],
  );
  const zoneDe = (l: LigneHistorique) =>
    l.zoneNom ? nomZone({ nom: l.zoneNom, nomAr: l.zoneNomAr }, fmt.lang) : "";

  const exporter = () => {
    const csv = toCsv(
      [
        t("historique.dateHeure"),
        t("historique.numero"),
        t("common.driver"),
        t("common.truck"),
        t("historique.client"),
        t("historique.zone"),
        t("historique.brut"),
        t("historique.remise"),
        t("historique.net"),
        t("historique.encaisse"),
        t("historique.credit"),
      ],
      lignes.map((l) => [
        // Plain "JJ/MM/AAAA HH:mm" (no RTL isolate marks in the file)
        formatDateTime(l.createdAt, "fr"),
        l.numero,
        l.livreurNom,
        l.camionNom,
        l.pdvNom,
        zoneDe(l),
        csvMoney(l.totalBrut),
        csvMoney(l.remiseMontant),
        csvMoney(l.total),
        csvMoney(l.encaisse),
        csvMoney(l.credit),
      ]),
    );
    downloadCsv(`ventes_${filtres.du}_${filtres.au}.csv`, csv);
  };

  const filtre = (
    id: keyof FiltresHistorique,
    label: string,
    tous: string,
    options: { id: string; nom: string }[],
  ) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`f-${id}`}>{label}</Label>
      <Select value={filtres[id] || TOUS} onValueChange={(v) => set(id, v)}>
        <SelectTrigger id={`f-${id}`} className="h-11 bg-card">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TOUS}>{tous}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.nom}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  const kpis = [
    ["brut", totaux.brut],
    ["remise", totaux.remise],
    ["net", totaux.net],
    ["encaisse", totaux.encaisse],
    ["credit", totaux.credit],
  ] as const;

  return (
    <div>
      <PageHeader
        title={t("historique.title")}
        subtitle={valide ? t("historique.count", { n: lignes.length }) : undefined}
        action={
          <Button onClick={exporter} disabled={!valide || lignes.length === 0} className="h-11">
            <Download className="size-4" />
            {t("historique.export")}
          </Button>
        }
      />

      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="grid gap-1.5">
          <Label htmlFor="f-du">{t("historique.du")}</Label>
          <Input
            id="f-du"
            type="date"
            className="h-11"
            value={filtres.du}
            max={filtres.au || undefined}
            onChange={(e) => set("du", e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="f-au">{t("historique.au")}</Label>
          <Input
            id="f-au"
            type="date"
            className="h-11"
            value={filtres.au}
            min={filtres.du || undefined}
            onChange={(e) => set("au", e.target.value)}
          />
        </div>
        {filtre("livreurId", t("common.driver"), t("historique.tous"), livreurs)}
        {filtre("camionId", t("common.truck"), t("historique.tous"), camions)}
        {filtre("pdvId", t("historique.client"), t("historique.tous"), clients)}
        {filtre(
          "zoneId",
          t("historique.zone"),
          t("historique.toutes"),
          zones.map((z) => ({ id: z.id, nom: nomZone(z, fmt.lang) })),
        )}
        <div className="flex items-end sm:col-span-2 lg:col-span-3">
          <Button variant="ghost" onClick={() => setFiltres(vide)} className="h-11">
            <X className="size-4" />
            {t("historique.reset")}
          </Button>
        </div>
      </Card>

      {!valide && <p className="mb-4 text-sm text-destructive">{t("historique.invalidPeriod")}</p>}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {kpis.map(([k, v]) => (
          <Card key={k} className="gap-1 p-4" data-testid={`total-${k}`}>
            <span className="text-xs text-muted-foreground">{t(`historique.${k}`)}</span>
            <span
              className={`font-display text-lg font-semibold tabular-nums ${k === "credit" && v > 0 ? "text-destructive" : ""}`}
            >
              {fmt.money(v)}
            </span>
          </Card>
        ))}
      </div>

      {lignes.length > MAX_AFFICHEES && (
        <p className="mb-2 text-sm text-muted-foreground">
          {t("historique.limited", { n: MAX_AFFICHEES })}
        </p>
      )}
      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-secondary/60">
                <TableHead>{t("historique.dateHeure")}</TableHead>
                <TableHead>{t("historique.numero")}</TableHead>
                <TableHead>{t("common.driver")}</TableHead>
                <TableHead>{t("common.truck")}</TableHead>
                <TableHead>{t("historique.client")}</TableHead>
                <TableHead>{t("historique.zone")}</TableHead>
                <TableHead className="text-end">{t("historique.brut")}</TableHead>
                <TableHead className="text-end">{t("historique.remise")}</TableHead>
                <TableHead className="text-end">{t("historique.net")}</TableHead>
                <TableHead className="text-end">{t("historique.encaisse")}</TableHead>
                <TableHead className="text-end">{t("historique.credit")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={11} className="text-muted-foreground">
                    {t("common.loading")}
                  </TableCell>
                </TableRow>
              ) : lignes.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={11} className="text-muted-foreground">
                    {t("historique.empty")}
                  </TableCell>
                </TableRow>
              ) : (
                lignes.slice(0, MAX_AFFICHEES).map((l) => (
                  <TableRow key={l.id} className="tabular-nums">
                    <TableCell className="whitespace-nowrap">{fmt.dateTime(l.createdAt)}</TableCell>
                    <TableCell>{l.numero}</TableCell>
                    <TableCell className="whitespace-nowrap">{l.livreurNom}</TableCell>
                    <TableCell className="whitespace-nowrap">{l.camionNom}</TableCell>
                    <TableCell className="whitespace-nowrap">{l.pdvNom}</TableCell>
                    <TableCell className="whitespace-nowrap">{zoneDe(l)}</TableCell>
                    <TableCell className="text-end whitespace-nowrap">
                      {fmt.money(l.totalBrut)}
                    </TableCell>
                    <TableCell className="text-end whitespace-nowrap">
                      {l.remiseMontant > 0 ? `−${fmt.money(l.remiseMontant)}` : ""}
                    </TableCell>
                    <TableCell className="text-end font-medium whitespace-nowrap">
                      {fmt.money(l.total)}
                    </TableCell>
                    <TableCell className="text-end whitespace-nowrap">
                      {fmt.money(l.encaisse)}
                    </TableCell>
                    <TableCell
                      className={`text-end whitespace-nowrap ${l.credit > 0 ? "text-destructive" : ""}`}
                    >
                      {l.credit > 0 ? fmt.money(l.credit) : ""}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
