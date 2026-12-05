"use client";

import { useEffect, useState } from "react";
import type { OverlayRecapResponse } from "@/app/api/live/overlay/recap/route";
import type { OverlayRecap } from "@/lib/live/recap";
import { Button } from "@/components/ui";
import { ObsRecapFace } from "./ObsRecapFace";

/** Card na Live: prévia com a última partida salva + URL do Browser Source. */
export function ObsRecapSourceCard({ ddragonVersion }: { ddragonVersion: string }) {
  const [recap, setRecap] = useState<OverlayRecap | null>(null);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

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

  const url = `${origin}/overlay/recap`;

  return (
    <li className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--foreground)]">Resumo da partida</p>
          <p className="text-xs text-[var(--muted)]">
            Aparece quando a partida chega da Riot (1–3 min após o fim) e some quando a
            próxima começa ou após 15 min. Média do campeão só com 10+ partidas.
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
      <div className="flex min-h-[8.5rem] items-center justify-center bg-[#0d0f12] px-4 py-5">
        {recap ? (
          <ObsRecapFace data={recap} ddragonVersion={ddragonVersion} size="preview" />
        ) : (
          <p className="obs-score text-sm text-white/60">Sem partida salva ainda</p>
        )}
      </div>
      <div className="space-y-1 border-t border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
        <p className="break-all font-mono text-[11px] text-[var(--muted-strong)]">{url}</p>
        <p className="text-[10px] text-[var(--muted)]">Tamanho sugerido no OBS: 640 × 160</p>
      </div>
    </li>
  );
}
