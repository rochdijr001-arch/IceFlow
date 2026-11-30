import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import fr from "@/locales/fr.json";
import ar from "@/locales/ar.json";

export const LANGS = ["fr", "ar"] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = "fr";
export const LANG_STORAGE_KEY = "iceflow.lang";

export const isLang = (v: unknown): v is Lang => v === "fr" || v === "ar";
export const dirOf = (lang: Lang) => (lang === "ar" ? "rtl" : "ltr");

function storedLang(): Lang {
  if (typeof window === "undefined") return DEFAULT_LANG;
  try {
    const v = window.localStorage.getItem(LANG_STORAGE_KEY);
    return isLang(v) ? v : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

/** Sets <html lang dir>. The inline script in the root shell does the same before first paint. */
export function applyDocumentLang(lang: Lang) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lang;
  document.documentElement.dir = dirOf(lang);
}

/** Runs in <head> before React loads, so an Arabic page never flashes left-to-right. */
export const LANG_BOOT_SCRIPT = `try{var l=localStorage.getItem(${JSON.stringify(
  LANG_STORAGE_KEY,
)});if(l==="ar"){document.documentElement.lang="ar";document.documentElement.dir="rtl"}}catch(e){}`;

void i18n.use(initReactI18next).init({
  resources: { fr: { translation: fr }, ar: { translation: ar } },
  lng: storedLang(),
  fallbackLng: DEFAULT_LANG,
  supportedLngs: [...LANGS],
  interpolation: { escapeValue: false }, // React already escapes
  returnNull: false,
  initAsync: false,
  // In dev, make a key missing from every language visible instead of silently showing it
  ...(import.meta.env.DEV ? { parseMissingKeyHandler: (key: string) => `⟦${key}⟧` } : {}),
});

i18n.on("languageChanged", (lng) => {
  if (!isLang(lng)) return;
  applyDocumentLang(lng);
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lng);
  } catch {
    // private mode / blocked storage: the choice still applies to this session
  }
});

export const currentLang = (): Lang => (isLang(i18n.language) ? i18n.language : DEFAULT_LANG);

export default i18n;
