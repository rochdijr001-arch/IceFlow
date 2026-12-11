import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MapPin, Phone, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ZoneChips } from "@/components/ZoneChips";
import { useMonCamion, usePointsDeVente, useZones } from "@/lib/queries";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { clientsDeLaZone, useZoneCourante } from "@/lib/zone";

export const Route = createFileRoute("/livreur/")({
  head: pageHead("clients"),
  component: Page,
});

/** Lowercase and strip accents/diacritics (é → e, Arabic harakat) for matching. */
const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { profile } = Route.useRouteContext();
  const { camion } = useMonCamion(profile.id);
  const { rows: clients, isLoading } = usePointsDeVente();
  const { rows: zones } = useZones();
  const [zone, setZone] = useZoneCourante(zones);
  const [search, setSearch] = useState("");
  const query = normalize(search.trim());
  const visibles = useMemo(
    () =>
      clientsDeLaZone(clients, zone).filter(
        (c) => !query || normalize(`${c.nom} ${c.adresse}`).includes(query),
      ),
    [clients, zone, query],
  );
  return (
    <div>
      <div className="mb-3">
        <h1 className="font-display text-2xl font-semibold">{t("livreur.clients")}</h1>
        {camion && <p className="truncate text-sm text-muted-foreground">{camion.nom}</p>}
      </div>
      <ZoneChips zones={zones} clients={clients} value={zone} onChange={setZone} />
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("livreur.search")}
          aria-label={t("livreur.search")}
          className="h-11 bg-card ps-9"
        />
      </div>
      {isLoading ? (
        <p className="text-muted-foreground">{t("common.loading")}</p>
      ) : visibles.length === 0 ? (
        <p className="text-muted-foreground">{t("livreur.noClients")}</p>
      ) : (
        <>
          <p className="mb-2 text-sm text-muted-foreground">
            {t("livreur.clientsCount", { n: visibles.length })}
          </p>
          <div className="grid gap-3">
            {visibles.map((p) => (
              <Card key={p.id} className="gap-2 p-0">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center">
                  <Link
                    to="/livreur/vente"
                    search={{ pdv: p.id }}
                    className="min-w-0 rounded-s-xl p-4 hover:bg-accent/50"
                  >
                    <div className="truncate font-medium">{p.nom}</div>
                    {p.adresse && (
                      <div className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                        <MapPin className="size-3 shrink-0" />
                        {p.adresse}
                      </div>
                    )}
                    {p.solde > 0 && (
                      <div className="mt-1 text-xs text-destructive">
                        {t("livreur.balanceDue", { amount: fmt.money(p.solde) })}
                      </div>
                    )}
                  </Link>
                  {p.telephone && (
                    <a
                      href={`tel:${p.telephone.replace(/\s/g, "")}`}
                      aria-label={t("livreur.call", { nom: p.nom })}
                      className="m-2 grid size-11 place-items-center rounded-full text-primary hover:bg-accent"
                    >
                      <Phone className="size-5" />
                    </a>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
