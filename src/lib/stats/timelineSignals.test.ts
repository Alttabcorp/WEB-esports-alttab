import { describe, expect, it } from "vitest";
import type { MatchDto, MatchTimelineDto } from "@/lib/riot/types";
import {
  extractTimelineSignals,
  timelineSignalsToReasons,
} from "./timelineSignals";

function baseMatch(): MatchDto {
  const mk = (puuid: string, teamId: number, win: boolean) => ({
    puuid,
    championId: 1,
    championName: "A",
    teamId,
    win,
    kills: 0,
    deaths: 0,
    assists: 0,
    totalMinionsKilled: 0,
    neutralMinionsKilled: 0,
    visionScore: 0,
    totalDamageDealtToChampions: 0,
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
    champLevel: 1,
    goldEarned: 0,
    timePlayed: 0,
  });
  const allies = [1, 2, 3, 4].map((i) => mk(`a${i}`, 100, false));
  const enemies = [1, 2, 3, 4, 5].map((i) => mk(`e${i}`, 200, true));
  return {
    metadata: {
      matchId: "BR1_TL",
      participants: ["me", ...allies.map((a) => a.puuid), ...enemies.map((e) => e.puuid)],
    },
    info: {
      gameCreation: 1,
      gameDuration: 1800,
      gameMode: "CLASSIC",
      gameType: "MATCHED_GAME",
      queueId: 420,
      mapId: 11,
      participants: [mk("me", 100, false), ...allies, ...enemies],
    },
  };
}

function frameAt(
  minute: number,
  goldByPid: Record<number, number>,
  events: MatchTimelineDto["info"]["frames"][0]["events"] = [],
): MatchTimelineDto["info"]["frames"][0] {
  const participantFrames: Record<
    string,
    { participantId: number; totalGold: number; minionsKilled: number; jungleMinionsKilled: number }
  > = {};
  for (const [id, gold] of Object.entries(goldByPid)) {
    participantFrames[id] = {
      participantId: Number(id),
      totalGold: gold,
      minionsKilled: Number(id) === 1 ? 70 : 50,
      jungleMinionsKilled: 0,
    };
  }
  return {
    timestamp: minute * 60_000,
    participantFrames,
    events,
  };
}

describe("extractTimelineSignals", () => {
  it("calcula gold diff @10 e mortes cedo", () => {
    const match = baseMatch();
    // pid 1 = me, 2-5 allies, 6-10 enemies
    const goldAlly = { 1: 3000, 2: 3000, 3: 3000, 4: 3000, 5: 3000 };
    const goldEnemy = { 6: 4000, 7: 4000, 8: 4000, 9: 4000, 10: 4000 };
    const timeline: MatchTimelineDto = {
      metadata: { matchId: "BR1_TL" },
      info: {
        frameInterval: 60_000,
        frames: [
          frameAt(10, { ...goldAlly, ...goldEnemy }, [
            {
              type: "CHAMPION_KILL",
              timestamp: 120_000,
              victimId: 1,
              killerId: 6,
            },
            {
              type: "CHAMPION_KILL",
              timestamp: 200_000,
              victimId: 1,
              killerId: 6,
            },
            {
              type: "CHAMPION_KILL",
              timestamp: 400_000,
              victimId: 1,
              killerId: 7,
            },
          ]),
          frameAt(15, {
            1: 5000,
            2: 5000,
            3: 5000,
            4: 5000,
            5: 5000,
            6: 5000,
            7: 5000,
            8: 5000,
            9: 5000,
            10: 5000,
          }),
        ],
      },
    };

    const s = extractTimelineSignals(match, timeline, "me");
    expect(s).not.toBeNull();
    expect(s!.goldDiffAt10).toBe(15_000 - 20_000);
    expect(s!.csAt10).toBe(70);
    expect(s!.deathsBefore10).toBe(3);
    expect(s!.lossShape).toBe("early_hole");
    expect(timelineSignalsToReasons(s!).some((r) => r.includes("Gold@10"))).toBe(
      true,
    );
  });
});
