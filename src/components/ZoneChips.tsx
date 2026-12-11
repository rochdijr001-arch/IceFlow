import { useTranslation } from "react-i18next";
import { MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFormat } from "@/lib/format";
import type { PointDeVente, Zone } from "@/lib/types";
import { ALL_ZONES, NO_ZONE, nomZone } from "@/lib/zone";

/**
 * Driver's zone picker: one large chip per zone, scrolls sideways on a phone.
 * "Sans zone" only appears while some clients still have no zone.
 */
export function ZoneChips({
  zones,
  clients,
  value,
  onChange,
}: {
  zones: readonly Zone[];
  clients: readonly Pick<PointDeVente, "zoneId">[];
  value: string;
  onChange: (zone: string) => void;
}) {
  const { t } = useTranslation();
  const { lang } = useFormat();
  const options = [
    { id: ALL_ZONES, label: t("livreur.allZones") },
    ...zones.map((z) => ({ id: z.id, label: nomZone(z, lang) })),
    ...(clients.some((c) => !c.zoneId) ? [{ id: NO_ZONE, label: t("livreur.noZone") }] : []),
  ];
  return (
    <div
      role="radiogroup"
      aria-label={t("livreur.zone")}
      className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]"
    >
      {options.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id || "all"}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.id)}
            className={cn(
              "flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium whitespace-nowrap transition-colors",
              active
                ? "border-primary bg-primary text-primary-foreground shadow-ice"
                : "bg-card text-foreground hover:bg-accent",
            )}
          >
            {o.id !== ALL_ZONES && o.id !== NO_ZONE && <MapPin className="size-4" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
