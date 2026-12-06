import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { MapPin, Truck, PackageCheck, ShoppingCart, ClipboardCheck, LogOut } from "lucide-react";
import { Logo } from "@/components/Logo";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { pageHead } from "@/lib/head";
import { requireRole, signOut } from "@/lib/auth";

export const Route = createFileRoute("/livreur")({
  head: pageHead("livreur"),
  ssr: false,
  beforeLoad: async ({ context }) => ({
    profile: await requireRole(context.queryClient, "livreur"),
  }),
  component: Layout,
});

const nav = [
  { to: "/livreur", key: "maTournee", icon: MapPin },
  { to: "/livreur/camion", key: "monCamion", icon: Truck },
  { to: "/livreur/reception", key: "reception", icon: PackageCheck },
  { to: "/livreur/vente", key: "vente", icon: ShoppingCart },
  { to: "/livreur/cloture", key: "cloturer", icon: ClipboardCheck },
] as const;

function Layout() {
  const { t } = useTranslation();
  const { queryClient } = Route.useRouteContext();
  const navigate = useNavigate();
  const logout = async () => {
    await signOut(queryClient);
    navigate({ to: "/" });
  };
  return (
    <div className="min-h-screen bg-gradient-frost pb-20">
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between gap-2 border-b bg-background/85 px-4 backdrop-blur">
        <Logo />
        <div className="flex items-center gap-1">
          <LanguageSwitcher />
          <button
            type="button"
            onClick={logout}
            aria-label={t("common.logout")}
            className="rounded-md p-2 text-muted-foreground hover:bg-muted"
          >
            <LogOut className="size-5 rtl:-scale-x-100" />
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-lg p-4">
        <Outlet />
      </main>
      {/* Grid follows the reading direction: the first tab is on the right in Arabic */}
      <nav
        className="fixed inset-x-0 bottom-0 z-20 border-t bg-card/95 backdrop-blur"
        aria-label={t("nav.livreurNav")}
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {nav.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              activeOptions={{ exact: true }}
              className="flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-muted-foreground data-[status=active]:text-primary"
            >
              <n.icon className="size-5" />
              {t(`nav.${n.key}`)}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
