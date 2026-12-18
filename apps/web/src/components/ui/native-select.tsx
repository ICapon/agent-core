import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Select pill con chevron propio: misma altura (h-9) y padding (px-4) que `Button size="sm"`. */
export function NativeSelect({ className, wrapperClassName, children, ...p }: ComponentProps<"select"> & { wrapperClassName?: string }) {
  return (
    <span className={cn("relative inline-flex", wrapperClassName)}>
      <select
        className={cn(
          "h-9 w-full appearance-none rounded-full border border-line bg-surface pl-4 pr-10 text-sm leading-none",
          className,
        )}
        {...p}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
    </span>
  );
}
