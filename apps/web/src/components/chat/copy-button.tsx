"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/** Copia el texto de un mensaje al portapapeles; visible al pasar el cursor o con foco. */
export function CopyButton({ text, className = "" }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("No se pudo copiar el mensaje");
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? "Copiado" : "Copiar mensaje"}
      title={copied ? "Copiado" : "Copiar"}
      data-testid="copy-message"
      className={`inline-flex size-7 items-center justify-center rounded-lg text-muted opacity-0 transition hover:bg-surface hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 ${copied ? "opacity-100" : ""} ${className}`}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
    </button>
  );
}
