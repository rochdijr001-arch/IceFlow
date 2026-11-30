import { useTranslation } from "react-i18next";
import { currentLang, isLang, type Lang } from "./i18n";

// Tunisian locales; Arabic keeps Western digits (0-9) through the "latn" numbering system.
const LOCALE: Record<Lang, string> = { fr: "fr-TN", ar: "ar-TN-u-nu-latn" };
const CURRENCY_SYMBOL: Record<Lang, string> = { fr: "DT", ar: "د.ت" };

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

export function formatDate(
  value: Date | string,
  lang: Lang = currentLang(),
  options: Intl.DateTimeFormatOptions = SHORT_DATE,
): string {
  return toDate(value).toLocaleDateString(LOCALE[lang], options);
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
  };
}
