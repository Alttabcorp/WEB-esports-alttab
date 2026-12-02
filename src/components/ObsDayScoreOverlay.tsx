"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { OverlayDayPayload } from "@/lib/live/overlayTypes";
import { ObsDayScoreFace } from "./ObsDayScoreFace";

type QueuePick = "active" | "solo" | "flex";

function pickQueue(raw: string | null): QueuePick {
  if (raw === "solo" || raw === "flex") return raw;
  return "active";
}

/**
 * Overlay transparente para OBS Browser Source.
 * Poll ~20s. Query: ?queue=solo|flex (default = fila ativa).
 */
export function ObsDayScoreOverlay() {
  const search = useSearchParams();
  const which = pickQueue(search.get("queue"));
  const [data, setData] = useState<OverlayDayPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/live/overlay", { cache: "no-store" });
      const json = (await res.json()) as OverlayDayPayload & { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Falha ao carregar");
        return;
      }
      setError(null);
      setData(json);
    } catch {
      setError("Sem conexão");
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 20_000);
    return () => window.clearInterval(id);
  }, [refresh]);

  if (error && !data) {
    return (
      <div className="obs-score p-3 text-lg font-semibold text-rose-200">
        {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="obs-score p-3 text-lg font-semibold text-white/70">…</div>
    );
  }

  const row =
    which === "solo" ? data.solo : which === "flex" ? data.flex : data.active;
  const label =
    which === "solo"
      ? "Solo/Duo"
      : which === "flex"
        ? "Flex"
        : data.active.queueLabel;

  return <ObsDayScoreFace label={label} row={row} size="overlay" />;
}
