"use client";

import { useParams } from "next/navigation";
import { MediaLibraryView } from "@/components/media/media-library-view";

export default function RestaurantMediaPage() {
  return <MediaLibraryView restaurantId={String(useParams<{ restaurantId: string }>().restaurantId)} />;
}
