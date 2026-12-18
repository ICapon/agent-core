import Link from "next/link";
import { Brain, FileText, MessageSquare, Send } from "lucide-react";
import { Navbar } from "@/components/site/navbar";
import { Reveal } from "@/components/motion/reveal";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";

const features = [
  { icon: MessageSquare, title: "Chat", text: "Conversa con el asistente y aprueba sus propuestas antes de que actúe." },
  { icon: Brain, title: "Memoria", text: "Recuerda tus reglas, preferencias y datos importantes entre conversaciones." },
  { icon: FileText, title: "Documentos", text: "Sube archivos y consúltalos: el asistente los clasifica e indexa." },
  { icon: Send, title: "Canales", text: "Habla con él también desde Telegram." },
];

export default function Home() {
  return (
    <>
      <Navbar />
      <main id="main">
        <section className="section">
          <div className="container-x text-center">
            <Reveal>
              <h1 className="h-display mx-auto max-w-[18ch]">{BRAND}, un asistente de IA para tu día a día.</h1>
            </Reveal>
            <Reveal delay={0.1}>
              <p className="mx-auto mt-6 max-w-[56ch] text-lg text-muted">
                Chat, memoria, documentos y canales como Telegram, con tu equipo y bajo tu control.
              </p>
            </Reveal>
            <Reveal delay={0.2} className="mt-10 flex justify-center gap-3">
              <Button asChild size="lg"><Link href="/register">Empieza gratis</Link></Button>
              <Button asChild size="lg" variant="ghost"><Link href="/login">Iniciar sesión</Link></Button>
            </Reveal>
          </div>
        </section>
        <section className="section pt-0" aria-label="Funciones">
          <div className="container-x grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {features.map((f, i) => (
              <Reveal key={f.title} delay={i * 0.05}>
                <div className="card h-full p-6">
                  <f.icon className="size-5 text-accent" aria-hidden />
                  <h2 className="mt-4 text-lg font-semibold">{f.title}</h2>
                  <p className="mt-2 text-sm text-muted">{f.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>
      </main>
      <footer className="border-t border-line py-8 text-center text-sm text-muted">{BRAND}</footer>
    </>
  );
}
