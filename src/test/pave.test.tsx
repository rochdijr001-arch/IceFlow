import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PaveNumerique } from "@/components/PaveNumerique";
import i18n from "@/lib/i18n";
import { appuyer } from "@/lib/pave";

describe("appuyer", () => {
  it("compose des entiers, sans zéro en tête, 4 chiffres au plus", () => {
    expect(appuyer("", "1")).toBe("1");
    expect(appuyer("1", "0")).toBe("10");
    expect(appuyer("0", "5")).toBe("5");
    expect(appuyer("1234", "5")).toBe("1234");
  });
  it("⌫ retire un chiffre, C efface tout", () => {
    expect(appuyer("12", "effacer")).toBe("1");
    expect(appuyer("", "effacer")).toBe("");
    expect(appuyer("12", "C")).toBe("");
  });
});

describe("PaveNumerique", () => {
  afterEach(() => i18n.changeLanguage("fr"));

  const monter = async (dispo: number, dansPanier = 0, lang = "fr") => {
    await i18n.changeLanguage(lang);
    const onValider = vi.fn();
    const vue = render(
      <PaveNumerique
        nom="Glaçons"
        dispo={dispo}
        dansPanier={dansPanier}
        onValider={onValider}
        onFermer={() => {}}
      />,
    );
    return { onValider, vue };
  };
  const tap = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const qte = () => screen.getByTestId("quantite").textContent;

  it("tape une quantité et l'ajoute ; aucun champ de saisie", async () => {
    const { onValider, vue } = await monter(20);
    expect(screen.getByRole("button", { name: "Ajouter" })).toBeDisabled();
    tap("1");
    tap("2");
    expect(qte()).toBe("12");
    tap("Ajouter");
    expect(onValider).toHaveBeenCalledWith(12);
    expect(vue.container.querySelector("input, textarea, [contenteditable]")).toBeNull();
  });

  it("au-delà du stock du camion : message et ajout bloqué ; le stock exact passe", async () => {
    const { onValider } = await monter(5);
    tap("6");
    expect(screen.getByRole("alert")).toHaveTextContent("5");
    expect(screen.getByRole("button", { name: "Ajouter" })).toBeDisabled();
    tap("Ajouter");
    expect(onValider).not.toHaveBeenCalled();
    tap("Effacer le dernier chiffre");
    tap("5");
    expect(screen.queryByRole("alert")).toBeNull();
    tap("Ajouter");
    expect(onValider).toHaveBeenCalledWith(5);
  });

  it("ligne déjà au panier : le premier chiffre remplace, ⌫ corrige, 0 retire", async () => {
    const { onValider } = await monter(50, 12);
    expect(qte()).toBe("12");
    tap("Effacer le dernier chiffre");
    expect(qte()).toBe("1");
    tap("Tout effacer");
    tap("Retirer");
    expect(onValider).toHaveBeenLastCalledWith(0);
    tap("3");
    tap("Modifier");
    expect(onValider).toHaveBeenLastCalledWith(3);
  });

  it("arabe : libellés traduits, pavé toujours de gauche à droite", async () => {
    await monter(5, 0, "ar");
    expect(screen.getByRole("button", { name: "إضافة" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1" }).closest("[dir=ltr]")).not.toBeNull();
  });
});
