import type { MatchHistoryRow } from "@/lib/db/persist";

/** Partidas anteriores no campeão para comparar com a média sem mentir. */
export const MIN_RECAP_BASELINE = 10;
/** Diferença mínima para virar destaque. */
const HIGHLIGHT_DELTA = 0.15;

export type RecapMetric = "kda" | "csPerMin" | "dmgPerMin" | "kp";

export type OverlayRecap = {
  matchId: string;
  win: boolean;
  championId: number;
  championKey: string;
  championName: string;
  durationSec: number;
  kills: number;
  deaths: number;
  assists: number;
  csPerMin: number;
  dmgPerMin: number;
  kp: number | null;
  lpDelta: number | null;
  lpEstimated: boolean;
  /** Partidas anteriores no campeão usadas na média (0 se abaixo do mínimo). */
  baselineGames: number;
  highlights: { metric: RecapMetric; delta: number }[];
};

type Row = Pick<
  MatchHistoryRow,
  | "matchId"
  | "win"
  | "championId"
  | "championName"
  | "gameDuration"
  | "kills"
  | "deaths"
  | "assists"
  | "cs"
  | "damageToChamps"
  | "killParticipation"
  | "lpDelta"
  | "lpDeltaSource"
>;

function metrics(r: Row): Record<RecapMetric, number | null> {
  const min = Math.max(1, r.gameDuration / 60);
  return {
    kda: (r.kills + r.assists) / Math.max(1, r.deaths),
    csPerMin: r.cs / min,
    dmgPerMin: r.damageToChamps / min,
    kp: r.killParticipation,
  };
}

export function buildRecap(
  target: Row,
  history: Row[],
  display: { championKey: string; championName: string },
): OverlayRecap {
  const m = metrics(target);
  const baseline = history.filter(
    (r) => r.matchId !== target.matchId && r.championId === target.championId,
  );
  const highlights: OverlayRecap["highlights"] = [];
  if (baseline.length >= MIN_RECAP_BASELINE) {
    for (const metric of ["dmgPerMin", "csPerMin", "kda", "kp"] as RecapMetric[]) {
      const mine = m[metric];
      const vals = baseline.map((r) => metrics(r)[metric]).filter((v): v is number => v != null);
      if (mine == null || vals.length < MIN_RECAP_BASELINE) continue;
      const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
      if (avg <= 0) continue;
      const delta = mine / avg - 1;
      if (Math.abs(delta) >= HIGHLIGHT_DELTA) highlights.push({ metric, delta });
    }
    highlights.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  }
  return {
    matchId: target.matchId,
    win: target.win,
    championId: target.championId,
    championKey: display.championKey,
    championName: display.championName,
    durationSec: target.gameDuration,
    kills: target.kills,
    deaths: target.deaths,
    assists: target.assists,
    csPerMin: m.csPerMin ?? 0,
    dmgPerMin: m.dmgPerMin ?? 0,
    kp: target.killParticipation,
    lpDelta: target.lpDelta,
    lpEstimated: target.lpDeltaSource === "estimate",
    baselineGames: baseline.length >= MIN_RECAP_BASELINE ? baseline.length : 0,
    highlights: highlights.slice(0, 2),
  };
}

/** A partida da ponte: gameCreation vem antes do relógio zerar (lobby + loading). */
export function matchesSeenGame(gameCreation: number, startedAt: number): boolean {
  return gameCreation >= startedAt - 8 * 60_000 && gameCreation <= startedAt + 60_000;
}
