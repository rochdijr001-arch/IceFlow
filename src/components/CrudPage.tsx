import { useState, type ReactNode } from "react";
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

export type Field = {
  key: string;
  label: string;
  type?: "text" | "number" | "date" | "select" | "email" | "password";
  options?: string[];
  placeholder?: string;
};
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
  addLabel = "Ajouter",
  extra,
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
}) {
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [saving, setSaving] = useState(false);
  const open = (row?: T) =>
    setEditing(
      row
        ? { ...row }
        : {
            id: "",
            ...Object.fromEntries(fields.map((f) => [f.key, f.type === "number" ? 0 : ""])),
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
            <span className="hidden sm:inline">{addLabel}</span>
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
                <TableHead className="w-24 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={columns.length + 1}
                    className="py-8 text-center text-muted-foreground"
                  >
                    Aucun élément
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
                  <TableCell className="text-right whitespace-nowrap">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Modifier"
                      onClick={() => open(row)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Supprimer"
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
            <DialogTitle>{editing?.["id"] ? "Modifier" : addLabel}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            {editing &&
              fields.map((f) => (
                <div key={f.key} className="grid gap-1.5">
                  <Label htmlFor={f.key}>{f.label}</Label>
                  {f.type === "select" ? (
                    <Select
                      value={String(editing[f.key] ?? "")}
                      onValueChange={(v) => setEditing({ ...editing, [f.key]: v })}
                    >
                      <SelectTrigger id={f.key}>
                        <SelectValue placeholder="Choisir…" />
                      </SelectTrigger>
                      <SelectContent>
                        {f.options?.map((o) => (
                          <SelectItem key={o} value={o}>
                            {o}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id={f.key}
                      type={f.type ?? "text"}
                      placeholder={f.placeholder}
                      value={String(editing[f.key] ?? "")}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          [f.key]: f.type === "number" ? Number(e.target.value) : e.target.value,
                        })
                      }
                    />
                  )}
                </div>
              ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Annuler
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function StatusBadge({ value }: { value: string }) {
  const tone = ["Terminée", "Validé", "Validée"].includes(value)
    ? "bg-success/15 text-success"
    : ["En cours", "Conforme"].includes(value)
      ? "bg-primary/15 text-primary"
      : ["Écart", "Rejetée"].includes(value)
        ? "bg-destructive/15 text-destructive"
        : "bg-warning/20 text-warning-foreground";
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>
      {value}
    </span>
  );
}
