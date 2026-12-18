import type { Metadata } from "next";
import { RestaurantDetail } from "@/components/clients/restaurant-detail";

export const metadata: Metadata = { title: "Restaurante" };

export default function RestaurantPage() {
  return <RestaurantDetail />;
}
