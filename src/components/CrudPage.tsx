import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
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

/** A select option: the stored value, and its label in the active language. */
export type Option = string | { value: string; label: string };
export type Field = {
  key: string;
  label: string;
  type?: "text" | "number" | "money" | "date" | "select" | "email" | "password";
  options?: Option[];
  placeholder?: string;
  /** Shown only when adding a row (e.g. an opening balance that only changes through RPCs). */
  createOnly?: boolean;
};
const optValue = (o: Option) => (typeof o === "string" ? o : o.value);
const optLabel = (o: Option) => (typeof o === "string" ? o : o.label);
const isNumeric = (f: Field) => f.type === "number" || f.type === "money";
export type Column<T> = {
  key: string;
  label: string;
  render?: (row: T) => ReactNode;
  className?: string;
};

type Row = { id: string } & Record<string, unknown>;

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string | undefined;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
      <div className="min-w-0">
        <h1 className="truncate font-display text-2xl font-semibold text-foreground sm:text-3xl">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function CrudPage<T extends Row>({
  title,
  subtitle,
  rows,
  columns,
  fields,
  onSave,
  onDelete,
  addLabel,
  extra,
  emptyLabel,
}: {
  title: string;
  subtitle?: string;
  rows: T[];
  columns: Column<T>[];
  fields: Field[];
  onSave: (row: T) => void | Promise<unknown>;
  onDelete: (id: string) => void;
  addLabel?: string;
  extra?: ReactNode;
  /** Message shown when the table has no rows; defaults to common.noItems. */
  emptyLabel?: string | undefined;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const addText = addLabel ?? t("common.add");
  const [saving, setSaving] = useState(false);
  const open = (row?: T) =>
    setEditing(
      row
        ? { ...row }
        : {
            id: "",
            ...Object.fromEntries(fields.map((f) => [f.key, isNumeric(f) ? 0 : ""])),
          },
    );
  // New rows keep id "" so the data layer inserts them; the dialog closes only once saved.
  const save = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await onSave({ ...editing, id: (editing["id"] as string) || "" } as T);
      setEditing(null);
    } catch {
      // the error toast is shown by the mutation cache; keep the form open
    } finally {
      setSaving(false);
    }
  };
  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        action={
          <Button onClick={() => open()}>
            <Plus className="size-4" />
            <span className="hidden sm:inline">{addText}</span>
          </Button>
        }
      />
      {extra}
      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-secondary/60">
                {columns.map((c) => (
                  <TableHead key={c.key} className={c.className}>
                    {c.label}
                  </TableHead>
                ))}
                <TableHead className="w-24 text-end">{t("common.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={columns.length + 1}
                    className="py-8 text-center text-muted-foreground"
                  >
                    {emptyLabel ?? t("common.noItems")}
                  </TableCell>
                </TableRow>
              )}
              {rows.map((row) => (
                <TableRow key={row.id}>
                  {columns.map((c) => (
                    <TableCell key={c.key} className={c.className}>
                      {c.render ? c.render(row) : String(row[c.key] ?? "")}
                    </TableCell>
                  ))}
                  <TableCell className="text-end whitespace-nowrap">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t("common.edit")}
                      onClick={() => open(row)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t("common.delete")}
                      onClick={() => onDelete(row.id)}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing?.["id"] ? t("common.edit") : addText}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            {editing &&
              fields
                .filter((f) => !f.createOnly || !editing["id"])
                .map((f) => (
                  <div key={f.key} className="grid gap-1.5">
                    <Label htmlFor={f.key}>{f.label}</Label>
                    {f.type === "select" ? (
                      <Select
                        value={String(editing[f.key] ?? "")}
                        onValueChange={(v) => setEditing({ ...editing, [f.key]: v })}
                      >
                        <SelectTrigger id={f.key}>
                          <SelectValue placeholder={t("common.choose")} />
                        </SelectTrigger>
                        <SelectContent>
                          {f.options?.map((o) => (
                            <SelectItem key={optValue(o)} value={optValue(o)}>
                              {optLabel(o)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Input
                        id={f.key}
                        type={isNumeric(f) ? "number" : (f.type ?? "text")}
                        // Amounts in dinars accept millimes (3 decimals)
                        step={f.type === "money" ? "0.001" : undefined}
                        inputMode={f.type === "money" ? "decimal" : undefined}
                        placeholder={f.placeholder}
                        value={String(editing[f.key] ?? "")}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            [f.key]: isNumeric(f) ? Number(e.target.value) : e.target.value,
                          })
                        }
                      />
                    )}
                  </div>
                ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function StatusBadge({ value }: { value: string }) {
  const { t } = useTranslation();
  const tone = ["Terminée", "Validée", "confirmed_by_driver"].includes(value)
    ? "bg-success/15 text-success"
    : ["En cours", "Conforme", "approved"].includes(value)
      ? "bg-primary/15 text-primary"
      : ["Écart", "Rejetée", "rejected"].includes(value)
        ? "bg-destructive/15 text-destructive"
        : ["draft", "cancelled"].includes(value)
          ? "bg-muted text-muted-foreground"
          : "bg-warning/20 text-warning-foreground";
  return (
    <span
      data-statut={value}
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${tone}`}
    >
      {t(`statut.${value}`, { defaultValue: value })}
    </span>
  );
}
