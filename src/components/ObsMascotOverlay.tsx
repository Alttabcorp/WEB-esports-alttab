"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { parseMascotAnim } from "@/lib/live/mascotAnims";
import { DEFAULT_MASCOT_PUBLIC } from "@/lib/live/mascotPublic";
import { ObsMascotScene } from "./ObsMascotScene";

/** Overlay full-viewport. ?anim=… — modelo vem do upload ou Ornn padrão. */
export function ObsMascotOverlay() {
  const search = useSearchParams();
  const anim = parseMascotAnim(search.get("anim"));
  const [modelUrl, setModelUrl] = useState(DEFAULT_MASCOT_PUBLIC);

  const refreshModel = useCallback(async () => {
    try {
      const res = await fetch("/api/live/mascot", { cache: "no-store" });
      const json = (await res.json()) as { modelUrl?: string };
      if (res.ok && json.modelUrl) setModelUrl(json.modelUrl);
    } catch {
      // mantém default
    }
  }, []);

  useEffect(() => {
    void refreshModel();
    const id = window.setInterval(() => void refreshModel(), 15_000);
    return () => window.clearInterval(id);
  }, [refreshModel]);

  return (
    <div className="obs-overlay-shell h-dvh w-dvw overflow-hidden">
      <ObsMascotScene
        key={modelUrl}
        anim={anim}
        modelUrl={modelUrl}
        heightClass="h-full w-full"
      />
    </div>
  );
}
