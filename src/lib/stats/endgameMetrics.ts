import type { MatchDto } from "@/lib/riot/types";
import { extractMatchChallengeMetrics } from "@/lib/stats/matchChallenges";

export type ChampEndgameBaseline = {
  championId: number;
  championName: string;
  games: number;
  avgCsPerMin: number;
  avgGoldPerMin: number;
  /** WR quando CS/min abaixo da média do champ. */
  wrWhenBehindCs: number | null;
  behindCsGames: number;
  /** Média de visão (score) — do payload. */
  avgVisionScore: number | null;
  /** WR em jogos com KP &lt; 45% (amostra ≥3). */
  wrWhenLowKp: number | null;
  lowKpGames: number;
};

/**
 * Baselines de fim de jogo: CS/gold/min + KP/visão do Match-V5 (sem timeline).
 */
export function buildEndgameBaselines(
  matches: MatchDto[],
  puuid: string,
): ChampEndgameBaseline[] {
  type Acc = {
    name: string;
    games: number;
    csPerMin: number[];
    goldPerMin: number[];
    vision: number[];
    lowKp: { win: boolean }[];
  };
  const map = new Map<number, Acc>();

  for (const match of matches) {
    const me = match.info.participants.find((p) => p.puuid === puuid);
    if (!me) continue;
    const mins = Math.max(1, match.info.gameDuration / 60);
    const cs =
      (me.totalMinionsKilled ?? 0) + (me.neutralMinionsKilled ?? 0);
    const gold = me.goldEarned ?? 0;
    if (!map.has(me.championId)) {
      map.set(me.championId, {
        name: me.championName,
        games: 0,
        csPerMin: [],
        goldPerMin: [],
        vision: [],
        lowKp: [],
      });
    }
    const a = map.get(me.championId)!;
    a.games += 1;
    a.csPerMin.push(cs / mins);
    a.goldPerMin.push(gold / mins);
    a.vision.push(me.visionScore ?? 0);

    const ch = extractMatchChallengeMetrics(match, puuid);
    if (ch?.killParticipationPct != null && ch.killParticipationPct < 45) {
      a.lowKp.push({ win: me.win });
    }
  }

  const out: ChampEndgameBaseline[] = [];
  for (const [championId, a] of map) {
    if (a.games < 5) continue;
    const avgCs =
      a.csPerMin.reduce((s, v) => s + v, 0) / a.csPerMin.length;
    const avgGold =
      a.goldPerMin.reduce((s, v) => s + v, 0) / a.goldPerMin.length;
    const avgVision =
      a.vision.reduce((s, v) => s + v, 0) / a.vision.length;

    const behindWins: boolean[] = [];
    for (const match of matches) {
      const me = match.info.participants.find((p) => p.puuid === puuid);
      if (!me || me.championId !== championId) continue;
      const mins = Math.max(1, match.info.gameDuration / 60);
      const cs =
        (me.totalMinionsKilled ?? 0) + (me.neutralMinionsKilled ?? 0);
      if (cs / mins < avgCs * 0.9) {
        behindWins.push(me.win);
      }
    }

    out.push({
      championId,
      championName: a.name,
      games: a.games,
      avgCsPerMin: Math.round(avgCs * 10) / 10,
      avgGoldPerMin: Math.round(avgGold),
      wrWhenBehindCs:
        behindWins.length >= 3
          ? behindWins.filter(Boolean).length / behindWins.length
          : null,
      behindCsGames: behindWins.length,
      avgVisionScore: Math.round(avgVision * 10) / 10,
      wrWhenLowKp:
        a.lowKp.length >= 3
          ? a.lowKp.filter((x) => x.win).length / a.lowKp.length
          : null,
      lowKpGames: a.lowKp.length,
    });
  }

  return out.sort((a, b) => b.games - a.games).slice(0, 10);
}
