"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type {
  OverlayMasteryPayload,
  OverlayMasteryWaiting,
} from "@/lib/live/overlayMasteryTypes";
import { ObsMasteryFace } from "./ObsMasteryFace";

type Props = {
  ddragonVersion: string;
};

type ApiResult =
  | OverlayMasteryPayload
  | OverlayMasteryWaiting
  | { error: string };

/**
 * Overlay transparente.
 * Default: auto (champ da partida via bridge).
 * ?championId=&mode=manual: fixo.
 */
export function ObsMasteryOverlay({ ddragonVersion }: Props) {
  const search = useSearchParams();
  const mode = search.get("mode");
  const championIdParam = search.get("championId");
  const manualId = Number(championIdParam);
  const isManual =
    mode === "manual" && Number.isFinite(manualId) && manualId > 0;

  const [data, setData] = useState<OverlayMasteryPayload | null>(null);
  const [waiting, setWaiting] = useState<OverlayMasteryWaiting | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const qs = isManual
      ? `championId=${manualId}&mode=manual`
      : "mode=live";
    try {
      const res = await fetch(`/api/live/overlay/mastery?${qs}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as ApiResult;
      if (!res.ok) {
        setError(
          "error" in json && json.error ? json.error : "Falha ao carregar",
        );
        return;
      }
      if ("waiting" in json && json.waiting) {
        setWaiting(json);
        setData(null);
        setError(null);
        return;
      }
      if ("championId" in json) {
        setData(json);
        setWaiting(null);
        setError(null);
      }
    } catch {
      setError("Sem conexão");
    }
  }, [isManual, manualId]);

  useEffect(() => {
    void refresh();
    // Live: poll rápido para pegar pick; mastery em si fica em cache Redis.
    const ms = isManual ? 30_000 : 5_000;
    const id = window.setInterval(() => void refresh(), ms);
    return () => window.clearInterval(id);
  }, [refresh, isManual]);

  if (error && !data) {
    return (
      <div className="obs-score p-3 text-lg font-semibold text-rose-200">
        {error}
      </div>
    );
  }

  if (waiting && !data) {
    return (
      <div className="obs-score p-3 text-sm font-semibold text-white/65">
        {!waiting.bridgeOnline
          ? "Bridge offline — aguarde o pick"
          : waiting.phase === "idle"
            ? "Aguardando seleção…"
            : `Aguardando champ (${waiting.phase ?? "…" })`}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="obs-score p-3 text-lg font-semibold text-white/70">…</div>
    );
  }

  return (
    <ObsMasteryFace
      data={data}
      ddragonVersion={ddragonVersion}
      size="overlay"
    />
  );
}
