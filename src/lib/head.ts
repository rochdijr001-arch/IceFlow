export const pageHead = (title: string, description: string) => () => ({
  meta: [
    { title: `${title} – IceFlow` },
    { name: "description", content: description },
    { property: "og:title", content: `${title} – IceFlow` },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ],
});
