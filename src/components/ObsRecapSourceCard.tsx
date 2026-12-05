"use client";

import { useEffect, useState } from "react";
import type { OverlayRecapResponse } from "@/app/api/live/overlay/recap/route";
import type { OverlayRecap } from "@/lib/live/recap";
import { Button } from "@/components/ui";
import { DEFAULT_RECAP_SECS, RECAP_SECS_OPTIONS } from "@/lib/live/recapWindow";
import { ObsRecapFace } from "./ObsRecapFace";
import { copyOrPrompt } from "@/lib/clipboard";

/** Card na Live: prévia com a última partida salva + URL do Browser Source. */
export function ObsRecapSourceCard({ ddragonVersion }: { ddragonVersion: string }) {
  const [recap, setRecap] = useState<OverlayRecap | null>(null);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [secs, setSecs] = useState<number>(DEFAULT_RECAP_SECS);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/live/overlay/recap?preview=1", { cache: "no-store" })
      .then((res) => res.json())
      .then((json: OverlayRecapResponse) => {
        if (!cancelled) setRecap(json.recap ?? null);
      })
      .catch(() => {});
    queueMicrotask(() => setOrigin(window.location.origin));
    return () => {
      cancelled = true;
    };
  }, []);

  const url = `${origin}/overlay/recap${secs === DEFAULT_RECAP_SECS ? "" : `?secs=${secs}`}`;

  return (
    <li className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--foreground)]">Resumo da partida</p>
          <p className="text-xs text-[var(--muted)]">
            Aparece quando a partida chega da Riot (1–3 min após o fim), fica o tempo
            escolhido e some. Média do campeão só com 10+ partidas.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant={copied ? "secondary" : "primary"}
          onClick={() => {
            void copyOrPrompt(url).then((ok) => {
              if (!ok) return;
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            });
          }}
        >
          {copied ? "Copiado" : "Copiar URL"}
        </Button>
      </div>
      <div
        role="radiogroup"
        aria-label="Tempo na tela"
        className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--surface-2)] px-3 py-2"
      >
        <span className="mr-1 text-xs text-[var(--muted)]">Tempo na tela</span>
        {RECAP_SECS_OPTIONS.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={secs === n}
            onClick={() => setSecs(n)}
            className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${
              secs === n
                ? "bg-[var(--alttab)] text-white ring-[var(--alttab)]"
                : "text-[var(--muted-strong)] ring-[var(--border)] hover:text-[var(--foreground)]"
            }`}
          >
            {n < 60 ? `${n} s` : `${n / 60} min`}
          </button>
        ))}
      </div>
      <div className="flex min-h-[8.5rem] items-center justify-center bg-[#0d0f12] px-4 py-5">
        {recap ? (
          <ObsRecapFace data={recap} ddragonVersion={ddragonVersion} size="preview" />
        ) : (
          <p className="obs-score text-sm text-white/60">Sem partida salva ainda</p>
        )}
      </div>
      <div className="space-y-1 border-t border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
        <p className="select-all break-all font-mono text-[11px] text-[var(--muted-strong)]">{url}</p>
        <p className="text-[10px] text-[var(--muted)]">Tamanho sugerido no OBS: 640 × 160</p>
      </div>
    </li>
  );
}
