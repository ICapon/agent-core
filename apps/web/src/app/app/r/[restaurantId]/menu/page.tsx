"use client";

import { useParams } from "next/navigation";
import { MenuView } from "@/components/menu/menu-view";

export default function RestaurantMenuPage() {
  return <MenuView restaurantId={String(useParams<{ restaurantId: string }>().restaurantId)} />;
}
