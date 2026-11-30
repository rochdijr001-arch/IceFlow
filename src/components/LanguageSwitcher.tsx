import { useTranslation } from "react-i18next";
import { LANGS, type Lang } from "@/lib/i18n";
import { setLanguage } from "@/lib/language";

/** FR / عربي segmented switch. Each label is written in its own language and direction. */
export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t("lang.label")}
      className={`inline-flex shrink-0 rounded-lg border bg-card p-0.5 text-xs font-semibold ${className}`}
    >
      {LANGS.map((lang: Lang) => {
        const active = i18n.language === lang;
        return (
          <button
            key={lang}
            type="button"
            lang={lang}
            dir={lang === "ar" ? "rtl" : "ltr"}
            aria-pressed={active}
            title={t(lang === "ar" ? "lang.arName" : "lang.frName")}
            onClick={() => void setLanguage(lang)}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              active
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            {t(`lang.${lang}`)}
          </button>
        );
      })}
    </div>
  );
}
