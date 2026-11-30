import i18n from "./i18n";
import type fr from "@/locales/fr.json";

export type HeadKey = keyof (typeof fr)["head"];

/** Page <head>: "<Page> – IceFlow" in the active language (re-evaluated on language change). */
export const pageHead = (key: HeadKey) => () => {
  const title = `${i18n.t(`head.${key}.title`)} – IceFlow`;
  const description = i18n.t(`head.${key}.description`);
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  };
};
