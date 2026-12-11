import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Truck, ShoppingCart, ClipboardCheck, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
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

// Three tabs only: sell (client list → sale), the truck (stock + loadings to receive), close the day
const nav = [
  { to: "/livreur", key: "vente", icon: ShoppingCart, match: ["/livreur", "/livreur/vente"] },
  { to: "/livreur/camion", key: "monCamion", icon: Truck, match: ["/livreur/camion"] },
  { to: "/livreur/cloture", key: "cloturer", icon: ClipboardCheck, match: ["/livreur/cloture"] },
] as const;

function Layout() {
  const { t } = useTranslation();
  const { queryClient } = Route.useRouteContext();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname.replace(/\/$/, "") });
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
        <div className="mx-auto grid max-w-lg grid-cols-3">
          {nav.map((n) => {
            const active = (n.match as readonly string[]).includes(pathname);
            return (
              <Link
                key={n.to}
                to={n.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-16 flex-col items-center justify-center gap-1 py-2 text-sm font-medium",
                  active ? "text-primary" : "text-muted-foreground",
                )}
              >
                <n.icon className="size-6" />
                {t(`nav.${n.key}`)}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
