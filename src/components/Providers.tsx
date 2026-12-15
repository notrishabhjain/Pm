"use client";

import { useEffect, type ReactNode } from "react";
import { QueryProvider } from "@/lib/data/store";

export function Providers({ children }: { children: ReactNode }) {
  // service worker: installable PWA and push (FR-PWA-1)
  useEffect(() => {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);
  return <QueryProvider>{children}</QueryProvider>;
}
