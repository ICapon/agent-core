"use client";

import { useParams } from "next/navigation";
import { DocumentsLibraryView } from "@/components/documents/documents-library-view";

export default function RestaurantDocumentsPage() {
  return <DocumentsLibraryView restaurantId={String(useParams<{ restaurantId: string }>().restaurantId)} />;
}
