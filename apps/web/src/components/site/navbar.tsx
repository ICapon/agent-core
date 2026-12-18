import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { AuthActions } from "@/components/auth/user-menu";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label={`${BRAND}, inicio`}>
      <span className="grid size-7 place-items-center rounded-lg bg-accent text-accent-fg text-sm font-bold" aria-hidden>{BRAND[0]}</span>
      <span className="text-[17px]">{BRAND}</span>
    </Link>
  );
}

/** Navbar publico minimo: marca + acciones de sesion. */
export function Navbar() {
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-bg/70 backdrop-blur-xl backdrop-saturate-150">
      <nav className="container-x flex h-16 items-center justify-between" aria-label="Principal">
        <Logo />
        <div className="flex items-center gap-2">
          <AuthActions />
        </div>
      </nav>
    </header>
  );
}
