import { createFileRoute, Link, Outlet, useRouterState, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
  LayoutDashboard,
  History,
  Store,
  Package,
  Warehouse,
  Truck,
  ClipboardList,
  ClipboardCheck,
  MapPin,
  HandCoins,
  Receipt,
  Factory,
  Users,
  Settings,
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
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { pageHead } from "@/lib/head";
import { requireRole, signOut } from "@/lib/auth";

export const Route = createFileRoute("/admin")({
  head: pageHead("admin"),
  ssr: false,
  beforeLoad: async ({ context }) => ({ profile: await requireRole(context.queryClient, "admin") }),
  component: AdminLayout,
});

const items = [
  { key: "dashboard", url: "/admin", icon: LayoutDashboard },
  { key: "ventes", url: "/admin/ventes", icon: History },
  { key: "pdv", url: "/admin/points-de-vente", icon: Store },
  { key: "zones", url: "/admin/zones", icon: MapPin },
  { key: "produits", url: "/admin/produits", icon: Package },
  { key: "stock", url: "/admin/stock", icon: Warehouse },
  { key: "camions", url: "/admin/camions", icon: Truck },
  { key: "chargements", url: "/admin/chargements", icon: ClipboardList },
  { key: "clotures", url: "/admin/clotures", icon: ClipboardCheck },
  { key: "dettes", url: "/admin/dettes", icon: HandCoins },
  { key: "depenses", url: "/admin/depenses", icon: Receipt },
  { key: "fournisseurs", url: "/admin/fournisseurs", icon: Factory },
  { key: "utilisateurs", url: "/admin/utilisateurs", icon: Users },
  { key: "parametres", url: "/admin/parametres", icon: Settings },
] as const;

function AdminLayout() {
  const { t, i18n } = useTranslation();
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
        {/* The sidebar sits at the reading start: left in French, right in Arabic */}
        <Sidebar collapsible="icon" side={i18n.dir() === "rtl" ? "right" : "left"}>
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
                        tooltip={t(`nav.${i.key}`)}
                      >
                        <Link to={i.url}>
                          <i.icon />
                          <span>{t(`nav.${i.key}`)}</span>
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
                <SidebarMenuButton onClick={logout} tooltip={t("common.logout")}>
                  <LogOut className="rtl:-scale-x-100" />
                  <span>{t("common.logout")}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <div className="flex min-w-0 flex-1 flex-col bg-gradient-frost">
          <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b bg-background/80 px-3 backdrop-blur">
            <SidebarTrigger />
            <span className="text-sm text-muted-foreground">{t("nav.adminSpace")}</span>
            <LanguageSwitcher className="ms-auto" />
          </header>
          <main className="flex-1 p-4 sm:p-6 lg:p-8">
            <Outlet />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
