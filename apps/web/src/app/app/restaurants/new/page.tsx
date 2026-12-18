import type { Metadata } from "next";
import { RestaurantWizard } from "@/components/clients/restaurant-wizard";

export const metadata: Metadata = { title: "Crear restaurante" };

export default function NewRestaurantPage() {
  return (
    <>
      <h1 className="mb-8 text-3xl font-semibold tracking-tight">Crear restaurante</h1>
      <RestaurantWizard />
    </>
  );
}
