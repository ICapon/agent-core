"use client";

import { useParams } from "next/navigation";
import { AnalyticsView } from "@/components/analytics/analytics-view";

export default function RestaurantAnalyticsPage() {
  return <AnalyticsView restaurantId={String(useParams<{ restaurantId: string }>().restaurantId)} />;
}
