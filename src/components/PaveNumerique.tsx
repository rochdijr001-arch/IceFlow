import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Delete, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFormat } from "@/lib/format";
import { appuyer, type Touche } from "@/lib/pave";
import { cn } from "@/lib/utils";

const CHIFFRES = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
const TOUCHE =
  "h-14 text-2xl font-semibold tabular-nums touch-manipulation select-none [&_svg]:size-7";

/**
 * On-screen keypad for the quantity of one product. There is no input field, so the phone's own
 * keyboard never opens. Mount it with key={product id}: each product starts from its own quantity.
 */
export function PaveNumerique({
  nom,
  dispo,
  dansPanier,
  onValider,
  onFermer,
}: {
  nom: string;
  /** Units left in the truck. */
  dispo: number;
  /** Quantity already in the cart (0 = not in the cart). */
  dansPanier: number;
  /** New quantity of the cart line; 0 = remove the line. */
  onValider: (qte: number) => void;
  onFermer: () => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  // null = untouched: the cart quantity is shown and the first digit replaces it
  const [saisie, setSaisie] = useState<string | null>(null);
  const qte = saisie === null ? dansPanier : Number(saisie || 0);
  const trop = qte > dispo;
  const taper = (touche: Touche) =>
    setSaisie((s) => appuyer(s ?? (touche === "effacer" ? String(dansPanier || "") : ""), touche));

  return (
    <div role="group" aria-label={t("vente.pave")} className="grid gap-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3">
        <div className="min-w-0">
          <div className="truncate font-medium">{nom}</div>
          <p
            role={trop ? "alert" : undefined}
            className={cn("text-sm text-muted-foreground", trop && "font-medium text-destructive")}
          >
            {trop
              ? t("vente.stockDepasse", { n: fmt.number(dispo) })
              : t("vente.available", { n: fmt.number(dispo) })}
          </p>
        </div>
        <output
          aria-label={t("vente.quantite")}
          data-testid="quantite"
          className={cn(
            "font-display text-5xl leading-none font-semibold tabular-nums",
            trop ? "text-destructive" : qte === 0 && "text-muted-foreground",
          )}
        >
          {qte}
        </output>
        <Button
          variant="ghost"
          className="size-14 [&_svg]:size-6"
          aria-label={t("vente.fermerPave")}
          onClick={onFermer}
        >
          <X />
        </Button>
      </div>
      {/* Same layout in both languages, like a phone keypad */}
      <div dir="ltr" className="grid grid-cols-[1fr_1fr_1fr_1.35fr] gap-2">
        <div className="col-span-3 grid grid-cols-3 gap-2">
          {CHIFFRES.map((c) => (
            <Button key={c} variant="outline" className={TOUCHE} onClick={() => taper(c)}>
              {c}
            </Button>
          ))}
          <Button variant="outline" className={cn(TOUCHE, "col-span-3")} onClick={() => taper("0")}>
            0
          </Button>
        </div>
        <div className="grid grid-rows-4 gap-2">
          <Button
            variant="secondary"
            className={TOUCHE}
            aria-label={t("vente.effacer")}
            onClick={() => taper("effacer")}
          >
            <Delete />
          </Button>
          <Button
            variant="secondary"
            className={TOUCHE}
            aria-label={t("vente.toutEffacer")}
            onClick={() => taper("C")}
          >
            C
          </Button>
          <Button
            className="row-span-2 h-full touch-manipulation bg-gradient-ice px-1 text-lg font-semibold shadow-ice"
            disabled={trop || (qte === 0 && dansPanier === 0)}
            onClick={() => onValider(qte)}
          >
            {dansPanier === 0
              ? t("vente.ajouter")
              : qte === 0
                ? t("vente.retirer")
                : t("vente.modifier")}
          </Button>
        </div>
      </div>
    </div>
  );
}
