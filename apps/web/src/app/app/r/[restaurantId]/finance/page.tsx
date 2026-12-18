"use client";

import { useParams } from "next/navigation";
import { FinanceView } from "@/components/finance/finance-view";

export default function RestaurantFinancePage() {
  return <FinanceView restaurantId={String(useParams<{ restaurantId: string }>().restaurantId)} />;
}
