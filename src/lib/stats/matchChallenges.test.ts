import { describe, expect, it } from "vitest";
import type { MatchDto } from "@/lib/riot/types";
import {
  buildMatchChallengeSignals,
  extractMatchChallengeMetrics,
  primaryChallengeReason,
} from "./matchChallenges";

function participant(
  partial: Partial<MatchDto["info"]["participants"][0]> & {
    puuid: string;
    teamId: number;
  },
): MatchDto["info"]["participants"][0] {
  return {
    championId: 1,
    championName: "Ahri",
    win: false,
    kills: 2,
    deaths: 5,
    assists: 1,
    totalMinionsKilled: 120,
    neutralMinionsKilled: 10,
    visionScore: 8,
    totalDamageDealtToChampions: 8000,
    item0: 0,
    item1: 0,
    item2: 0,
    item3: 0,
    item4: 0,
    item5: 0,
    item6: 0,
    teamPosition: "MIDDLE",
    individualPosition: "MIDDLE",
    lane: "MIDDLE",
    role: "SOLO",
    champLevel: 12,
    goldEarned: 9000,
    timePlayed: 1800,
    ...partial,
  };
}

function matchWith(me: MatchDto["info"]["participants"][0]): MatchDto {
  const allies = [1, 2, 3, 4].map((i) =>
    participant({
      puuid: `ally${i}`,
      teamId: 100,
      championName: `Ally${i}`,
      kills: i === 1 ? 8 : 2,
      visionScore: 20 + i * 5,
      totalDamageDealtToChampions: i === 1 ? 25000 : 12000,
      win: me.win,
    }),
  );
  const enemies = [1, 2, 3, 4, 5].map((i) =>
    participant({
      puuid: `e${i}`,
      teamId: 200,
      win: !me.win,
      visionScore: 20,
      totalDamageDealtToChampions: 15000,
    }),
  );
  return {
    metadata: { matchId: "BR1_1", participants: [] },
    info: {
      gameCreation: Date.now(),
      gameDuration: 1800,
      gameMode: "CLASSIC",
      gameType: "MATCHED_GAME",
      queueId: 420,
      mapId: 11,
      participants: [me, ...allies, ...enemies],
    },
  };
}

describe("extractMatchChallengeMetrics", () => {
  it("calcula KP e dmg share vs time", () => {
    const me = participant({
      puuid: "me",
      teamId: 100,
      kills: 1,
      assists: 1,
      deaths: 6,
      visionScore: 5,
      totalDamageDealtToChampions: 5000,
      challenges: {
        killParticipation: 0.2,
        turretPlatesTaken: 0,
        controlWardsPlaced: 0,
        soloKills: 0,
      },
    });
    const m = extractMatchChallengeMetrics(matchWith(me), "me");
    expect(m).not.toBeNull();
    // team kills = me(2) + 8+2+2+2 = 16 → KP 2/16 = 13%
    expect(m!.killParticipationPct).toBe(13);
    expect(m!.teamDamageSharePct).toBe(8); // 5000 / (5000+25000+36000)
    expect(m!.visionRankOnTeam).toBe(5);
    expect(m!.hasChallenges).toBe(true);
  });

  it("sinaliza KP baixo e pior visão em derrota", () => {
    const me = participant({
      puuid: "me",
      teamId: 100,
      kills: 0,
      assists: 1,
      visionScore: 4,
      totalDamageDealtToChampions: 3000,
      win: false,
      challenges: { controlWardsPlaced: 0 },
    });
    const metrics = extractMatchChallengeMetrics(matchWith(me), "me")!;
    const signals = buildMatchChallengeSignals(metrics);
    expect(signals.some((s) => s.id === "low-kp")).toBe(true);
    expect(signals.some((s) => s.id === "worst-vision")).toBe(true);
    expect(primaryChallengeReason(matchWith(me), "me")).toMatch(/KP|visão/i);
  });
});
