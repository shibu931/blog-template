"use client";

import { useEffect, useState } from "react";

/** A thin bar showing how far down the page the reader is. Decorative: hidden from assistive tech. */
export function ReadingProgress() {
  const [pct, setPct] = useState(0);
  useEffect(() => {
    const update = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setPct(max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return (
    <div aria-hidden className="fixed inset-x-0 top-0 z-40 h-1 bg-transparent">
      <div className="h-full bg-primary transition-[width] duration-100" style={{ width: `${pct}%` }} />
    </div>
  );
}
