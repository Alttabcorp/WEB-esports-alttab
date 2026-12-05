import { describe, expect, it } from "vitest";
import { buildMatchLpLedger, expectedLpForChampion } from "./matchLpLedger";
import type { MatchDto } from "@/lib/riot/types";

function fakeMatch(
  id: string,
  createdAt: number,
  win: boolean,
): MatchDto {
  return {
    metadata: { matchId: id, participants: ["me"] },
    info: {
      gameCreation: createdAt,
      gameDuration: 1800,
      gameMode: "CLASSIC",
      gameType: "MATCHED_GAME",
      mapId: 11,
      queueId: 420,
      gameVersion: "14.10.1",
      participants: [
        {
          puuid: "me",
          championId: 103,
          championName: "Ahri",
          teamId: 100,
          win,
          teamPosition: "MIDDLE",
          individualPosition: "MIDDLE",
          item0: 0,
          item1: 0,
          item2: 0,
          item3: 0,
          item4: 0,
          item5: 0,
          item6: 0,
        },
      ],
    },
  } as unknown as MatchDto;
}

describe("matchLpLedger", () => {
  it("estima EV de champ", () => {
    expect(
      expectedLpForChampion({
        wr: 0.6,
        avgLpPerWin: 18,
        avgLpPerLoss: 16,
      }),
    ).toBeGreaterThan(0);
  });

  it("atribui delta entre snapshots", () => {
    const t0 = Date.parse("2024-06-01T12:00:00Z");
    const insights = buildMatchLpLedger({
      puuid: "me",
      matches: [
        fakeMatch("m1", t0 + 60_000, true),
        fakeMatch("m2", t0 + 120_000, false),
      ],
      snapshots: [
        { ladderScore: 1000, createdAt: new Date(t0) },
        { ladderScore: 1020, createdAt: new Date(t0 + 4_000_000) },
      ],
    });
    expect(insights.rows).toHaveLength(2);
    const sum = insights.rows.reduce((s, r) => s + r.lpDelta, 0);
    expect(Math.round(sum)).toBe(20);
    expect(insights.rows.every((r) => r.source === "snapshot")).toBe(true);
  });

  it("snapshot antes da Riot atualizar não zera a partida", () => {
    const created = Date.parse("2026-12-05T02:38:32Z");
    const end = created + 1800_000;
    const insights = buildMatchLpLedger({
      puuid: "me",
      matches: [fakeMatch("m1", created, false)],
      snapshots: [
        { ladderScore: 1037, games: 141, createdAt: new Date(created - 3 * 60_000) },
        { ladderScore: 1037, games: 141, createdAt: new Date(created + 20 * 60_000) },
        // Depois do fim, mas a Riot ainda não contou a partida.
        { ladderScore: 1037, games: 141, createdAt: new Date(end + 90_000) },
        { ladderScore: 1015, games: 142, createdAt: new Date(end + 180_000) },
      ],
    });
    expect(insights.rows[0]).toMatchObject({ lpDelta: -22, source: "snapshot" });
  });

  it("nº de partidas não bate com o banco: fica na estimativa", () => {
    const t0 = Date.parse("2026-12-05T12:00:00Z");
    const insights = buildMatchLpLedger({
      puuid: "me",
      matches: [fakeMatch("m1", t0, true)],
      snapshots: [
        { ladderScore: 1000, games: 10, createdAt: new Date(t0 - 60_000) },
        // Duas partidas contadas, só uma no banco.
        { ladderScore: 1040, games: 12, createdAt: new Date(t0 + 3_600_000) },
      ],
    });
    expect(insights.rows[0].source).toBe("estimate");
  });
});
