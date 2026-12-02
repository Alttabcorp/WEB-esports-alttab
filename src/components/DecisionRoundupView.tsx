"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import type { AggregateResult } from "@/lib/stats/aggregate";
import type { RuneCatalog } from "@/lib/ddragon";
import { championIconUrl, profileIconUrl } from "@/lib/ddragon";
import {
  groupPoolByRole,
  type PoolPick,
} from "@/lib/stats/contextualPool";
import type { DayGoalProgress } from "@/lib/stats/dayGoal";
import { buildDecisionComments } from "@/lib/stats/decisionComments";
import type { DayLpSummary } from "@/lib/stats/lpLedger";
import { QUEUE_LABEL, FLEX_QUEUE, SOLO_QUEUE } from "@/lib/stats/lpLedger";
import type { PracticeCandidate } from "@/lib/stats/practiceCandidates";
import type { SessionEvResult } from "@/lib/stats/sessionEv";
import { ROLE_LABELS, type RoleKey } from "@/lib/stats/roles";
import { pct } from "@/lib/format";
import { sortAlertsByPriority } from "@/lib/stats/playerRhythm";
import { DayGoalCard } from "./DayGoalCard";
import { PracticeNormalsPanel } from "./PracticeNormalsPanel";
import { QueueTrackSwitch } from "./QueueTrackSwitch";
import { StatsDecisionComments } from "./StatsDecisionComments";
import { StaleLpHint } from "./StaleLpHint";
import { TodayPoolPanel } from "./TodayPoolPanel";
import { Button, Panel } from "@/components/ui";

type Props = {
  gameName: string;
  tagLine: string;
  platform: string;
  profileIconId: number | null;
  analysis: AggregateResult;
  ddragonVersion: string;
  idToKey: Record<number, string>;
  runeCatalog: RuneCatalog;
  dayLpSolo: DayLpSummary | null;
  dayLpFlex: DayLpSummary | null;
  trackQueue: string;
  todayPool: PoolPick[];
  preferredRole: RoleKey;
  dayGoal: DayGoalProgress | null;
  sessionEv: SessionEvResult | null;
  practiceCandidates: PracticeCandidate[];
  alertCount?: number;
  matchCount?: number;
};

function MiniLp({
  summary,
  emphasize,
}: {
  summary: DayLpSummary | null;
  emphasize?: boolean;
}) {
  if (!summary) {
    return (
      <div className="rounded-[var(--radius)] bg-[var(--surface-2)] px-2.5 py-2">
        <p className="data-label">—</p>
        <p className="text-sm text-[var(--muted)]">Sem dados</p>
      </div>
    );
  }
  const label = QUEUE_LABEL[summary.queueType] ?? summary.queueType;
  const delta = summary.lpDelta;
  const deltaLabel =
    delta == null ? "—" : delta > 0 ? `+${delta}` : String(delta);
  const deltaColor =
    delta == null
      ? "text-[var(--foreground)]"
      : delta > 0
        ? "text-[var(--success)]"
        : delta < 0
          ? "text-[var(--danger)]"
          : "text-[var(--foreground)]";
  const stale = summary.snapshotStale;

  return (
    <div
      className={`rounded-[var(--radius)] px-2.5 py-2 ${
        emphasize
          ? "bg-[var(--alttab)]/8 ring-1 ring-[var(--alttab)]/25"
          : "bg-[var(--surface-2)]"
      }`}
      title={
        stale
          ? "Elo desatualizado — sincronize em Config"
          : "Δ medido entre snapshots de elo"
      }
    >
      <p className="data-label">{label}</p>
      <p className={`mt-0.5 text-xl font-bold tabular-nums ${deltaColor}`}>
        {deltaLabel}
        <span className="ml-1 text-[10px] font-medium text-[var(--muted)]">
          {stale && delta == null ? "PDL?" : "PDL"}
        </span>
      </p>
      <p className="mt-0.5 text-[11px] text-[var(--muted)]">
        {summary.winsToday}W {summary.lossesToday}L
        <StaleLpHint stale={stale} />
      </p>
    </div>
  );
}

