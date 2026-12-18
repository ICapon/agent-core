import { redirect } from "next/navigation";
import { APP_HOME } from "@/lib/auth/redirect";

export default function AppPage() {
  redirect(APP_HOME);
}
