import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Search, X } from "lucide-react";
import { CrudPage } from "@/components/CrudPage";
import { Input } from "@/components/ui/input";
import { usePointsDeVente, useZones } from "@/lib/queries";
import type { PointDeVente } from "@/lib/types";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { NO_ZONE, nomZone } from "@/lib/zone";

export const Route = createFileRoute("/admin/points-de-vente")({
  head: pageHead("pdv"),
  component: Page,
});

/** Lowercase and strip accents/diacritics (é → e, Arabic harakat) for matching. */
const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { rows, save, remove } = usePointsDeVente();
  const { rows: zones } = useZones();
  const [search, setSearch] = useState("");
  const query = normalize(search.trim());
  // The form's select needs a non-empty value for "no zone"
  const view = useMemo(() => rows.map((r) => ({ ...r, zoneId: r.zoneId || NO_ZONE })), [rows]);
  const zoneNames = useMemo(
    () => new Map(zones.map((z) => [z.id, nomZone(z, fmt.lang)])),
    [zones, fmt.lang],
  );
  const zoneName = (id: string) => zoneNames.get(id) ?? "";
  const filtered = useMemo(
    () =>
      query
        ? view.filter((r) =>
            [r.nom, r.responsable, r.telephone, r.adresse, zoneNames.get(r.zoneId)].some((v) =>
              normalize(v ?? "").includes(query),
            ),
          )
        : view,
    [view, query, zoneNames],
  );
  const onSave = (r: PointDeVente) => save({ ...r, zoneId: r.zoneId === NO_ZONE ? "" : r.zoneId });
  return (
    <CrudPage<PointDeVente>
      title={t("pdv.title")}
      subtitle={t("pdv.count", { n: rows.length })}
      addLabel={t("pdv.add")}
      rows={filtered}
      emptyLabel={query ? t("pdv.noResults") : undefined}
      extra={
        <div className="relative mb-4">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("pdv.search")}
            aria-label={t("pdv.search")}
            className="ps-9 pe-9 [&::-webkit-search-cancel-button]:hidden"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label={t("pdv.clearSearch")}
              className="absolute end-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      }
      onSave={onSave}
      onDelete={remove}
      columns={[
        {
          key: "nom",
          label: t("common.name"),
          render: (r) => <span className="font-medium">{r.nom}</span>,
        },
        {
          key: "zoneId",
          label: t("pdv.zone"),
          render: (r) =>
            zoneName(r.zoneId) || <span className="text-muted-foreground">{t("pdv.noZone")}</span>,
        },
        { key: "responsable", label: t("pdv.manager") },
        { key: "telephone", label: t("common.phone"), className: "whitespace-nowrap" },
        { key: "adresse", label: t("common.address") },
        {
          key: "solde",
          label: t("pdv.balance"),
          className: "text-end whitespace-nowrap",
          render: (r) => (
            <span className={r.solde > 0 ? "font-semibold text-destructive" : "text-success"}>
              {fmt.money(r.solde)}
            </span>
          ),
        },
      ]}
      fields={[
        { key: "nom", label: t("common.name") },
        {
          key: "zoneId",
          label: t("pdv.zone"),
          type: "select",
          options: [
            { value: NO_ZONE, label: t("pdv.noZone") },
            ...zones.map((z) => ({ value: z.id, label: nomZone(z, fmt.lang) })),
          ],
        },
        { key: "responsable", label: t("pdv.manager") },
        { key: "telephone", label: t("common.phone") },
        { key: "adresse", label: t("common.address") },
        { key: "solde", label: t("pdv.balanceField"), type: "money", createOnly: true },
      ]}
    />
  );
}
