"use client";

import { useMemo, useState } from "react";
import type { DecisionModel } from "@/lib/alerts/decision";
import {
  toDecisionFromAlerts,
  withPracticeHint,
} from "@/lib/alerts/decision";
import { pct } from "@/lib/format";
import type { SessionEvResult } from "@/lib/stats/sessionEv";
import type { TemporalInsights } from "@/lib/stats/temporal";
import type { MatchLpInsights } from "@/lib/stats/matchLpLedger";
import type { DayLpCalendarEntry } from "@/lib/stats/lpCalendar";
import type { PracticeCandidate } from "@/lib/stats/practiceCandidates";
import { sortAlertsByPriority } from "@/lib/stats/playerRhythm";
import { LpInsightsPanel } from "./LpInsightsPanel";
import { LpCalendarGrid } from "./LpCalendarGrid";
import { PerformanceInsights } from "./PerformanceInsights";
import { PracticeNormalsPanel } from "./PracticeNormalsPanel";
import {
  ActionablePatternGrid,
  HourDowHeatmap,
  PlayerScorecardCard,
} from "./PlayerRhythmPanels";
import { Button, Panel } from "@/components/ui";

type Props = {
  temporal: TemporalInsights;
  overallWr: number;
  sessionEv?: SessionEvResult | null;
  lpInsights?: MatchLpInsights | null;
  calendar?: DayLpCalendarEntry[];
  currentPatch?: string | null;
  patchNote?: string | null;
  prepHref?: string;
  timingHref?: string;
  practiceCandidates?: PracticeCandidate[];
  ddragonVersion?: string;
  idToKey?: Record<number, string>;
  /** Abre “Histórico detalhado” (calendário / heatmap / padrões). URL `?deep=1`. */
  deepOpen?: boolean;
};

function timingDecision(
  temporal: TemporalInsights,
  sessionEv: SessionEvResult | null | undefined,
  prepHref?: string,
  timingHref?: string,
  practiceCandidates: PracticeCandidate[] = [],
): DecisionModel {
  let base: DecisionModel;
  if (sessionEv) {
    const tone =
      sessionEv.label === "stop"
        ? "stop"
        : sessionEv.label === "go"
          ? "go"
          : "warn";
    const reason = sessionEv.reasons[0];
    base = {
      id: "timing-session-ev",
      tone,
      verb: sessionEv.verb,
      detail: reason
        ? `${sessionEv.detail} · ${reason}`
        : sessionEv.detail,
      actions: [
        { label: "Abrir Coach", href: "/coach", kind: "primary" },
        {
          label: "Início",
          href: prepHref ?? "/",
          kind: "secondary",
        },
      ],
    };
  } else {
    const fromAlerts = toDecisionFromAlerts(temporal.alerts ?? [], {
      prepHref,
      timingHref,
    });
    if (fromAlerts) {
      const hasCoach = fromAlerts.actions.some((a) => a.href === "/coach");
      base = {
        ...fromAlerts,
        actions: [
          ...(hasCoach
            ? fromAlerts.actions
            : [
                {
                  label: "Abrir Coach",
                  href: "/coach",
                  kind: "primary" as const,
                },
                ...fromAlerts.actions,
              ]),
          {
            label: "Início",
            href: prepHref ?? "/",
            kind: "ghost" as const,
          },
        ].filter(
          (a, i, arr) => arr.findIndex((x) => x.label === a.label) === i,
        ),
      };
    } else if (temporal.bestPlayWindow) {
      base = {
        id: "timing-best-window",
        tone: "go",
        verb: `Melhor bloco: ${temporal.bestPlayWindow.label}`,
        detail: `${pct(temporal.bestPlayWindow.wr)} WR em ${temporal.bestPlayWindow.games} jogos nesse horário.`,
        actions: [
          { label: "Abrir Coach", href: "/coach", kind: "primary" },
          {
            label: "Início",
            href: prepHref ?? "/",
            kind: "secondary",
          },
        ],
      };
    } else {
      base = {
        id: "timing-neutral",
        tone: "info",
        verb: "Sem sinal forte agora",
        detail: "Sincronize mais partidas para horários e dias mais claros.",
        actions: [
          {
            label: "Início",
            href: prepHref ?? "/",
            kind: "primary",
          },
        ],
      };
    }
  }
  return withPracticeHint(base, practiceCandidates);
}

