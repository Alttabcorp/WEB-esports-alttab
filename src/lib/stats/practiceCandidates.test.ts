import { describe, expect, it } from "vitest";
import {
  countNormalGamesByChampion,
  PRACTICE_NORMAL_QUEUE_IDS,
} from "./practiceCandidates";

describe("countNormalGamesByChampion", () => {
  const now = Date.parse("2026-03-01T12:00:00-03:00");

  it("conta só filas normais recentes", () => {
    const counts = countNormalGamesByChampion(
      [
        { queueId: 400, championId: 1, gameCreation: now - 1000 },
        { queueId: 420, championId: 1, gameCreation: now - 1000 },
        { queueId: 490, championId: 1, gameCreation: now - 2000 },
        { queueId: 430, championId: 2, gameCreation: now - 3000 },
        {
          queueId: 400,
          championId: 1,
          gameCreation: now - 40 * 24 * 60 * 60_000,
        },
      ],
      { now, sinceMs: 21 * 24 * 60 * 60_000 },
    );
    expect(PRACTICE_NORMAL_QUEUE_IDS.has(400)).toBe(true);
    expect(counts.get(1)).toBe(2);
    expect(counts.get(2)).toBe(1);
  });
});