function pickRankedRecommendation(
  pool: PoolPick[],
  preferredRole: RoleKey,
): PoolPick | null {
  if (!pool.length) return null;
  const byLane = groupPoolByRole(pool, preferredRole);
  const preferred = byLane.find((l) => l.role === preferredRole)?.picks[0];
  return preferred ?? pool[0] ?? null;
}

export function DecisionRoundupView({
  gameName,
  tagLine,
  platform,
  profileIconId,
  analysis,
  ddragonVersion,
  idToKey,
  runeCatalog,
  dayLpSolo,
  dayLpFlex,
  trackQueue,
  todayPool,
  preferredRole,
  dayGoal,
  sessionEv,
  practiceCandidates,
  alertCount = 0,
  matchCount = 50,
}: Props) {
  const [poolFeaturedId, setPoolFeaturedId] = useState<number | null>(
    todayPool[0]?.championId ?? null,
  );

  const rankedPick = useMemo(
    () => pickRankedRecommendation(todayPool, preferredRole),
    [todayPool, preferredRole],
  );

  const poolTop = useMemo(() => {
    const seen = new Set<number>();
    const out: PoolPick[] = [];
    if (rankedPick) {
      out.push(rankedPick);
      seen.add(rankedPick.championId);
    }
    for (const p of todayPool) {
      if (seen.has(p.championId)) continue;
      out.push(p);
      seen.add(p.championId);
      if (out.length >= 3) break;
    }
    return out;
  }, [todayPool, rankedPick]);

  const comments = useMemo(
    () =>
      buildDecisionComments({
        sessionEv,
        dayGoal,
        dayLpSolo,
        dayLpFlex,
        trackQueue,
        todayPool,
        analysis,
        practiceCandidates,
      }),
    [
      sessionEv,
      dayGoal,
      dayLpSolo,
      dayLpFlex,
      trackQueue,
      todayPool,
      analysis,
      practiceCandidates,
    ],
  );

  const activeSolo =
    trackQueue === "solo" ||
    (trackQueue !== "flex" &&
      (dayLpSolo?.gamesToday ?? 0) >= (dayLpFlex?.gamesToday ?? 0));

  const bestWindow = analysis.temporal?.bestPlayWindow ?? null;
  const bestDay = analysis.temporal?.bestDay ?? null;
  const allAlerts = sortAlertsByPriority(analysis.temporal?.alerts ?? []);
  const topAlerts = allAlerts.slice(0, 2);
  const moreAlertCount = Math.max(0, allAlerts.length - topAlerts.length);
  const anyStale =
    Boolean(dayLpSolo?.snapshotStale) || Boolean(dayLpFlex?.snapshotStale);

  const primaryIsCoach =
    sessionEv?.label !== "stop" && sessionEv?.label !== "caution";

  return (
    <div className="space-y-5 pb-8">
      {/* 1. Identidade + fila */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Image
            src={profileIconUrl(ddragonVersion, profileIconId ?? 29)}
            alt=""
            width={44}
            height={44}
            className="rounded-[var(--radius)] ring-1 ring-[var(--border)]"
            priority
          />
          <div className="min-w-0">
            <h1 className="truncate text-pretty text-xl font-semibold text-[var(--foreground)] sm:text-2xl">
              {gameName}
              <span className="font-medium text-[var(--alttab)]">#{tagLine}</span>
            </h1>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {platform.toUpperCase()} ·{" "}
              {ROLE_LABELS[preferredRole] ?? preferredRole}
            </p>
          </div>
        </div>
        <QueueTrackSwitch current={trackQueue} />
      </div>

      {/* 2. Decisão + CTA Coach */}
      <Panel
        strong
        className={`space-y-3 px-4 py-4 ${
          sessionEv?.label === "stop"
            ? "border-[var(--danger)]/30 bg-[var(--danger)]/10"
            : sessionEv?.label === "go"
              ? "border-[var(--success)]/30 bg-[var(--success)]/10"
              : sessionEv?.label === "caution"
                ? "border-[var(--warn)]/30 bg-[var(--warn)]/10"
                : ""
        }`}
      >
        <div>
          <p className="data-label">Fila agora</p>
          <p className="mt-1 text-pretty text-2xl font-semibold text-[var(--foreground)]">
            {sessionEv?.verb ?? "Sem sinal ainda"}
          </p>
          <p className="mt-1 max-w-prose text-sm text-[var(--muted-strong)]">
            {sessionEv
              ? [sessionEv.detail, ...sessionEv.reasons.slice(0, 2)]
                  .filter(Boolean)
                  .join(" · ")
              : "Sincronize o histórico em Config se estiver vazio."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button href="/coach">
            {primaryIsCoach ? "Abrir Coach" : "Ir mesmo assim (Coach)"}
          </Button>
          {!primaryIsCoach ? (
            <Button href="/quando" variant="secondary">
              Ver padrões
            </Button>
          ) : null}
          {anyStale ? (
            <Button href="/config" variant="ghost">
              Sync
            </Button>
          ) : (
            <Button href="/config" variant="ghost">
              Config
            </Button>
          )}
        </div>
      </Panel>

      {practiceCandidates.length > 0 ? (
        <PracticeNormalsPanel
          candidates={practiceCandidates}
          ddragonVersion={ddragonVersion}
          idToKey={idToKey}
          compact
        />
      ) : null}

      {/* 3. Alertas (máx. 2) */}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">
            Recomendação
          </h2>
          <Button href="/quando" variant="ghost" size="sm">
            {moreAlertCount > 0
              ? `+${moreAlertCount} padrões`
              : "Ver padrões"}
          </Button>
        </div>
        {topAlerts.length ? (
          <ul className="space-y-2">
            {topAlerts.map((a) => {
              const tone =
                a.severity === "warn"
                  ? "border-[var(--warn)]/30 bg-[var(--warn)]/8"
                  : a.severity === "good"
                    ? "border-[var(--success)]/30 bg-[var(--success)]/8"
                    : "border-[var(--border)] bg-[var(--surface-2)]";
              return (
                <li
                  key={a.id}
                  className={`rounded-[var(--radius)] border px-3 py-2.5 ${tone}`}
                >
                  <p className="text-sm font-semibold text-[var(--foreground)]">
                    {a.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--muted-strong)]">
                    {a.detail}
                  </p>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-[var(--muted)]">
            Sem alerta forte agora
            {alertCount > 0 ? ` · ${alertCount} no histórico` : ""}.
          </p>
        )}
      </section>

      {/* 4. Três cards: pool · horário · PDL */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Panel strong className="flex flex-col gap-2 p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="data-label">Minha pool</p>
            <Link
              href="/analise?tab=ranking"
              className="text-[11px] font-medium text-[var(--alttab)] hover:underline"
              prefetch={false}
            >
              Campeões
            </Link>
          </div>
          {poolTop.length ? (
            <ul className="space-y-2">
              {poolTop.map((p) => (
                <li key={p.championId} className="flex items-center gap-2">
                  <Image
                    src={championIconUrl(
                      ddragonVersion,
                      idToKey[p.championId] ?? p.championName,
                    )}
                    alt=""
                    width={32}
                    height={32}
                    className="rounded-[var(--radius)] ring-1 ring-[var(--border)]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[var(--foreground)]">
                      {p.championName}
                    </p>
                    <p className="text-[11px] tabular-nums text-[var(--muted)]">
                      {ROLE_LABELS[p.role] ?? p.role} · {pct(p.wr)} · {p.games}j
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[var(--muted)]">
              Sem pool ainda — sync em Config.
            </p>
          )}
          <Button href="/coach" size="sm" className="mt-auto w-full">
            Coach
          </Button>
        </Panel>

        <Panel strong className="flex flex-col gap-2 p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="data-label">Horário / dia</p>
            <Link
              href="/quando"
              className="text-[11px] font-medium text-[var(--alttab)] hover:underline"
              prefetch={false}
            >
              Padrões
            </Link>
          </div>
          <div>
            <p className="text-xs text-[var(--muted)]">Melhor bloco</p>
            <p className="text-lg font-semibold text-[var(--foreground)]">
              {bestWindow?.label ?? "Ainda sem bloco"}
            </p>
            <p className="text-xs text-[var(--muted)]">
              {bestWindow
                ? `${pct(bestWindow.wr)} WR · ${bestWindow.games}j`
                : "Precisa de mais partidas"}
            </p>
          </div>
          <div className="mt-auto border-t border-[var(--border)] pt-2">
            <p className="text-xs text-[var(--muted)]">Melhor dia</p>
            <p className="text-sm font-semibold text-[var(--foreground)]">
              {bestDay?.label ?? "—"}
              {bestDay ? (
                <span className="ml-1 font-normal text-[var(--muted)]">
                  · {pct(bestDay.wr)}
                </span>
              ) : null}
            </p>
          </div>
        </Panel>

        <Panel strong className="flex flex-col gap-2 p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="data-label">PDL / meta</p>
            {anyStale ? (
              <Link
                href="/config"
                className="text-[11px] font-medium text-[var(--warn)] hover:underline"
                prefetch={false}
              >
                Sync
              </Link>
            ) : (
              <span className="text-[11px] text-[var(--muted)]">Solo · Flex</span>
            )}
          </div>
          {dayGoal ? (
            <DayGoalCard goal={dayGoal} compact className="pb-1" />
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <MiniLp
              summary={dayLpSolo}
              emphasize={
                trackQueue === "solo" ||
                (trackQueue !== "flex" &&
                  (dayLpSolo?.queueType === SOLO_QUEUE || activeSolo))
              }
            />
            <MiniLp
              summary={dayLpFlex}
              emphasize={
                trackQueue === "flex" ||
                (trackQueue !== "solo" &&
                  dayLpFlex?.queueType === FLEX_QUEUE &&
                  !activeSolo)
              }
            />
          </div>
          <StaleLpHint stale={anyStale} variant="banner" />
        </Panel>
      </div>

      {/* Detalhe sob demanda */}
      <details className="group rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] open:shadow-[var(--shadow-sm)]">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-[var(--foreground)] marker:content-none [&::-webkit-details-marker]:hidden">
          <span className="flex items-center justify-between gap-2">
            Motivos, pool completa e treino
            <span className="text-xs font-normal text-[var(--muted)] group-open:hidden">
              expandir
            </span>
          </span>
        </summary>
        <div className="space-y-5 border-t border-[var(--border)] px-3 pb-4 pt-3 sm:px-4">
          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              Por que essa decisão
            </h2>
            <StatsDecisionComments
              daily={comments.daily}
              general={comments.general}
            />
          </section>

          <TodayPoolPanel
            picks={todayPool}
            champions={analysis.champions}
            ddragonVersion={ddragonVersion}
            idToKey={idToKey}
            runeCatalog={runeCatalog}
            preferredRole={preferredRole}
            featuredId={poolFeaturedId}
            onFeature={setPoolFeaturedId}
            champHref="/analise?tab=ranking"
            rankingHref="/analise?tab=ranking"
            statsHref="/analise?tab=ranking"
            coachHref="/coach"
          />
          <PracticeNormalsPanel
            candidates={practiceCandidates}
            ddragonVersion={ddragonVersion}
            idToKey={idToKey}
          />
          {practiceCandidates.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">
              Nenhum champ marcado para treino em normais agora.
            </p>
          ) : null}
        </div>
      </details>

      <p className="text-center text-[11px] text-[var(--muted)]">
        Amostra {analysis.analyzedGames}j no banco · bootstrap {matchCount} ·
        sync recentes em Config
      </p>
    </div>
  );
}
