import { createFileRoute, Link, Outlet, useRouterState, useNavigate } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Store,
  Package,
  Warehouse,
  Truck,
  ClipboardList,
  ClipboardCheck,
  Route as RouteIcon,
  HandCoins,
  Receipt,
  Factory,
  Users,
  LogOut,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Logo } from "@/components/Logo";
import { pageHead } from "@/lib/head";
import { requireRole, signOut } from "@/lib/auth";

export const Route = createFileRoute("/admin")({
  head: pageHead("Administration", "Espace administrateur IceFlow."),
  ssr: false,
  beforeLoad: async ({ context }) => ({ profile: await requireRole(context.queryClient, "admin") }),
  component: AdminLayout,
});

const items = [
  { title: "Tableau de bord", url: "/admin", icon: LayoutDashboard },
  { title: "Points de vente", url: "/admin/points-de-vente", icon: Store },
  { title: "Produits", url: "/admin/produits", icon: Package },
  { title: "Stock", url: "/admin/stock", icon: Warehouse },
  { title: "Camions", url: "/admin/camions", icon: Truck },
  { title: "Chargements", url: "/admin/chargements", icon: ClipboardList },
  { title: "Tournées", url: "/admin/tournees", icon: RouteIcon },
  { title: "Clôtures", url: "/admin/clotures", icon: ClipboardCheck },
  { title: "Dettes clients", url: "/admin/dettes", icon: HandCoins },
  { title: "Dépenses", url: "/admin/depenses", icon: Receipt },
  { title: "Fournisseurs", url: "/admin/fournisseurs", icon: Factory },
  { title: "Utilisateurs", url: "/admin/utilisateurs", icon: Users },
] as const;

function AdminLayout() {
  const path = useRouterState({ select: (r) => r.location.pathname });
  const navigate = useNavigate();
  const { queryClient } = Route.useRouteContext();
  const logout = async () => {
    await signOut(queryClient);
    navigate({ to: "/" });
  };
  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full">
        <Sidebar collapsible="icon">
          <SidebarHeader className="p-3 group-data-[collapsible=icon]:p-2">
            {/* Collapsed sidebar: 32px logo (fits the 48px rail), text hidden */}
            <Logo className="text-sidebar-foreground group-data-[collapsible=icon]:[&>img]:size-8 group-data-[collapsible=icon]:[&>span:last-child]:hidden" />
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  {items.map((i) => (
                    <SidebarMenuItem key={i.url}>
                      <SidebarMenuButton
                        asChild
                        isActive={path === i.url || (i.url !== "/admin" && path.startsWith(i.url))}
                        tooltip={i.title}
                      >
                        <Link to={i.url}>
                          <i.icon />
                          <span>{i.title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton onClick={logout} tooltip="Déconnexion">
                  <LogOut />
                  <span>Déconnexion</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <div className="flex min-w-0 flex-1 flex-col bg-gradient-frost">
          <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b bg-background/80 px-3 backdrop-blur">
            <SidebarTrigger />
            <span className="text-sm text-muted-foreground">Espace administrateur</span>
          </header>
          <main className="flex-1 p-4 sm:p-6 lg:p-8">
            <Outlet />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
