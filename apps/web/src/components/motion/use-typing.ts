"use client";
import { useEffect, useState } from "react";

/** Escribe `text` letra por letra. Con reduced-motion muestra el texto completo. */
export function useTyping(text: string, opts: { speed?: number; start?: boolean; key?: number } = {}) {
  const { speed = 32, start = true, key = 0 } = opts;
  // Cantidad de letras visibles; `null` = sin arrancar. Solo se actualiza desde callbacks de timer.
  const [count, setCount] = useState<number | null>(null);
  const [prevRun, setPrevRun] = useState({ text, start, key });

  // Reinicio al cambiar entradas: ajuste de estado durante el render (patron recomendado por React).
  if (prevRun.text !== text || prevRun.start !== start || prevRun.key !== key) {
    setPrevRun({ text, start, key });
    setCount(null);
  }

  useEffect(() => {
    if (!start) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      const t = setTimeout(() => setCount(text.length), 0);
      return () => clearTimeout(t);
    }
    let i = 0;
    const t0 = setTimeout(() => setCount(0), 0);
    const timer = setInterval(() => {
      i++;
      setCount(i);
      if (i >= text.length) clearInterval(timer);
    }, speed);
    return () => {
      clearTimeout(t0);
      clearInterval(timer);
    };
  }, [text, speed, start, key]);

  const n = count ?? 0;
  return { out: text.slice(0, n), done: count !== null && n >= text.length };
}
