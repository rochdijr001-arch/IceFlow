import { useTranslation } from "react-i18next";
import { currentLang, isLang, type Lang } from "./i18n";

// Tunisian locales; Arabic keeps Western digits (0-9) through the "latn" numbering system.
const LOCALE: Record<Lang, string> = { fr: "fr-TN", ar: "ar-TN-u-nu-latn" };
const CURRENCY_SYMBOL: Record<Lang, string> = { fr: "DT", ar: "د.ت" };

/** Business time zone: sale times, days and reports are always in Tunis time. */
export const TZ = "Africa/Tunis";

/** Rounds to the millime (3 decimals), the precision of the Tunisian dinar. */
export const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

const moneyFormatters = new Map<Lang, Intl.NumberFormat>();
function moneyFormatter(lang: Lang) {
  let f = moneyFormatters.get(lang);
  if (!f) {
    f = new Intl.NumberFormat(LOCALE[lang], {
      style: "currency",
      currency: "TND",
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
    });
    moneyFormatters.set(lang, f);
  }
  return f;
}

/** Amount in Tunisian dinars: "1 250,500 DT" (fr), "1.250,500 د.ت" (ar). */
export function formatMoney(amount: number, lang: Lang = currentLang()): string {
  return moneyFormatter(lang)
    .formatToParts(round3(amount || 0))
    .map((p) => (p.type === "currency" ? CURRENCY_SYMBOL[lang] : p.value))
    .join("");
}

export function formatNumber(n: number, lang: Lang = currentLang()): string {
  return new Intl.NumberFormat(LOCALE[lang]).format(n);
}

/** Accepts a Date, an ISO timestamp, or a plain "YYYY-MM-DD" (read as a local date, no TZ shift). */
export function toDate(value: Date | string): Date {
  if (value instanceof Date) return value;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
}

const SHORT_DATE: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
};

const isPlainDay = (value: Date | string) =>
  typeof value === "string" && /^d{4}-d{2}-d{2}$/.test(value);

/** A plain "YYYY-MM-DD" is shown as is; a timestamp is shown as its day in Tunis. */
export function formatDate(
  value: Date | string,
  lang: Lang = currentLang(),
  options: Intl.DateTimeFormatOptions = SHORT_DATE,
): string {
  return toDate(value).toLocaleDateString(
    LOCALE[lang],
    isPlainDay(value) ? options : { timeZone: TZ, ...options },
  );
}

const tunisParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  numberingSystem: "latn",
});

/** Wall-clock fields of an instant in Tunis. */
function tunisFields(d: Date) {
  const p: Record<string, string> = {};
  for (const { type, value } of tunisParts.formatToParts(d)) p[type] = value;
  return p as Record<"year" | "month" | "day" | "hour" | "minute" | "second", string>;
}

/**
 * Sale date and time, "JJ/MM/AAAA HH:mm" in Tunis time, Western digits in both languages.
 * In Arabic the value is wrapped in a left-to-right isolate so the RTL layout keeps
 * the day/month/year order.
 */
export function formatDateTime(value: Date | string, lang: Lang = currentLang()): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return "";
  const p = tunisFields(d);
  const s = `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
  return lang === "ar" ? `⁦${s}⁩` : s;
}

/** Day in Tunis ("YYYY-MM-DD") of an instant: for day filters and comparisons. */
export function jourTunis(value: Date | string = new Date()): string {
  if (isPlainDay(value)) return value as string;
  const p = tunisFields(toDate(value));
  return `${p.year}-${p.month}-${p.day}`;
}

/** First instant (ISO, UTC) of a Tunis day "YYYY-MM-DD": lower bound for timestamp filters. */
export function debutJourTunis(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d);
  // Offset of Tunis from UTC at that moment (wall clock read as UTC − the instant)
  const p = tunisFields(new Date(guess));
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return new Date(guess - (wall - guess)).toISOString();
}

/** Adds n days to a "YYYY-MM-DD" day. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Formatting bound to the active language; re-renders the component when it changes. */
export function useFormat() {
  const { i18n } = useTranslation();
  const lang: Lang = isLang(i18n.language) ? i18n.language : "fr";
  return {
    lang,
    money: (n: number) => formatMoney(n, lang),
    number: (n: number) => formatNumber(n, lang),
    /** Short axis labels: "5 k" (fr), "5 آلاف" (ar), Western digits. */
    compact: (n: number) =>
      new Intl.NumberFormat(LOCALE[lang], { notation: "compact", maximumFractionDigits: 1 }).format(
        n,
      ),
    date: (v: Date | string, options?: Intl.DateTimeFormatOptions) => formatDate(v, lang, options),
    /** "JJ/MM/AAAA HH:mm", Tunis time. */
    dateTime: (v: Date | string) => formatDateTime(v, lang),
  };
}
