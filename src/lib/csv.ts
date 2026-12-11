// CSV for Excel in Tunisia/France: ";" separator, comma decimals, CRLF, UTF-8 with BOM
// (so accents and Arabic display correctly when the file is double-clicked).

export type CsvCell = string | number | null | undefined;

const BOM = "\uFEFF";

/** Text cell: quoted when needed; a leading = + - @ is neutralised (formula injection). */
function cell(v: CsvCell): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Dinar amount with 3 decimals and a decimal comma: 1234.5 → "1234,500". */
export const csvMoney = (n: number) => (Math.round(n * 1000) / 1000).toFixed(3).replace(".", ",");

export function toCsv(headers: string[], rows: CsvCell[][]): string {
  return [headers, ...rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

/** Triggers a download of the CSV in the browser. */
export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([BOM + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
