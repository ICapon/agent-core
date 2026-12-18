"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { AuthActions } from "@/components/auth/user-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { BRAND } from "@/lib/brand";
import { useActiveOrganization } from "@/lib/organizations/active-organization";
import { APP_HOME } from "@/lib/auth/redirect";
import { NAV_ITEMS, resolveHref, type NavContext, type NavItem } from "./nav-items";

const itemClass = "flex items-center gap-3 rounded-lg px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent";
const collapsedClass = "justify-center px-0";

function NavLink({ item, ctx, pathname, collapsed, onNavigate }: { item: NavItem; ctx: NavContext; pathname: string; collapsed?: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  const label = item.label;
  const content = (
    <>
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className={collapsed ? "sr-only" : "truncate"}>{label}</span>
    </>
  );
  const cls = `${itemClass} ${collapsed ? collapsedClass : ""}`;

  const href = resolveHref(item, ctx);
  const active = (item.isActive ?? ((p: string) => p.startsWith(href)))(pathname);
  const link = (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={`${cls} ${active ? "bg-accent-soft font-medium text-accent" : "text-muted hover:bg-white/[0.04] hover:text-fg"}`}
    >
      {content}
    </Link>
  );
  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Contenido de la sidebar: cabecera (marca), navegacion y pie (usuario). */
export function SidebarContent({ onNavigate, collapsed = false, onToggleCollapse }: { onNavigate?: () => void; collapsed?: boolean; onToggleCollapse?: () => void }) {
  const pathname = usePathname() ?? "";
  const { organizationId } = useActiveOrganization();
  const ctx: NavContext = { teamOrgId: organizationId };
  const items = NAV_ITEMS.filter((i) => i.visible(ctx));

  return (
    <TooltipProvider>
      <div className={`flex h-full flex-col gap-4 ${collapsed ? "p-3" : "p-4"}`}>
        <Link href={APP_HOME} className={`flex items-center gap-2 rounded-lg px-1 font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-accent ${collapsed ? "justify-center" : ""}`} aria-label={`${BRAND}, inicio`}>
          <span className="grid size-7 place-items-center rounded-lg bg-accent text-sm font-bold text-accent-fg" aria-hidden>{BRAND[0]}</span>
          {!collapsed && <span className="text-[17px]">{BRAND}</span>}
        </Link>
        <nav aria-label="Principal" className="flex-1 overflow-y-auto">
          <ul className="space-y-1">
            {items.map((i) => (
              <li key={i.id}><NavLink item={i} ctx={ctx} pathname={pathname} collapsed={collapsed} onNavigate={onNavigate} /></li>
            ))}
          </ul>
        </nav>
        <div className="space-y-1 border-t border-line pt-3">
          <AuthActions compact={collapsed} />
          {onToggleCollapse && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-expanded={!collapsed}
                  aria-label="Colapsar barra lateral"
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted outline-none hover:bg-white/[0.04] hover:text-fg focus-visible:ring-2 focus-visible:ring-accent ${collapsed ? collapsedClass : ""}`}
                >
                  {collapsed ? <ChevronsRight className="size-4 shrink-0" aria-hidden /> : <ChevronsLeft className="size-4 shrink-0" aria-hidden />}
                  {!collapsed && <span>Colapsar</span>}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">{collapsed ? "Expandir barra lateral" : "Colapsar barra lateral"}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
