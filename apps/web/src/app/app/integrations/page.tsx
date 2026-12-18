import type { Metadata } from "next";
import { MetaCard } from "@/components/integrations/meta-card";
import { TelegramCard } from "@/components/integrations/telegram-card";

export const metadata: Metadata = { title: "Integraciones" };

export default function IntegrationsPage() {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
      <h1 className="text-xl font-semibold">Integraciones</h1>
      <MetaCard />
      <TelegramCard />
    </div>
  );
}
