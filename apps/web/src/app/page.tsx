import { Navbar } from "@/components/sections/navbar";
import { Hero } from "@/components/sections/hero";
import { Steps, Features } from "@/components/sections/steps-features";
import { Integrations, Hub } from "@/components/sections/integrations-hub";
import { Agencies, SocialProof, Faq } from "@/components/sections/agencies-proof-faq";
import { FinalCta, Footer } from "@/components/sections/cta-footer";

export default function Home() {
  return (
    <>
      <Navbar />
      <main>
        <Hero />
        <Steps />
        <Features />
        <Integrations />
        <Hub />
        <Agencies />
        <SocialProof />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
