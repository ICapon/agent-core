import type { Metadata } from "next";
import { MediaLibraryView } from "@/components/media/media-library-view";

export const metadata: Metadata = { title: "Imágenes" };

export default function MediaPage() {
  return <MediaLibraryView />;
}
