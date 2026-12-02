"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { OverlayDayPayload, OverlayDayQueue } from "@/lib/live/overlayTypes";
import { ObsDayScoreFace } from "./ObsDayScoreFace";
import { Button } from "@/components/ui";

export type ObsSourceItem = {
  id: string;
  label: string;
  path: string;
  hint: string;
  sizeHint: string;
  /** Qual fatia do placar este link mostra. */
  queue: "active" | "solo" | "flex";
};

type Props = {
  sources: ObsSourceItem[];
  /** Dados atuais — prévia = o que o OBS vai renderizar. */
  payload: OverlayDayPayload | null;
  /** Cards extras (ex.: maestria com seletor). */
  extra?: ReactNode;
};

function resolvePreview(
  payload: OverlayDayPayload | null,
  queue: ObsSourceItem["queue"],
): { label: string; row: OverlayDayQueue } | null {
  if (!payload) return null;
  if (queue === "solo") {
    return { label: "Solo/Duo", row: payload.solo };
  }
  if (queue === "flex") {
    return { label: "Flex", row: payload.flex };
  }
  return { label: payload.active.queueLabel, row: payload.active };
}

export function ObsUrlCopyList({ sources, payload, extra }: Props) {
  const [origin, setOrigin] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const copy = useCallback(async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 2000);
    } catch {
      window.prompt("Copie a URL:", url);
    }
  }, []);

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-[var(--foreground)]">
          Fontes OBS
        </h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Cada card é a prévia do Browser Source. Copie a URL e cole no OBS
          (fundo transparente).
        </p>
        {origin ? (
          <p className="mt-1 text-xs text-[var(--muted)]">
            Base:{" "}
            <span className="font-mono text-[var(--foreground)]">{origin}</span>
          </p>
        ) : null}
      </div>

      <ul className="grid gap-3 sm:grid-cols-1">
        {sources.map((s) => {
          const url = origin ? `${origin}${s.path}` : s.path;
          const copied = copiedId === s.id;
          const preview = resolvePreview(payload, s.queue);

          return (
            <li
              key={s.id}
              className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--foreground)]">
                    {s.label}
                  </p>
                  <p className="text-xs text-[var(--muted)]">{s.hint}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={copied ? "secondary" : "primary"}
                  onClick={() => void copy(s.id, url)}
                >
                  {copied ? "Copiado" : "Copiar URL"}
                </Button>
              </div>

              {/* Simula cena escura do OBS */}
              <div
                className="relative flex min-h-[8.5rem] items-center justify-center px-4 py-5"
                style={{
                  backgroundImage:
                    "radial-gradient(ellipse at 30% 20%, rgba(4,122,138,0.18), transparent 55%), linear-gradient(45deg, #1a1d22 25%, transparent 25%), linear-gradient(-45deg, #1a1d22 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1a1d22 75%), linear-gradient(-45deg, transparent 75%, #1a1d22 75%)",
                  backgroundSize:
                    "auto, 16px 16px, 16px 16px, 16px 16px, 16px 16px",
                  backgroundPosition: "0 0, 0 0, 0 8px, 8px -8px, -8px 0",
                  backgroundColor: "#0d0f12",
                }}
                aria-label={`Prévia: ${s.label}`}
              >
                {preview ? (
                  <ObsDayScoreFace
                    label={preview.label}
                    row={preview.row}
                    size="preview"
                  />
                ) : (
                  <p className="obs-score text-sm text-white/60">
                    Sem dados — sync em Config
                  </p>
                )}
              </div>

              <div className="space-y-1 border-t border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
                <p className="break-all font-mono text-[11px] text-[var(--muted-strong)]">
                  {url}
                </p>
                <p className="text-[10px] text-[var(--muted)]">
                  Tamanho sugerido no OBS: {s.sizeHint}
                </p>
              </div>
            </li>
          );
        })}
        {extra}
      </ul>
    </section>
  );
}
