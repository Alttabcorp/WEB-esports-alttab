import type { AggregateResult, ChampionInsight } from "./aggregate";
import type { PoolPick } from "./contextualPool";
import { expectedLpForChampion } from "./matchLpLedger";
import {
  DEFAULT_AVG_LP_PER_LOSS,
  DEFAULT_AVG_LP_PER_WIN,
} from "./dayGoal";

/** Draft / blind / quickplay — fora do aggregate ranked. */
export const PRACTICE_NORMAL_QUEUE_IDS = new Set([400, 430, 490]);

export type PracticeCandidate = {
  championId: number;
  championName: string;
  games: number;
  wr: number;
  /** Motivo curto para a UI. */
  reason: string;
  priority: number;
  /** Normais recentes deste pick (filas 400/430/490). */
  normalGamesRecent?: number;
};

/**
 * Conta jogos em filas normais por championId (amostra já filtrada).
 */
export function countNormalGamesByChampion(
  rows: Array<{ queueId: number; championId: number; gameCreation?: number }>,
  options?: { sinceMs?: number; now?: number },
): Map<number, number> {
  const now = options?.now ?? Date.now();
  const sinceMs = options?.sinceMs ?? 21 * 24 * 60 * 60_000;
  const cutoff = now - sinceMs;
  const counts = new Map<number, number>();
  for (const row of rows) {
    if (!PRACTICE_NORMAL_QUEUE_IDS.has(row.queueId)) continue;
    if (row.gameCreation != null && row.gameCreation < cutoff) continue;
    counts.set(row.championId, (counts.get(row.championId) ?? 0) + 1);
  }
  return counts;
}

function reasonWithNormals(
  base: string,
  normalGames: number | undefined,
): string {
  if (normalGames == null) return base;
  if (normalGames === 0) {
    return `${base} · 0 normais recentes neste pick`;
  }
  return `${base} · ${normalGames} normal(is) recente(s)`;
}

/**
 * Campeões que valem masterizar em normais / outros modos
 * antes (ou no lugar) de grindar ranked.
 */
export function buildPracticeCandidates(input: {
  analysis: AggregateResult;
  pool?: PoolPick[];
  avgLpPerWin?: number;
  avgLpPerLoss?: number;
  limit?: number;
  /** Contagem de normais recentes por championId (camada practice). */
  normalGamesByChampion?: Map<number, number> | Record<number, number>;
}): PracticeCandidate[] {
  const {
    analysis,
    pool = [],
    avgLpPerWin = DEFAULT_AVG_LP_PER_WIN,
    avgLpPerLoss = DEFAULT_AVG_LP_PER_LOSS,
    limit = 4,
    normalGamesByChampion,
  } = input;

  const normalCount = (championId: number): number | undefined => {
    if (!normalGamesByChampion) return undefined;
    if (normalGamesByChampion instanceof Map) {
      return normalGamesByChampion.get(championId) ?? 0;
    }
    return normalGamesByChampion[championId] ?? 0;
  };

  const poolIds = new Set(pool.map((p) => p.championId));
  const topIds = new Set(
    analysis.topRecommendations.slice(0, 8).map((c) => c.championId),
  );

  const scored: PracticeCandidate[] = [];

  for (const champ of analysis.champions) {
    if (champ.games < 3) continue;

    const expectedLp = expectedLpForChampion({
      wr: champ.wr,
      avgLpPerWin,
      avgLpPerLoss,
    });
    const inPool = poolIds.has(champ.championId);
    const inTop = topIds.has(champ.championId);
    const stillLearning = champ.games < 25;
    const solidSample = champ.games >= 8;
    const promising = champ.wr >= 0.5 || champ.lift >= 0.02;
    const committedButSoft =
      champ.games >= 12 && champ.wr >= 0.42 && champ.wr < 0.55;
    const normals = normalCount(champ.championId);

    let reason: string | null = null;
    let priority = 0;

    if (inPool && stillLearning && expectedLp >= 0) {
      reason = reasonWithNormals(
        "Pick do pool — treinar em normais antes de forçar no ranked",
        normals,
      );
      priority =
        40 +
        expectedLp +
        champ.wr * 10 +
        (normals === 0 ? 6 : normals != null && normals < 3 ? 3 : 0);
    } else if (inTop && stillLearning && promising) {
      reason = reasonWithNormals(
        "Bom potencial com amostra ainda pequena — masterizar em normais",
        normals,
      );
      priority = 32 + champ.lift * 20 + (25 - champ.games);
    } else if (committedButSoft && (inTop || expectedLp >= -1)) {
      reason = reasonWithNormals(
        "Muitos jogos e ainda inconsistente — solidificar em normais",
        normals,
      );
      priority = 28 + champ.games / 10;
    } else if (solidSample && champ.lift >= 0.05 && stillLearning) {
      reason = reasonWithNormals(
        "Lift positivo — aprofundar mecânica em outros modos",
        normals,
      );
      priority = 24 + champ.lift * 30;
    }

    if (!reason) continue;

    scored.push({
      championId: champ.championId,
      championName: champ.championName,
      games: champ.games,
      wr: champ.wr,
      reason,
      priority,
      normalGamesRecent: normals,
    });
  }

  // Pool picks com pouquíssimos jogos (ainda não no aggregate forte)
  for (const p of pool) {
    if (scored.some((s) => s.championId === p.championId)) continue;
    if (p.games >= 3 && p.games < 20 && p.expectedLp >= 0) {
      const normals = normalCount(p.championId);
      scored.push({
        championId: p.championId,
        championName: p.championName,
        games: p.games,
        wr: p.wr,
        reason: reasonWithNormals(
          "Sugestão do momento — testar em normais antes do ranked",
          normals,
        ),
        priority: 35 + p.expectedLp + (normals === 0 ? 4 : 0),
        normalGamesRecent: normals,
      });
    } else if (p.games < 3) {
      // Pool frágil: mesmo com 0–2 ranked, sinaliza treino se há contexto de pool
      const normals = normalCount(p.championId);
      scored.push({
        championId: p.championId,
        championName: p.championName,
        games: p.games,
        wr: p.wr,
        reason: reasonWithNormals(
          "Pick do pool com amostra mínima — priorizar normais",
          normals,
        ),
        priority: 38 + (normals === 0 ? 5 : 0),
        normalGamesRecent: normals,
      });
    }
  }

  return scored.sort((a, b) => b.priority - a.priority).slice(0, limit);
}

export function practiceDecisionHint(
  candidates: PracticeCandidate[],
): { title: string; detail: string } | null {
  if (!candidates.length) return null;
  const names = candidates
    .slice(0, 3)
    .map((c) => c.championName)
    .join(", ");
  return {
    title: "Testar em normais",
    detail: `Masterizar ${names} em normais / outros modos — não só ranked.`,
  };
}

/** Texto curto para anexar em decisões stop/warn. */
export function practiceDecisionDetail(
  candidates: PracticeCandidate[],
): string | null {
  const hint = practiceDecisionHint(candidates);
  return hint ? hint.detail : null;
}

export function isPracticeCandidate(
  champion: ChampionInsight,
  candidates: PracticeCandidate[],
): boolean {
  return candidates.some((c) => c.championId === champion.championId);
}
