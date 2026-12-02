"use client";

import { useState } from "react";
import Image from "next/image";
import { championIconUrl, masteryCrestUrl } from "@/lib/ddragon";
import type { OverlayMasteryPayload } from "@/lib/live/overlayMasteryTypes";

function fmtPoints(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function levelAccent(level: number): string {
  if (level >= 7) return "#f0c14a";
  if (level >= 5) return "#5b9cf5";
  if (level >= 3) return "#3eb8b0";
  return "#9aa8b8";
}

type Props = {
  data: OverlayMasteryPayload;
  ddragonVersion: string;
  size?: "overlay" | "preview";
};

/** Face de maestria — overlay OBS e prévia na Live. */
export function ObsMasteryFace({
  data,
  ddragonVersion,
  size = "overlay",
}: Props) {
  const big = size === "overlay";
  const accent = levelAccent(data.level);
  const segment = data.pointsSinceLastLevel + data.pointsUntilNextLevel;
  const progress =
    data.empty || segment <= 0
      ? data.level >= 7
        ? 1
        : 0
      : Math.min(1, data.pointsSinceLastLevel / segment);

  const champSize = big ? 56 : 48;
  const crestSize = big ? 88 : 76;
  const [crestBroken, setCrestBroken] = useState(false);

  return (
    <div
      className={`obs-score obs-score-widget relative inline-flex items-stretch overflow-hidden ${
        big ? "min-w-[24rem]" : "min-w-[20rem]"
      }`}
      style={{
        background:
          "linear-gradient(135deg, rgba(12,16,22,0.9) 0%, rgba(18,24,32,0.8) 100%)",
        boxShadow:
          "inset 0 0 0 1px rgba(255,255,255,0.08), 0 8px 28px rgba(0,0,0,0.35)",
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
        className={`flex flex-1 items-center gap-3 ${
          big ? "px-3.5 py-3" : "px-3 py-2.5"
        }`}
      >
        <div className="relative shrink-0">
          <Image
            src={championIconUrl(ddragonVersion, data.championKey)}
            alt=""
            width={champSize}
            height={champSize}
            className="rounded-[0.45rem] ring-1 ring-white/20"
          />
        </div>

        <div className="relative shrink-0" title={`Maestria ${data.level}`}>
          {!crestBroken ? (
            <Image
              src={masteryCrestUrl(data.empty ? 0 : data.level)}
              alt={`Maestria ${data.level}`}
              width={crestSize}
              height={crestSize}
              className="object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
              onError={() => setCrestBroken(true)}
            />
          ) : (
            <span
              className="flex items-center justify-center rounded-full font-bold text-[#0d0f12]"
              style={{
                width: crestSize,
                height: crestSize,
                background: accent,
                fontSize: big ? "1.25rem" : "1.1rem",
              }}
            >
              {data.empty ? "—" : data.level}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p
            className={`font-semibold uppercase tracking-[0.12em] text-white/50 ${
              big ? "text-[11px]" : "text-[10px]"
            }`}
          >
            Maestria {data.empty ? "" : data.level}
          </p>
          <p
            className={`truncate font-bold text-white ${
              big ? "text-xl" : "text-lg"
            }`}
          >
            {data.championName}
          </p>
          {data.empty ? (
            <p className="mt-0.5 text-sm text-white/55">Sem pontos neste champ</p>
          ) : (
            <>
              <p
                className={`mt-0.5 tabular font-semibold text-white/90 ${
                  big ? "text-base" : "text-sm"
                }`}
              >
                {fmtPoints(data.points)}{" "}
                <span className="font-medium text-white/55">pts</span>
                {data.level < 7 && data.pointsUntilNextLevel > 0 ? (
                  <span className="font-medium text-white/45">
                    {" "}
                    · falta {fmtPoints(data.pointsUntilNextLevel)}
                  </span>
                ) : null}
              </p>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full transition-[width]"
                  style={{
                    width: `${Math.max(4, progress * 100)}%`,
                    background: accent,
                  }}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
