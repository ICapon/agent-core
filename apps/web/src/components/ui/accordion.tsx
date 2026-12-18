"use client";
import * as A from "@radix-ui/react-accordion";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";

export const Accordion = A.Root;
export function AccordionItem({ className, ...p }: A.AccordionItemProps) {
  return <A.Item className={cn("border-b border-line", className)} {...p} />;
}
export function AccordionTrigger({ className, children, ...p }: A.AccordionTriggerProps) {
  return (
    <A.Header>
      <A.Trigger
        className={cn("group flex w-full items-center justify-between gap-6 py-6 text-left text-lg font-medium tracking-tight cursor-pointer", className)}
        {...p}
      >
        {children}
        <Plus className="size-5 shrink-0 text-muted transition-transform duration-300 group-data-[state=open]:rotate-45 group-data-[state=open]:text-accent" aria-hidden />
      </A.Trigger>
    </A.Header>
  );
}
export function AccordionContent({ className, children, ...p }: A.AccordionContentProps) {
  return (
    <A.Content className="overflow-hidden data-[state=closed]:animate-[acc-up_.25s_ease] data-[state=open]:animate-[acc-down_.25s_ease]" {...p}>
      <div className={cn("pb-6 pr-10 text-[16px] leading-relaxed text-muted", className)}>{children}</div>
    </A.Content>
  );
}
