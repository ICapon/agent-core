import type { Metadata } from "next";
import { AppHome } from "@/components/auth/app-home";

export const metadata: Metadata = { title: "Mi cuenta" };

export default function AppPage() {
  return <AppHome />;
}
