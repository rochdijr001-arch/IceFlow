import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { CrudPage } from "@/components/CrudPage";
import { useAchats, useEnregistrerAchat, useFournisseurs, useProduits } from "@/lib/queries";
import { todayISO, type Fournisseur } from "@/lib/types";
import { parseMoney, sumBy } from "@/lib/money";
import { useFormat } from "@/lib/format";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/admin/fournisseurs")({
  head: pageHead("fournisseurs"),
  component: Page,
});

const NONE = "__none__";
const vide = () => ({
  fournisseurId: "",
  date: todayISO(),
  libelle: "",
  montant: "",
  produitId: NONE,
  qte: "",
});

function Page() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { rows, save, remove } = useFournisseurs();
  const { rows: produits } = useProduits();
  const { achats } = useAchats();
  const enregistrer = useEnregistrerAchat();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(vide);
  const nomFournisseur = (id: string) => rows.find((f) => f.id === id)?.nom ?? t("common.dash");
  const nomProduit = (id: string | null) =>
    id ? (produits.find((p) => p.id === id)?.nom ?? t("common.dash")) : t("common.dash");

  const saveAchat = () => {
    const montant = parseMoney(form.montant);
    const avecProduit = form.produitId !== NONE;
    const qte = avecProduit ? Math.trunc(Number(form.qte)) : null;
    if (!form.fournisseurId) {
      toast.error(t("achats.toastSupplier"));
      return;
    }
    if (montant === null || montant <= 0) {
      toast.error(t("errors.invalidAmount"));
      return;
    }
    if (avecProduit && (!qte || qte <= 0)) {
      toast.error(t("errors.productQtyTogether"));
      return;
    }
    enregistrer.mutate(
      {
        fournisseurId: form.fournisseurId,
        date: form.date,
        libelle: form.libelle.trim() || t("achats.defaultLabel"),
        montant,
        produitId: avecProduit ? form.produitId : null,
        qte,
      },
      {
        onSuccess: () => {
          toast.success(t("achats.toastSaved"));
          setOpen(false);
          setForm(vide());
        },
      },
    );
  };

  return (
    <div className="grid gap-8">
      <CrudPage<Fournisseur>
        title={t("fournisseurs.title")}
        addLabel={t("fournisseurs.add")}
        rows={rows}
        onSave={save}
        onDelete={remove}
        columns={[
          {
            key: "nom",
            label: t("common.name"),
            render: (r) => <span className="font-medium">{r.nom}</span>,
          },
          { key: "contact", label: t("common.contact") },
          { key: "telephone", label: t("common.phone"), className: "whitespace-nowrap" },
          { key: "produit", label: t("fournisseurs.supply") },
        ]}
        fields={[
          { key: "nom", label: t("common.name") },
          { key: "contact", label: t("common.contact") },
          { key: "telephone", label: t("common.phone") },
          { key: "produit", label: t("fournisseurs.supply") },
        ]}
      />

      <section aria-labelledby="achats-title" className="grid gap-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
          <div className="min-w-0">
            <h2 id="achats-title" className="font-display text-xl font-semibold">
              {t("achats.title")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("achats.total", { amount: fmt.money(sumBy(achats, (a) => a.montant)) })}
            </p>
          </div>
          <Button onClick={() => setOpen(true)} disabled={rows.length === 0}>
            <ShoppingCart className="size-4" />
            <span className="hidden sm:inline">{t("achats.add")}</span>
          </Button>
        </div>
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-secondary/60">
                  <TableHead>{t("common.date")}</TableHead>
                  <TableHead>{t("achats.supplier")}</TableHead>
                  <TableHead>{t("achats.label")}</TableHead>
                  <TableHead>{t("common.product")}</TableHead>
                  <TableHead className="text-end">{t("stock.qty")}</TableHead>
                  <TableHead className="text-end">{t("common.amount")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {achats.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      {t("achats.empty")}
                    </TableCell>
                  </TableRow>
                )}
                {achats.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="whitespace-nowrap">{fmt.date(a.date)}</TableCell>
                    <TableCell className="font-medium">{nomFournisseur(a.fournisseurId)}</TableCell>
                    <TableCell>{a.libelle}</TableCell>
                    <TableCell>{nomProduit(a.produitId)}</TableCell>
                    <TableCell className="text-end">{a.qte ?? t("common.dash")}</TableCell>
                    <TableCell className="text-end font-semibold whitespace-nowrap">
                      {fmt.money(a.montant)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      </section>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("achats.add")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="achat-fournisseur">{t("achats.supplier")}</Label>
              <Select
                value={form.fournisseurId}
                onValueChange={(v) => setForm({ ...form, fournisseurId: v })}
              >
                <SelectTrigger id="achat-fournisseur">
                  <SelectValue placeholder={t("common.choose")} />
                </SelectTrigger>
                <SelectContent>
                  {rows.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.nom}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="achat-date">{t("common.date")}</Label>
                <Input
                  id="achat-date"
                  type="date"
                  value={form.date}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="achat-montant">{t("achats.amountField")}</Label>
                <Input
                  id="achat-montant"
                  type="number"
                  step="0.001"
                  min={0}
                  inputMode="decimal"
                  value={form.montant}
                  onChange={(e) => setForm({ ...form, montant: e.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="achat-libelle">{t("achats.label")}</Label>
              <Input
                id="achat-libelle"
                value={form.libelle}
                onChange={(e) => setForm({ ...form, libelle: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="achat-produit">{t("achats.productOptional")}</Label>
                <Select
                  value={form.produitId}
                  onValueChange={(v) => setForm({ ...form, produitId: v })}
                >
                  <SelectTrigger id="achat-produit">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("achats.noProduct")}</SelectItem>
                    {produits.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.nom}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="achat-qte">{t("stock.qty")}</Label>
                <Input
                  id="achat-qte"
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  disabled={form.produitId === NONE}
                  value={form.qte}
                  onChange={(e) => setForm({ ...form, qte: e.target.value })}
                />
              </div>
            </div>
            {form.produitId !== NONE && (
              <p className="text-xs text-muted-foreground">{t("achats.stockHint")}</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={saveAchat} disabled={enregistrer.isPending}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
