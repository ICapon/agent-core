import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const button = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition-all duration-200 disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        primary: "bg-accent text-accent-fg hover:brightness-110 shadow-[0_0_0_1px_rgb(255_255_255/0.12)_inset,0_8px_30px_-8px_var(--accent)]",
        secondary: "border border-line bg-white/[0.04] text-fg hover:bg-white/[0.08]",
        ghost: "text-muted hover:text-fg",
        outline: "border border-line bg-transparent text-fg hover:bg-white/[0.06]",
        destructive: "bg-destructive/15 text-destructive hover:bg-destructive/25",
        link: "text-accent underline-offset-4 hover:underline",
      },
      size: { sm: "h-9 px-4 text-sm", md: "h-11 px-6 text-[15px]", lg: "h-13 px-8 text-base", icon: "size-10", "icon-sm": "size-8" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  }
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof button> {
  asChild?: boolean;
}
export function Button({ className, variant, size, asChild, ...p }: ButtonProps) {
  const C = asChild ? Slot : "button";
  return <C className={cn(button({ variant, size }), className)} {...p} />;
}
