"use client";

import { useState, type ReactNode } from "react";
import { Menu } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { BRAND } from "@/lib/brand";
import { SidebarContent } from "./sidebar";
import { useSidebarCollapsed } from "./use-sidebar-collapsed";

/** Shell privado: sidebar fija (lg+) o drawer movil + `<main id="main">`. El skip-link "Saltar al contenido" vive en el layout raiz. */
export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { collapsed, toggle } = useSidebarCollapsed();
  const motion = "transition-[width,padding] duration-200 motion-reduce:transition-none";

  return (
    <div className={`min-h-dvh ${motion} ${collapsed ? "lg:pl-16" : "lg:pl-64"}`}>
      <aside className={`fixed inset-y-0 left-0 z-30 hidden overflow-x-hidden border-r border-line bg-bg lg:block ${motion} ${collapsed ? "w-16" : "w-64"}`}>
        <SidebarContent collapsed={collapsed} onToggleCollapse={toggle} />
      </aside>
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-bg px-4 lg:hidden">
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <button type="button" aria-label="Abrir menú" className="grid size-9 cursor-pointer place-items-center rounded-lg outline-none hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-accent">
              <Menu className="size-5" aria-hidden />
            </button>
          </DialogTrigger>
          <DialogContent
            className="left-0 top-0 h-dvh w-72 max-w-[85vw] translate-x-0 translate-y-0 gap-0 rounded-none p-0 sm:max-w-[85vw]"
          >
            <DialogTitle className="sr-only">Menú principal</DialogTitle>
            <DialogDescription className="sr-only">Navegación de la aplicación</DialogDescription>
            <SidebarContent onNavigate={() => setOpen(false)} />
          </DialogContent>
        </Dialog>
        <span className="font-semibold tracking-tight">{BRAND}</span>
      </header>
      <main id="main" tabIndex={-1} className="flex min-h-[calc(100dvh-3.5rem)] flex-col px-5 py-8 outline-none sm:px-8 lg:min-h-dvh">
        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col">{children}</div>
      </main>
    </div>
  );
}
