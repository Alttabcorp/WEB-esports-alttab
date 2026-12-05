"use client";

import Image from "next/image";
import { championIconUrl } from "@/lib/ddragon";
import type { OverlayRecap, RecapMetric } from "@/lib/live/recap";

const METRIC_LABEL: Record<RecapMetric, string> = {
  kda: "KDA",
  csPerMin: "Farm",
  dmgPerMin: "Dano",
  kp: "Participação",
};

const fmt1 = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

function fmtDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

type Props = {
  data: OverlayRecap;
  ddragonVersion: string;
  size?: "overlay" | "preview";
};

/** Resumo da última partida — overlay OBS, painel rotativo e prévia na Live. */
export function ObsRecapFace({ data, ddragonVersion, size = "overlay" }: Props) {
  const big = size === "overlay";
  const accent = data.win ? "#34d399" : "#fb7185";
  const lp =
    data.lpDelta == null
      ? null
      : `${data.lpEstimated ? "≈ " : ""}${data.lpDelta > 0 ? "+" : ""}${data.lpDelta} PdL`;

  return (
    <div
      className={`obs-score obs-score-widget relative inline-flex items-stretch overflow-hidden ${
        big ? "min-w-[28rem]" : "min-w-[22rem]"
      }`}
      style={{
        background: "linear-gradient(135deg, rgba(12,16,22,0.9) 0%, rgba(18,24,32,0.8) 100%)",
        boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08), 0 8px 28px rgba(0,0,0,0.35)",
        borderRadius: "0.65rem",
      }}
    >
      <div
        aria-hidden
        className="w-1.5 shrink-0 self-stretch"
        style={{ background: `linear-gradient(180deg, ${accent} 0%, ${accent}99 100%)` }}
      />
      <div className={`flex flex-1 items-center gap-3 ${big ? "px-3.5 py-3" : "px-3 py-2.5"}`}>
        <Image
          src={championIconUrl(ddragonVersion, data.championKey)}
          alt=""
          width={big ? 64 : 52}
          height={big ? 64 : 52}
          className="shrink-0 rounded-[0.45rem] ring-1 ring-white/20"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p
              className={`font-bold uppercase tracking-[0.12em] ${big ? "text-sm" : "text-xs"}`}
              style={{ color: accent }}
            >
              {data.win ? "Vitória" : "Derrota"}
              <span className="ml-2 font-semibold normal-case tracking-normal text-white/55">
                {data.championName} · {fmtDuration(data.durationSec)}
              </span>
            </p>
            {lp ? (
              <p
                className={`tabular font-bold ${big ? "text-lg" : "text-base"}`}
                style={{ color: accent }}
              >
                {lp}
              </p>
            ) : null}
          </div>
          <p className={`mt-0.5 tabular font-bold text-white ${big ? "text-2xl" : "text-xl"}`}>
            {data.kills}/{data.deaths}/{data.assists}
            <span className={`ml-3 font-medium text-white/65 ${big ? "text-sm" : "text-xs"}`}>
              {fmt1(data.csPerMin)} farm/min · {Math.round(data.dmgPerMin)} dano/min
              {data.kp != null ? ` · ${data.kp}% part.` : ""}
            </span>
          </p>
          {data.highlights.length ? (
            <p className={`mt-1 text-white/70 ${big ? "text-xs" : "text-[10px]"}`}>
              {data.highlights
                .map(
                  (h) =>
                    `${METRIC_LABEL[h.metric]} ${Math.round(Math.abs(h.delta) * 100)}% ${
                      h.delta > 0 ? "acima" : "abaixo"
                    }`,
                )
                .join(" · ")}{" "}
              <span className="text-white/45">
                da média de {data.championName} ({data.baselineGames} partidas)
              </span>
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
