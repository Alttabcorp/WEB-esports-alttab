"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import type { BuildInsight } from "@/lib/stats/aggregate";
import { ConfidenceBadge } from "./ConfidenceBadge";
import { pct } from "@/lib/format";
import { itemIconUrl } from "@/lib/ddragon";

type SortMode = "wr" | "dpm";

type Props = {
  builds: BuildInsight[];
  championName: string;
  ddragonVersion: string;
  large?: boolean;
  defaultSort?: SortMode;
};

const MIN_GAMES_DPM = 3;

function damagePerMin(build: BuildInsight): number | null {
  if (!build.games || !build.durationSec) return null;
  const mins = build.durationSec / 60;
  if (mins < 1) return null;
  return build.avgDamage / (mins / build.games);
}

/** Ordena por DPM; amostra fraca vai para o fim; empate → Wilson. */
export function sortBuildsByDpm(builds: BuildInsight[]): BuildInsight[] {
  return [...builds].sort((a, b) => {
    const aOk = a.games >= MIN_GAMES_DPM;
    const bOk = b.games >= MIN_GAMES_DPM;
    if (aOk !== bOk) return aOk ? -1 : 1;
    const dpmA = damagePerMin(a) ?? -1;
    const dpmB = damagePerMin(b) ?? -1;
    if (dpmB !== dpmA) return dpmB - dpmA;
    return b.wilsonLower - a.wilsonLower;
  });
}

export function BuildLeaderboard({
  builds,
  championName,
  ddragonVersion,
  large = false,
  defaultSort = "wr",
}: Props) {
  const [sort, setSort] = useState<SortMode>(defaultSort);

  const ordered = useMemo(() => {
    if (sort === "dpm") return sortBuildsByDpm(builds);
    return builds;
  }, [builds, sort]);

  if (builds.length === 0) {
    return (
      <p className="text-sm text-[var(--muted)]">
        Sem builds recorrentes suficientes para {championName}.
      </p>
    );
  }

  const icon = large ? 44 : 36;
  const maxDmgFp = builds.reduce(
    (best, b) => (b.avgDamage > best.avgDamage ? b : best),
    builds[0],
  ).fingerprint;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-[var(--muted)]">
          {sort === "wr"
            ? "Ordenado por WR estável · dano e DPM na linha"
            : `Ordenado por DPM (≥${MIN_GAMES_DPM}j) · empate por WR`}
        </p>
        <div
          className="inline-flex rounded-[var(--radius)] bg-[var(--surface-2)] p-0.5 text-[11px] ring-1 ring-[var(--border)]"
          role="group"
          aria-label="Ordenar builds"
        >
          <button
            type="button"
            className={`rounded-[calc(var(--radius)-2px)] px-2 py-1 font-medium ${
              sort === "wr"
                ? "bg-[var(--surface)] text-[var(--foreground)] shadow-sm"
                : "text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
            onClick={() => setSort("wr")}
          >
            WR
          </button>
          <button
            type="button"
            className={`rounded-[calc(var(--radius)-2px)] px-2 py-1 font-medium ${
              sort === "dpm"
                ? "bg-[var(--surface)] text-[var(--foreground)] shadow-sm"
                : "text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
            onClick={() => setSort("dpm")}
          >
            DPM
          </button>
        </div>
      </div>
      <ul className="space-y-3">
        {ordered.map((build, buildIdx) => {
          const dpm = damagePerMin(build);
          const isMaxDmg = build.fingerprint === maxDmgFp;
          return (
            <li
              key={build.fingerprint}
              className={`rounded-xl border p-3 sm:p-4 ${
                isMaxDmg
                  ? "border-[var(--alttab)]/35 bg-[var(--alttab)]/8"
                  : "border-[var(--border)] bg-[var(--surface-2)]"
              }`}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-[var(--muted-strong)]">
                  {buildIdx === 0
                    ? sort === "dpm"
                      ? "Principal (DPM) · "
                      : "Principal (WR) · "
                    : ""}
                  {pct(build.wr)} WR · {build.games} jogos
                  {isMaxDmg ? (
                    <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--alttab)]">
                      Maior dano
                    </span>
                  ) : null}
                </p>
                <ConfidenceBadge level={build.confidence} />
              </div>
              <p className="mb-2 text-xs tabular-nums text-[var(--muted)]">
                {Math.round(build.avgDamage).toLocaleString("pt-BR")} dano/jogo
                {dpm != null
                  ? ` · ${Math.round(dpm).toLocaleString("pt-BR")} DPM`
                  : ""}
              </p>
              <div className="flex flex-wrap gap-2">
                {build.items.map((itemId, idx) => (
                  <div
                    key={`${build.fingerprint}-${itemId}-${idx}`}
                    className="relative"
                  >
                    <Image
                      src={itemIconUrl(ddragonVersion, itemId)}
                      alt={`Item ${itemId}`}
                      width={icon}
                      height={icon}
                      className="rounded-md ring-1 ring-[var(--border)]"
                    />
                    {large ? (
                      <span className="absolute -left-1 -top-1 flex h-4 w-4 items-center justify-center rounded bg-[var(--foreground)] text-[9px] font-bold text-white">
                        {idx + 1}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
