"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { copyOrPrompt } from "@/lib/clipboard";

const CARDS = [
  { id: "day", label: "Placar do dia" },
  { id: "mastery", label: "Maestria" },
  { id: "recap", label: "Resumo da partida" },
] as const;

/** Card na Live: monta a URL do painel rotativo. */
export function ObsRotatorSourceCard({
  mainChampionId,
  mainChampionName,
}: {
  mainChampionId: number | null;
  mainChampionName: string | null;
}) {
  const [picked, setPicked] = useState<string[]>(CARDS.map((c) => c.id));
  const [every, setEvery] = useState(15);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    queueMicrotask(() => setOrigin(window.location.origin));
  }, []);

  const params = new URLSearchParams({ cards: picked.join(","), every: String(every) });
  if (mainChampionId && picked.includes("mastery")) params.set("masteryId", String(mainChampionId));
  const url = `${origin}/overlay/rotator?${params.toString()}`;

  return (
    <li className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--foreground)]">Painel rotativo</p>
          <p className="text-xs text-[var(--muted)]">
            Um só Browser Source alternando os cards. Card sem dado sai do rodízio; resumo
            novo entra na frente e sai do rodízio após 1 min.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant={copied ? "secondary" : "primary"}
          disabled={picked.length === 0}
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
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3 text-sm">
        {CARDS.map((c) => (
          <label key={c.id} className="inline-flex items-center gap-1.5 text-[var(--foreground)]">
            <input
              type="checkbox"
              checked={picked.includes(c.id)}
              onChange={(e) =>
                setPicked((cur) =>
                  e.target.checked
                    ? CARDS.map((x) => x.id).filter((id) => id === c.id || cur.includes(id))
                    : cur.filter((id) => id !== c.id),
                )
              }
            />
            {c.label}
          </label>
        ))}
        <label className="inline-flex items-center gap-1.5 text-[var(--muted-strong)]">
          a cada
          <input
            type="number"
            min={5}
            max={120}
            value={every}
            onChange={(e) => setEvery(Math.min(120, Math.max(5, Number(e.target.value) || 15)))}
            className="w-16 rounded border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5 tabular"
          />
          s
        </label>
      </div>
      <div className="space-y-1 border-t border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
        <p className="select-all break-all font-mono text-[11px] text-[var(--muted-strong)]">{url}</p>
        <p className="text-[10px] text-[var(--muted)]">
          Tamanho sugerido no OBS: 640 × 160
          {mainChampionName && picked.includes("mastery")
            ? ` · fora de partida, maestria mostra ${mainChampionName}`
            : ""}
        </p>
      </div>
    </li>
  );
}
