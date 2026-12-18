"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { AuthActions } from "@/components/auth/user-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { BRAND } from "@/lib/brand";
import { useOrganizations } from "@/lib/clients/queries";
import { isSimpleMode } from "@/lib/clients/types";
import { useActiveRestaurant } from "@/lib/restaurants/active-restaurant";
import { APP_HOME } from "@/lib/auth/redirect";
import { RestaurantSwitcher } from "./restaurant-switcher";
import { NAV_ITEMS, resolveHref, resolveLabel, resolveTeamOrgId, type NavContext, type NavItem } from "./nav-items";

const itemClass = "flex items-center gap-3 rounded-lg px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent";
const collapsedClass = "justify-center px-0";

function NavLink({ item, ctx, pathname, disabled, collapsed, onNavigate }: { item: NavItem; ctx: NavContext; pathname: string; disabled?: boolean; collapsed?: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  const label = resolveLabel(item, ctx);
  const content = (
    <>
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className={collapsed ? "sr-only" : "truncate"}>{label}</span>
    </>
  );
  const cls = `${itemClass} ${collapsed ? collapsedClass : ""}`;

  if (disabled) {
    // Enfocable (tabIndex 0) para exponer el tooltip; sin navegacion
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span role="link" aria-disabled="true" tabIndex={0} className={`${cls} cursor-not-allowed text-muted opacity-50`}>
            {content}
          </span>
        </TooltipTrigger>
        <TooltipContent side="right">{collapsed ? `${label}: selecciona un restaurante` : "Selecciona un restaurante"}</TooltipContent>
      </Tooltip>
    );
  }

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

/** Contenido de la sidebar: cabecera (marca + selector), navegacion y pie (usuario). */
export function SidebarContent({ onNavigate, collapsed = false, onToggleCollapse }: { onNavigate?: () => void; collapsed?: boolean; onToggleCollapse?: () => void }) {
  const pathname = usePathname() ?? "";
  const orgs = useOrganizations().data ?? [];
  const { restaurant } = useActiveRestaurant();
  const ctx: NavContext = { simple: isSimpleMode(orgs), restaurant, teamOrgId: resolveTeamOrgId(restaurant, orgs) };
  const visible = NAV_ITEMS.filter((i) => i.visible(ctx));
  const globalItems = visible.filter((i) => i.scope === "global");
  const restaurantItems = visible.filter((i) => i.scope === "restaurant");

  return (
    <TooltipProvider>
      <div className={`flex h-full flex-col gap-4 ${collapsed ? "p-3" : "p-4"}`}>
        <Link href={APP_HOME} className={`flex items-center gap-2 rounded-lg px-1 font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-accent ${collapsed ? "justify-center" : ""}`} aria-label={`${BRAND}, inicio`}>
          <span className="grid size-7 place-items-center rounded-lg bg-accent text-sm font-bold text-accent-fg" aria-hidden>{BRAND[0]}</span>
          {!collapsed && <span className="text-[17px]">{BRAND}</span>}
        </Link>
        <RestaurantSwitcher collapsed={collapsed} />
        <nav aria-label="Principal" className="flex-1 space-y-4 overflow-y-auto">
          <ul className="space-y-1">
            {globalItems.map((i) => (
              <li key={i.id}><NavLink item={i} ctx={ctx} pathname={pathname} collapsed={collapsed} onNavigate={onNavigate} /></li>
            ))}
          </ul>
          {restaurantItems.length > 0 && (
            <div role="group" aria-labelledby="nav-restaurant-heading">
              <h2 id="nav-restaurant-heading" className={collapsed ? "sr-only" : "mb-1 truncate px-3 text-xs font-medium uppercase tracking-wide text-muted"}>
                {restaurant?.name ?? "Restaurante"}
              </h2>
              <ul className="space-y-1">
                {restaurantItems.map((i) => (
                  <li key={i.id}><NavLink item={i} ctx={ctx} pathname={pathname} disabled={!restaurant} collapsed={collapsed} onNavigate={onNavigate} /></li>
                ))}
              </ul>
            </div>
          )}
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
