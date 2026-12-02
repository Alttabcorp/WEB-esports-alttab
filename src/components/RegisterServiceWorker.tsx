"use client";

import { useEffect } from "react";

/** Registra SW mínimo uma vez no client (PWA installável). */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }
    void navigator.serviceWorker.register("/sw.js").catch(() => {
      // silencioso — PWA é opcional
    });
  }, []);
  return null;
}
