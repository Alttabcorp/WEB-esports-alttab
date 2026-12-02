"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  OverlayMasteryPayload,
  OverlayMasteryWaiting,
} from "@/lib/live/overlayMasteryTypes";
import { ObsMasteryFace } from "./ObsMasteryFace";
import { Button } from "@/components/ui";

export type MasteryChampOption = {
  championId: number;
  championName: string;
};

type Props = {
  options: MasteryChampOption[];
  ddragonVersion: string;
  /** Champ inicial só para modo manual. */
  initialChampionId?: number | null;
};

type TrackMode = "live" | "manual";

const STORAGE_MODE = "league-persua-obs-mastery-mode";
const STORAGE_CHAMP = "league-persua-obs-mastery-champ";

type ApiResult =
  | OverlayMasteryPayload
  | OverlayMasteryWaiting
  | { error: string };

export function ObsMasterySourceCard({
  options,
  ddragonVersion,
  initialChampionId = null,
}: Props) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [trackMode, setTrackMode] = useState<TrackMode>("live");
  const [championId, setChampionId] = useState<number>(() => {
    if (initialChampionId && initialChampionId > 0) return initialChampionId;
    return options[0]?.championId ?? 0;
  });
  const [data, setData] = useState<OverlayMasteryPayload | null>(null);
  const [waiting, setWaiting] = useState<OverlayMasteryWaiting | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
    try {
      const savedMode = window.localStorage.getItem(STORAGE_MODE);
      if (savedMode === "manual" || savedMode === "live") {
        setTrackMode(savedMode);
      }
      const raw = window.localStorage.getItem(STORAGE_CHAMP);
      const saved = raw ? Number(raw) : 0;
      if (saved > 0 && options.some((o) => o.championId === saved)) {
        setChampionId(saved);
      }
    } catch {
      // ignore
    }
  }, [options]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_MODE, trackMode);
      if (championId > 0) {
        window.localStorage.setItem(STORAGE_CHAMP, String(championId));
      }
    } catch {
      // ignore
    }
  }, [trackMode, championId]);

  const path = useMemo(() => {
    if (trackMode === "live") return "/overlay/mastery";
    return championId > 0
      ? `/overlay/mastery?championId=${championId}&mode=manual`
      : "/overlay/mastery?mode=manual";
  }, [trackMode, championId]);
  const url = origin ? `${origin}${path}` : path;

  const refresh = useCallback(async () => {
    setLoading(true);
    const qs =
      trackMode === "live"
        ? "mode=live"
        : `championId=${championId}&mode=manual`;
    try {
      if (trackMode === "manual" && championId <= 0) {
        setData(null);
        setWaiting(null);
        setError("Escolha um campeão");
        return;
      }
      const res = await fetch(`/api/live/overlay/mastery?${qs}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as ApiResult;
      if (!res.ok) {
        setError(
          "error" in json && json.error ? json.error : "Falha ao carregar",
        );
        setData(null);
        setWaiting(null);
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
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [trackMode, championId]);

  useEffect(() => {
    void refresh();
    const ms = trackMode === "live" ? 5_000 : 30_000;
    const id = window.setInterval(() => void refresh(), ms);
    return () => window.clearInterval(id);
  }, [refresh, trackMode]);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copie a URL:", url);
    }
  }, [url]);

  const statusLine =
    trackMode === "live"
      ? waiting
        ? !waiting.bridgeOnline
          ? "Bridge offline — sem pick ainda"
          : "Ao vivo: aguardando seleção / partida"
        : data
          ? `Ao vivo: ${data.championName}${data.phase ? ` · ${data.phase}` : ""}`
          : "Ao vivo…"
      : "Champ fixo (manual)";

  return (
    <li className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[var(--foreground)]">
            Maestria do campeão
          </p>
          <p className="text-xs text-[var(--muted)]">{statusLine}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant={copied ? "secondary" : "primary"}
          onClick={() => void copy()}
        >
          {copied ? "Copiado" : "Copiar URL"}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
        <div
          className="inline-flex rounded-[var(--radius)] bg-[var(--surface)] p-0.5 text-[11px] ring-1 ring-[var(--border)]"
          role="group"
          aria-label="Modo maestria"
        >
          <button
            type="button"
            className={`rounded-[calc(var(--radius)-2px)] px-2.5 py-1.5 font-medium ${
              trackMode === "live"
                ? "bg-[var(--alttab)] text-white"
                : "text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
            onClick={() => setTrackMode("live")}
          >
            Ao vivo
          </button>
          <button
            type="button"
            className={`rounded-[calc(var(--radius)-2px)] px-2.5 py-1.5 font-medium ${
              trackMode === "manual"
                ? "bg-[var(--alttab)] text-white"
                : "text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
            onClick={() => setTrackMode("manual")}
          >
            Manual
          </button>
        </div>

        {trackMode === "manual" ? (
          <>
            <label className="sr-only" htmlFor="obs-mastery-champ">
              Campeão
            </label>
            <select
              id="obs-mastery-champ"
              className="min-h-9 min-w-[10rem] flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-sm text-[var(--foreground)]"
              value={championId || ""}
              onChange={(e) => setChampionId(Number(e.target.value))}
            >
              {options.length === 0 ? (
                <option value="">Sem campeões</option>
              ) : (
                options.map((o) => (
                  <option key={o.championId} value={o.championId}>
                    {o.championName}
                  </option>
                ))
              )}
            </select>
          </>
        ) : (
          <p className="flex-1 text-xs text-[var(--muted)]">
            Usa o champ do draft / partida (bridge). Sem bridge = aguarda.
          </p>
        )}

        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void refresh()}
          disabled={loading}
        >
          {loading ? "…" : "Atualizar"}
        </Button>
      </div>

      <div
        className="relative flex min-h-[8.5rem] items-center justify-center px-4 py-5"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 30% 20%, rgba(4,122,138,0.18), transparent 55%), linear-gradient(45deg, #1a1d22 25%, transparent 25%), linear-gradient(-45deg, #1a1d22 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1a1d22 75%), linear-gradient(-45deg, transparent 75%, #1a1d22 75%)",
          backgroundSize: "auto, 16px 16px, 16px 16px, 16px 16px, 16px 16px",
          backgroundPosition: "0 0, 0 0, 0 8px, 8px -8px, -8px 0",
          backgroundColor: "#0d0f12",
        }}
        aria-label="Prévia: maestria"
      >
        {data ? (
          <ObsMasteryFace
            data={data}
            ddragonVersion={ddragonVersion}
            size="preview"
          />
        ) : (
          <p className="obs-score text-sm text-white/60">
            {error ??
              (waiting
                ? !waiting.bridgeOnline
                  ? "Bridge offline"
                  : "Aguardando pick…"
                : "…")}
          </p>
        )}
      </div>

      <div className="space-y-1 border-t border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
        <p className="break-all font-mono text-[11px] text-[var(--muted-strong)]">
          {url}
        </p>
        <p className="text-[10px] text-[var(--muted)]">
          Tamanho sugerido: 560 × 130 · modo ao vivo poll ~5s
        </p>
      </div>
    </li>
  );
}
