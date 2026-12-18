import { BarChart3, Brain, Plug, FileText, ImageIcon, Wallet, LayoutDashboard, MessageSquare, UtensilsCrossed, Users, type LucideIcon } from "lucide-react";
import { canWrite, type Organization, type Restaurant } from "@/lib/clients/types";

export type NavContext = {
  /** Modo simple: sin agencias; no se habla de "clientes". */
  simple: boolean;
  restaurant: Restaurant | null;
  /** Organizacion a la que enlaza "Equipo" (null: sin acceso). */
  teamOrgId: string | null;
};

export type NavItem = {
  id: string;
  href: string | ((ctx: NavContext) => string);
  icon: LucideIcon;
  label: string | ((ctx: NavContext) => string);
  /** global: siempre disponible; restaurant: requiere restaurante activo (grupo "Restaurante"). */
  scope: "global" | "restaurant";
  visible: (ctx: NavContext) => boolean;
  /** Ruta activa; por defecto prefijo del href. */
  isActive?: (pathname: string) => boolean;
};

/** "Equipo": organizacion del restaurante activo; si no hay, la primera donde se puede escribir (owner/admin). */
export function resolveTeamOrgId(restaurant: Restaurant | null, orgs: Organization[]): string | null {
  if (restaurant) return restaurant.organization_id;
  return orgs.find((o) => canWrite(o.role))?.id ?? null;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: "chat",
    href: "/app/chat",
    icon: MessageSquare,
    label: "Chat",
    scope: "global",
    visible: () => true,
    isActive: (p) => p.startsWith("/app/chat"),
  },
  {
    id: "clients",
    href: "/app",
    icon: LayoutDashboard,
    label: (ctx) => (ctx.simple ? "Restaurantes" : "Clientes"),
    scope: "global",
    visible: () => true,
    isActive: (p) => p === "/app" || p.startsWith("/app/restaurants"),
  },
  {
    id: "team",
    href: (ctx) => `/app/organizations/${ctx.teamOrgId}/team`,
    icon: Users,
    label: "Equipo",
    scope: "global",
    visible: (ctx) => ctx.teamOrgId !== null,
    isActive: (p) => p.startsWith("/app/organizations"),
  },
  {
    id: "memory",
    href: "/app/memory",
    icon: Brain,
    label: "Memoria",
    scope: "global",
    visible: () => true,
    isActive: (p) => p.startsWith("/app/memory"),
  },
  {
    id: "integrations",
    href: "/app/integrations",
    icon: Plug,
    label: "Integraciones",
    scope: "global",
    visible: () => true,
    isActive: (p) => p.startsWith("/app/integrations"),
  },
  {
    id: "menu",
    href: (ctx) => (ctx.restaurant ? `/app/r/${ctx.restaurant.id}/menu` : "/app"),
    icon: UtensilsCrossed,
    label: "Menú",
    scope: "restaurant",
    // Sin restaurante activo se muestra deshabilitado; con restaurante, solo si tiene sucursales donde leer el menu.
    visible: (ctx) => !ctx.restaurant || ctx.restaurant.branches.length > 0,
    isActive: (p) => /^\/app\/r\/[^/]+\/menu/.test(p),
  },
  {
    id: "analytics",
    href: (ctx) => (ctx.restaurant ? `/app/r/${ctx.restaurant.id}/analytics` : "/app"),
    icon: BarChart3,
    label: "Analíticas",
    scope: "restaurant",
    visible: (ctx) => !ctx.restaurant || ctx.restaurant.branches.length > 0,
    isActive: (p) => /^\/app\/r\/[^/]+\/analytics/.test(p),
  },
  {
    id: "finance",
    href: (ctx) => (ctx.restaurant ? `/app/r/${ctx.restaurant.id}/finance` : "/app"),
    icon: Wallet,
    label: "Finanzas",
    scope: "restaurant",
    visible: () => true,
    isActive: (p) => /^\/app\/r\/[^/]+\/finance/.test(p),
  },
  {
    id: "documents",
    href: (ctx) => (ctx.restaurant ? `/app/r/${ctx.restaurant.id}/documents` : "/app"),
    icon: FileText,
    label: "Documentos",
    scope: "restaurant",
    visible: () => true,
    isActive: (p) => /^\/app\/r\/[^/]+\/documents/.test(p),
  },
  {
    id: "media",
    href: (ctx) => (ctx.restaurant ? `/app/r/${ctx.restaurant.id}/media` : "/app"),
    icon: ImageIcon,
    label: "Imágenes",
    scope: "restaurant",
    visible: () => true,
    isActive: (p) => /^\/app\/r\/[^/]+\/media/.test(p),
  },
];

export const resolveHref = (item: NavItem, ctx: NavContext) => (typeof item.href === "function" ? item.href(ctx) : item.href);
export const resolveLabel = (item: NavItem, ctx: NavContext) => (typeof item.label === "function" ? item.label(ctx) : item.label);
