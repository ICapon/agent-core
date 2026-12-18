import type { Metadata } from "next";
import { MemoryPanel } from "@/components/memory/memory-panel";

export const metadata: Metadata = { title: "Memoria del agente" };

export default function MemoryPage() {
  return <MemoryPanel />;
}
