import { Brain, FileText, ImageIcon, MessageSquare, Plug, Users, type LucideIcon } from "lucide-react";

export type NavContext = {
  /** Organizacion activa a la que enlaza "Equipo" (null: sin acceso). */
  teamOrgId: string | null;
};

export type NavItem = {
  id: string;
  href: string | ((ctx: NavContext) => string);
  icon: LucideIcon;
  label: string;
  visible: (ctx: NavContext) => boolean;
  /** Ruta activa; por defecto prefijo del href. */
  isActive?: (pathname: string) => boolean;
};

export const NAV_ITEMS: NavItem[] = [
  { id: "chat", href: "/app/chat", icon: MessageSquare, label: "Chat", visible: () => true, isActive: (p) => p.startsWith("/app/chat") },
  { id: "memory", href: "/app/memory", icon: Brain, label: "Memoria", visible: () => true, isActive: (p) => p.startsWith("/app/memory") },
  { id: "documents", href: "/app/documents", icon: FileText, label: "Documentos", visible: () => true, isActive: (p) => p.startsWith("/app/documents") },
  { id: "media", href: "/app/media", icon: ImageIcon, label: "Imágenes", visible: () => true, isActive: (p) => p.startsWith("/app/media") },
  {
    id: "team",
    href: (ctx) => `/app/organizations/${ctx.teamOrgId}/team`,
    icon: Users,
    label: "Equipo",
    visible: (ctx) => ctx.teamOrgId !== null,
    isActive: (p) => p.startsWith("/app/organizations"),
  },
  { id: "integrations", href: "/app/integrations", icon: Plug, label: "Integraciones", visible: () => true, isActive: (p) => p.startsWith("/app/integrations") },
];

export const resolveHref = (item: NavItem, ctx: NavContext) => (typeof item.href === "function" ? item.href(ctx) : item.href);
