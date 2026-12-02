"use client";

import { useState } from "react";
import Image from "next/image";
import { rankedEmblemUrl } from "@/lib/ddragon";
import {
  formatEloLabel,
  tierAccent,
} from "@/lib/live/overlayFormat";
import type { OverlayDayQueue } from "@/lib/live/overlayTypes";

function fmtDelta(n: number | null): string {
  if (n == null) return "—";
  return n > 0 ? `+${n}` : String(n);
}

type Props = {
  label: string;
  row: OverlayDayQueue;
  /** Maior no Browser Source; menor no card da Live. */
  size?: "overlay" | "preview";
};

/** Face visual compartilhada: overlay OBS e prévia na Live. */
export function ObsDayScoreFace({ label, row, size = "overlay" }: Props) {
  const big = size === "overlay";
  const accent = tierAccent(row.elo?.tier);
  const eloLabel = formatEloLabel(row.elo);
  const delta = row.lpDelta;
  const deltaTone =
    delta == null
      ? "text-white/55"
      : delta > 0
        ? "text-emerald-300"
        : delta < 0
          ? "text-rose-300"
          : "text-white/70";
  // Crest oficial (trimado) — um pouco maior no overlay para ler no OBS.
  const emblemSize = big ? 112 : 88;
  const [emblemBroken, setEmblemBroken] = useState(false);

  return (
    <div
      className={`obs-score obs-score-widget relative inline-flex items-stretch overflow-hidden ${
        big ? "min-w-[26rem]" : "min-w-[22rem]"
      }`}
      style={{
        background:
          "linear-gradient(135deg, rgba(12,16,22,0.88) 0%, rgba(18,24,32,0.78) 100%)",
        boxShadow: `inset 0 0 0 1px rgba(255,255,255,0.08), 0 8px 28px rgba(0,0,0,0.35)`,
        borderRadius: "0.65rem",
      }}
    >
      <div
        aria-hidden
        className="w-1.5 shrink-0 self-stretch"
        style={{
          background: `linear-gradient(180deg, ${accent} 0%, ${accent}99 100%)`,
        }}
      />

      <div
        className={`flex flex-1 items-center gap-2.5 ${
          big ? "px-3 py-2.5" : "px-2.5 py-2"
        }`}
      >
        <div
          className="relative shrink-0"
          title={eloLabel}
          style={{ width: emblemSize, height: emblemSize }}
        >
          {row.elo && !emblemBroken ? (
            <Image
              src={rankedEmblemUrl(row.elo.tier)}
              alt=""
              width={emblemSize}
              height={emblemSize}
              className="h-full w-full object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]"
              onError={() => setEmblemBroken(true)}
            />
          ) : (
            <span
              className="flex h-full w-full items-center justify-center rounded-full text-xs font-bold uppercase tracking-wide text-[#0d0f12]"
              style={{ background: accent }}
            >
              {row.elo?.tier?.slice(0, 3) ?? "—"}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <p
              className={`font-semibold uppercase tracking-[0.14em] text-white/55 ${
                big ? "text-[11px]" : "text-[10px]"
              }`}
            >
              {label}
              {row.snapshotStale ? " · sync*" : ""}
            </p>
            <p
              className={`tabular font-semibold ${deltaTone} ${
                big ? "text-sm" : "text-xs"
              }`}
            >
              Hoje {fmtDelta(delta)}
            </p>
          </div>

          <div className="mt-0.5 flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <p
                className={`truncate font-bold leading-tight ${
                  big ? "text-xl" : "text-lg"
                }`}
                style={{ color: accent }}
              >
                {eloLabel}
              </p>
              <p
                className={`mt-0.5 tabular text-white/70 ${
                  big ? "text-sm" : "text-xs"
                }`}
              >
                {row.elo != null ? `${row.elo.lp} LP` : "— LP"}
              </p>
            </div>

            <div className="text-right">
              <p
                className={`font-bold leading-none text-white ${
                  big ? "text-3xl" : "text-2xl"
                }`}
              >
                <span className="text-emerald-300">{row.wins}</span>
                <span className="mx-1 text-[0.55em] font-semibold text-white/40">
                  W
                </span>
                <span className="text-white/30">–</span>
                <span className="ml-1 text-rose-300">{row.losses}</span>
                <span className="ml-1 text-[0.55em] font-semibold text-white/40">
                  L
                </span>
              </p>
              <p
                className={`mt-1 text-white/45 ${
                  big ? "text-xs" : "text-[10px]"
                }`}
              >
                {row.games} {row.games === 1 ? "jogo" : "jogos"} hoje
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
