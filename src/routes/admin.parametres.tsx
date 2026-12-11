import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BadgePercent, ClipboardList } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { PageHeader } from "@/components/CrudPage";
import { useParametres } from "@/lib/queries";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/parametres")({
  head: pageHead("parametres"),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const { parametres, isLoading, save } = useParametres();
  const [remiseMax, setRemiseMax] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (parametres) setRemiseMax(String(parametres.remiseMaxPct));
  }, [parametres]);
  if (isLoading || !parametres)
    return <p className="text-muted-foreground">{t("common.loading")}</p>;

  const valeur = Number(remiseMax.replace(",", "."));
  const valide = remiseMax.trim() !== "" && Number.isFinite(valeur) && valeur >= 0 && valeur <= 100;
  const enregistrer = async () => {
    if (!valide) {
      toast.error(t("parametres.remiseMaxInvalide"));
      return;
    }
    setSaving(true);
    try {
      await save({ ...parametres, remiseMaxPct: Math.round(valeur * 100) / 100 });
      toast.success(t("parametres.toastSaved"));
    } catch {
      // error toast shown by the mutation cache
    } finally {
      setSaving(false);
    }
  };
  // Saved as soon as it is switched (the change is written to the audit log by the server)
  const basculerAuto = async (on: boolean) => {
    setSaving(true);
    try {
      await save({ ...parametres, chargementAutoAccepte: on });
      toast.success(t(on ? "parametres.toastAutoOn" : "parametres.toastAutoOff"));
    } catch {
      // error toast shown by the mutation cache
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="grid max-w-xl gap-4">
      <PageHeader title={t("parametres.title")} subtitle={t("parametres.subtitle")} />
      <Card className="gap-4 p-5">
        <div className="flex items-center gap-2 font-medium">
          <BadgePercent className="size-5 text-primary" />
          {t("parametres.remiseTitle")}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="remise-max">{t("parametres.remiseMax")}</Label>
          <div className="flex items-center gap-2">
            <Input
              id="remise-max"
              type="number"
              min="0"
              max="100"
              step="0.5"
              inputMode="decimal"
              className="w-32"
              value={remiseMax}
              onChange={(e) => setRemiseMax(e.target.value)}
            />
            <span className="text-muted-foreground">%</span>
          </div>
          <p className="text-sm text-muted-foreground">{t("parametres.remiseMaxHint")}</p>
        </div>
        <Button className="justify-self-start" onClick={enregistrer} disabled={saving}>
          {saving ? t("common.saving") : t("common.save")}
        </Button>
      </Card>
      <Card className="gap-4 p-5">
        <div className="flex items-center gap-2 font-medium">
          <ClipboardList className="size-5 text-primary" />
          {t("parametres.chargementTitle")}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
          <div className="grid gap-1">
            <Label htmlFor="chargement-auto">{t("parametres.chargementAuto")}</Label>
            <p className="text-sm text-muted-foreground">{t("parametres.chargementAutoHint")}</p>
          </div>
          <Switch
            id="chargement-auto"
            checked={parametres.chargementAutoAccepte}
            onCheckedChange={basculerAuto}
            disabled={saving}
          />
        </div>
      </Card>
    </div>
  );
}
