"use client";

import { useEffect, useState } from "react";
import type { OverlayDayPayload } from "@/lib/live/overlayTypes";
import { Button } from "@/components/ui";
import { ObsDayScoreFace } from "./ObsDayScoreFace";

type QueuePick = "active" | "solo" | "flex";

/** Um card para as três filas do placar — antes eram três cards com a mesma face. */
export function ObsDayScoreSourceCard({ payload }: { payload: OverlayDayPayload | null }) {
  const [queue, setQueue] = useState<QueuePick>("active");
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    queueMicrotask(() => setOrigin(window.location.origin));
  }, []);

  const path = queue === "active" ? "/overlay/day" : `/overlay/day?queue=${queue}`;
  const url = `${origin}${path}`;
  const options: { id: QueuePick; label: string }[] = [
    {
      id: "active",
      label: payload ? `Fila ativa (${payload.active.queueLabel})` : "Fila ativa",
    },
    { id: "solo", label: "Solo/Duo" },
    { id: "flex", label: "Flex" },
  ];
  const preview = payload
    ? queue === "solo"
      ? { label: "Solo/Duo", row: payload.solo }
      : queue === "flex"
        ? { label: "Flex", row: payload.flex }
        : { label: payload.active.queueLabel, row: payload.active }
    : null;

  return (
    <li className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--foreground)]">Placar do dia</p>
          <p className="text-xs text-[var(--muted)]">
            Elo atual, vitórias e derrotas e saldo de PdL do dia. Fila ativa segue o que
            está em Config.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant={copied ? "secondary" : "primary"}
          onClick={() => {
            void navigator.clipboard.writeText(url).then(
              () => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              },
              () => window.prompt("Copie a URL:", url),
            );
          }}
        >
          {copied ? "Copiado" : "Copiar URL"}
        </Button>
      </div>
      <div
        role="radiogroup"
        aria-label="Fila do placar"
        className="flex flex-wrap gap-1.5 border-b border-[var(--border)] bg-[var(--surface-2)] px-3 py-2"
      >
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={queue === o.id}
            onClick={() => setQueue(o.id)}
            className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${
              queue === o.id
                ? "bg-[var(--alttab)] text-white ring-[var(--alttab)]"
                : "text-[var(--muted-strong)] ring-[var(--border)] hover:text-[var(--foreground)]"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="flex min-h-[8.5rem] items-center justify-center bg-[#0d0f12] px-4 py-5">
        {preview ? (
          <ObsDayScoreFace label={preview.label} row={preview.row} size="preview" />
        ) : (
          <p className="obs-score text-sm text-white/60">Sem dados — sync em Config</p>
        )}
      </div>
      <div className="space-y-1 border-t border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
        <p className="break-all font-mono text-[11px] text-[var(--muted-strong)]">{url}</p>
        <p className="text-[10px] text-[var(--muted)]">
          Tamanho sugerido no OBS: 560 × 140 · atualiza a cada ~20 s
        </p>
      </div>
    </li>
  );
}
