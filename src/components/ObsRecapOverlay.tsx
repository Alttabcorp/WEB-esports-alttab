"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { OverlayRecapResponse } from "@/app/api/live/overlay/recap/route";
import type { OverlayRecap } from "@/lib/live/recap";
import { recapRemainingMs, recapSecsFromParam } from "@/lib/live/recapWindow";
import { ObsRecapFace } from "./ObsRecapFace";

const POLL_MS = 10_000;

/**
 * Resumo pós-partida. Aparece quando a partida chega da Riot e fica ?secs=
 * segundos (padrão 60) — some antes se a próxima começar. ?preview=1 fixa a
 * última partida salva.
 */
export function ObsRecapOverlay({ ddragonVersion }: { ddragonVersion: string }) {
  const search = useSearchParams();
  const preview = search.get("preview") === "1";
  const secs = recapSecsFromParam(search.get("secs"));
  const [recap, setRecap] = useState<OverlayRecap | null>(null);

  useEffect(() => {
    let cancelled = false;
    let hideTimer: number | undefined;
    const show = (next: OverlayRecap | null) => {
      window.clearTimeout(hideTimer);
      if (!next || preview) {
        setRecap(next);
        return;
      }
      const left = recapRemainingMs(next.matchId, secs);
      setRecap(left > 0 ? next : null);
      if (left > 0) hideTimer = window.setTimeout(() => setRecap(null), left);
    };
    const poll = async () => {
      try {
        const res = await fetch(`/api/live/overlay/recap${preview ? "?preview=1" : ""}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as OverlayRecapResponse;
        if (!cancelled && res.ok) show(json.recap);
      } catch {
        // mantém o último estado
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.clearTimeout(hideTimer);
    };
  }, [preview, secs]);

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
