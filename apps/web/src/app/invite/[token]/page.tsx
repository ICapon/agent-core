import { Suspense } from "react";
import type { Metadata } from "next";
import { Navbar } from "@/components/sections/navbar";
import { InviteAccept } from "@/components/team/invite-accept";

export const metadata: Metadata = { title: "Invitación", robots: { index: false } };

export default function InvitePage() {
  return (
    <>
      <Navbar />
      <main id="main" className="container-x max-w-xl py-16">
        <Suspense fallback={<p className="text-muted">Cargando…</p>}>
          <InviteAccept />
        </Suspense>
      </main>
    </>
  );
}
