"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { OverlayRecapResponse } from "@/app/api/live/overlay/recap/route";
import type { OverlayRecap } from "@/lib/live/recap";
import { ObsRecapFace } from "./ObsRecapFace";

const POLL_MS = 10_000;

/**
 * Resumo pós-partida. Aparece quando a partida chega da Riot e some quando a
 * próxima começa (ou após 15 min). ?preview=1 fixa a última partida salva.
 */
export function ObsRecapOverlay({ ddragonVersion }: { ddragonVersion: string }) {
  const search = useSearchParams();
  const preview = search.get("preview") === "1";
  const [recap, setRecap] = useState<OverlayRecap | null>(null);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/live/overlay/recap${preview ? "?preview=1" : ""}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as OverlayRecapResponse;
        if (!cancelled && res.ok) setRecap(json.recap);
      } catch {
        // mantém o último estado
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [preview]);

  return (
    <div
      className="transition-opacity duration-700"
      style={{ opacity: recap ? 1 : 0 }}
      aria-hidden={!recap}
    >
      {recap ? <ObsRecapFace data={recap} ddragonVersion={ddragonVersion} /> : null}
    </div>
  );
}