function StopCard({ temporal }: { temporal: TemporalInsights }) {
  const lossTrap = (temporal.afterLossStreaks ?? []).find(
    (s) => s.games >= 3 && s.lift <= -0.08,
  );
  const longSession = (temporal.bySessionLength ?? []).find(
    (s) => s.games >= 5 && s.lift <= -0.08,
  );
  const sessionDecay = (temporal.sessionIndex ?? []).find(
    (s) => s.index >= 4 && s.games >= 5 && s.lift <= -0.1,
  );

  if (lossTrap) {
    return (
      <BigCard
        title="Pare se…"
        verb={`Após ${lossTrap.afterLosses} derrotas`}
        metric={`${pct(lossTrap.wr)} WR na próxima`}
        hint={`${lossTrap.games} vezes no histórico`}
        tone="warn"
      />
    );
  }
  if (sessionDecay) {
    return (
      <BigCard
        title="Pare se…"
        verb={`${sessionDecay.index}ª+ da sessão`}
        metric={`${pct(sessionDecay.wr)} WR`}
        hint="Sessão longa costuma sangrar"
        tone="warn"
      />
    );
  }
  if (longSession) {
    return (
      <BigCard
        title="Pare se…"
        verb={longSession.label}
        metric={`${pct(longSession.wr)} WR`}
        hint="Sessão longa no histórico"
        tone="warn"
      />
    );
  }
  return (
    <BigCard
      title="Pare se…"
      verb="Tilt ou meta batida"
      metric="—"
      hint="Use a meta diária / stop-loss na Config"
      tone="neutral"
    />
  );
}

function BigCard({
  title,
  verb,
  metric,
  hint,
  tone,
}: {
  title: string;
  verb: string;
  metric: string;
  hint: string;
  tone: "go" | "warn" | "neutral";
}) {
  const border =
    tone === "go"
      ? "border-emerald-500/30 bg-emerald-500/5"
      : tone === "warn"
        ? "border-amber-500/30 bg-amber-500/5"
        : "border-[var(--border)] bg-[var(--surface)]";
  return (
    <Panel strong className={`space-y-1.5 p-3 sm:p-4 ${border}`}>
      <p className="data-label">{title}</p>
      <p className="text-base font-semibold text-[var(--foreground)] sm:text-lg">
        {verb}
      </p>
      <p className="text-2xl font-semibold tabular-nums text-[var(--alttab)] sm:text-3xl">
        {metric}
      </p>
      <p className="text-xs text-[var(--muted)] sm:text-sm">{hint}</p>
    </Panel>
  );
}

function SectionHead({
  eyebrow,
  title,
  hint,
}: {
  eyebrow: string;
  title: string;
  hint: string;
}) {
  return (
    <div className="mb-3">
      <p className="data-label">{eyebrow}</p>
      <h2 className="mt-0.5 text-lg font-semibold text-[var(--foreground)] sm:text-xl">
        {title}
      </h2>
      <p className="mt-1 text-sm text-[var(--muted)]">{hint}</p>
    </div>
  );
}

