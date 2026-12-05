import { describe, expect, it } from "vitest";
import { buildRecap, matchesSeenGame } from "./recap";

function row(i: number, over: Partial<Parameters<typeof buildRecap>[0]> = {}) {
  return {
    matchId: `M${i}`,
    win: true,
    championId: 516,
    championName: "Ornn",
    gameDuration: 1800,
    kills: 3,
    deaths: 3,
    assists: 9,
    cs: 210,
    damageToChamps: 18_000,
    killParticipation: 50,
    lpDelta: 20,
    lpDeltaSource: "snapshot" as const,
    ...over,
  };
}

const display = { championKey: "Ornn", championName: "Ornn" };

describe("buildRecap", () => {
  it("sem 10 partidas no campeão, não compara", () => {
    const target = row(0, { damageToChamps: 30_000 });
    const r = buildRecap(target, [target, ...Array.from({ length: 9 }, (_, i) => row(i + 1))], display);
    expect(r.baselineGames).toBe(0);
    expect(r.highlights).toEqual([]);
    expect(r.csPerMin).toBeCloseTo(7);
  });

  it("destaca só diferenças de 15%+ vs a média do campeão", () => {
    const target = row(0, { damageToChamps: 27_000, cs: 220 });
    const history = [
      target,
      ...Array.from({ length: 10 }, (_, i) => row(i + 1)),
      row(99, { championId: 1, damageToChamps: 1 }),
    ];
    const r = buildRecap(target, history, display);
    expect(r.baselineGames).toBe(10);
    expect(r.highlights).toHaveLength(1);
    expect(r.highlights[0].metric).toBe("dmgPerMin");
    expect(r.highlights[0].delta).toBeCloseTo(0.5);
  });

  it("marca PdL estimado", () => {
    expect(buildRecap(row(0, { lpDeltaSource: "estimate" }), [], display).lpEstimated).toBe(true);
  });
});

describe("matchesSeenGame", () => {
  it("aceita criação até 8 min antes do relógio zerar", () => {
    const start = 1_000_000_000;
    expect(matchesSeenGame(start - 3 * 60_000, start)).toBe(true);
    expect(matchesSeenGame(start - 9 * 60_000, start)).toBe(false);
    expect(matchesSeenGame(start + 2 * 60_000, start)).toBe(false);
  });
});
