import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { MapPin, Truck, ShoppingCart, ClipboardCheck, LogOut } from "lucide-react";
import { Logo } from "@/components/Logo";
import { pageHead } from "@/lib/head";
import { requireRole, signOut } from "@/lib/auth";

export const Route = createFileRoute("/livreur")({
  head: pageHead("Espace livreur", "Tournée, stock camion et ventes du livreur."),
  ssr: false,
  beforeLoad: async ({ context }) => ({
    profile: await requireRole(context.queryClient, "livreur"),
  }),
  component: Layout,
});

const nav = [
  { to: "/livreur", label: "Ma tournée", icon: MapPin },
  { to: "/livreur/camion", label: "Mon camion", icon: Truck },
  { to: "/livreur/vente", label: "Vente", icon: ShoppingCart },
  { to: "/livreur/cloture", label: "Clôturer", icon: ClipboardCheck },
] as const;

function Layout() {
  const { queryClient } = Route.useRouteContext();
  const navigate = useNavigate();
  const logout = async () => {
    await signOut(queryClient);
    navigate({ to: "/" });
  };
  return (
    <div className="min-h-screen bg-gradient-frost pb-20">
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between border-b bg-background/85 px-4 backdrop-blur">
        <Logo />
        <button
          type="button"
          onClick={logout}
          aria-label="Déconnexion"
          className="rounded-md p-2 text-muted-foreground hover:bg-muted"
        >
          <LogOut className="size-5" />
        </button>
      </header>
      <main className="mx-auto max-w-lg p-4">
        <Outlet />
      </main>
      <nav
        className="fixed inset-x-0 bottom-0 z-20 border-t bg-card/95 backdrop-blur"
        aria-label="Navigation livreur"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4">
          {nav.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              activeOptions={{ exact: true }}
              className="flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-muted-foreground data-[status=active]:text-primary"
            >
              <n.icon className="size-5" />
              {n.label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
