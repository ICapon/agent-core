import type { Metadata } from "next";
import { DocumentsLibraryView } from "@/components/documents/documents-library-view";

export const metadata: Metadata = { title: "Documentos" };

export default function DocumentsPage() {
  return <DocumentsLibraryView />;
}