function AlertList({
  alerts,
}: {
  alerts: TemporalInsights["alerts"];
}) {
  const sorted = sortAlertsByPriority(alerts);
  if (!sorted.length) {
    return (
      <p className="text-sm text-[var(--muted)]">
        Sem avisos ativos no histórico recente.
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {sorted.map((a) => {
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
  );
}

export function TimingDecisionPanel({
  temporal,
  overallWr,
  sessionEv = null,
  lpInsights = null,
  calendar = [],
  currentPatch = null,
  patchNote = null,
  prepHref = "/",
  timingHref = "/quando",
  practiceCandidates = [],
  ddragonVersion = "",
  idToKey = {},
  deepOpen = false,
}: Props) {
  const decision = useMemo(
    () =>
      timingDecision(
        temporal,
        sessionEv,
        prepHref,
        timingHref,
        practiceCandidates,
      ),
    [temporal, sessionEv, prepHref, timingHref, practiceCandidates],
  );

  const bestHour = temporal.bestPlayWindow;
  const bestDay = temporal.bestDay;
  const alerts = temporal.alerts ?? [];
  const [historyOpen, setHistoryOpen] = useState(deepOpen);

  return (
    <div className="space-y-6">
      {/* 1. Resumo → decisão canônica vive em Hoje */}
      <section className="space-y-3">
        <SectionHead
          eyebrow="1 · Agora"
          title="Contexto para timing"
          hint="A decisão de filar fica em Hoje. Aqui: avisos e números de quando jogar."
        />
        <Panel className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="data-label">Resumo da sessão</p>
            <p className="mt-0.5 text-sm font-semibold text-[var(--foreground)]">
              {decision.verb}
            </p>
            <p className="mt-0.5 line-clamp-2 text-xs text-[var(--muted-strong)]">
              {decision.detail}
            </p>
          </div>
          <Button href={prepHref} size="sm">
            Início
          </Button>
        </Panel>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-[var(--foreground)]">
            Avisos
          </p>
          <AlertList alerts={alerts} />
        </div>
        {practiceCandidates.length > 0 && ddragonVersion ? (
          <PracticeNormalsPanel
            candidates={practiceCandidates}
            ddragonVersion={ddragonVersion}
            idToKey={idToKey}
            compact
          />
        ) : null}
      </section>

      {/* 2. Leitura rápida — tendência PDL + âncoras */}
      <section className="space-y-4">
        <SectionHead
          eyebrow="2 · Tendência"
          title="PDL e âncoras (7 dias)"
          hint="Tendência via snapshots — PDL do dia está no placar de Hoje (após sync)."
        />
        <PlayerScorecardCard
          temporal={temporal}
          calendar={calendar}
          days={7}
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <BigCard
            title="Melhor horário"
            verb={bestHour ? bestHour.label : "Ainda sem bloco"}
            metric={bestHour ? pct(bestHour.wr) : "—"}
            hint={
              bestHour
                ? `${bestHour.games} jogos nesse horário`
                : "Precisa de mais partidas por hora"
            }
            tone={bestHour ? "go" : "neutral"}
          />
          <BigCard
            title="Melhor dia"
            verb={bestDay ? bestDay.label : "Ainda sem dia"}
            metric={bestDay ? pct(bestDay.wr) : "—"}
            hint={
              bestDay
                ? `${bestDay.games} jogos nesse dia`
                : "Precisa de mais partidas por dia"
            }
            tone={bestDay ? "go" : "neutral"}
          />
          <StopCard temporal={temporal} />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-[var(--foreground)]">
            Padrões acionáveis
          </p>
          <ActionablePatternGrid temporal={temporal} />
        </div>
      </section>

      {/* Exploração sob demanda */}
      <details
        open={historyOpen}
        onToggle={(e) => setHistoryOpen(e.currentTarget.open)}
        className="group rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] open:shadow-[var(--shadow-sm)]"
      >
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-[var(--foreground)] marker:content-none [&::-webkit-details-marker]:hidden">
          <span className="flex items-center justify-between gap-2">
            Histórico detalhado
            <span className="text-xs font-normal text-[var(--muted)] group-open:hidden">
              calendário · heatmap · padrões
            </span>
          </span>
        </summary>
        <div className="space-y-8 border-t border-[var(--border)] px-3 pb-4 pt-4 sm:px-4">
          <section>
            <SectionHead
              eyebrow="3 · Seu ritmo"
              title="PDL no histórico"
              hint="Calendário dos últimos 28 dias e onde você ganha ou perde PDL."
            />
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
              <div className="min-w-0">
                {calendar.length > 0 ? (
                  <LpCalendarGrid calendar={calendar} />
                ) : (
                  <Panel className="p-3 text-sm text-[var(--muted)]">
                    Sem snapshots de elo ainda — sincronize ranked para montar o
                    calendário.
                  </Panel>
                )}
              </div>
              <div className="min-w-0">
                {lpInsights ? (
                  <LpInsightsPanel
                    insights={lpInsights}
                    currentPatch={currentPatch}
                    patchNote={patchNote}
                    simpleLabels
                    hideCalendar
                    barsOnly
                  />
                ) : (
                  <Panel className="p-3 text-sm text-[var(--muted)]">
                    Sem ledger de PDL ainda.
                  </Panel>
                )}
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <SectionHead
              eyebrow="4 · Mapa"
              title="Dia × horário"
              hint="Onde o histórico costuma render acima ou abaixo da média."
            />
            <Panel className="p-3 sm:p-4">
              <HourDowHeatmap temporal={temporal} />
            </Panel>
          </section>

          <section className="space-y-3">
            <SectionHead
              eyebrow="5 · Detalhe"
              title="Padrões completos"
              hint="Análise temporal completa do histórico."
            />
            <PerformanceInsights
              temporal={temporal}
              overallWr={overallWr}
              embedded
            />
          </section>
        </div>
      </details>
    </div>
  );
}
