import { describe, expect, it } from "vitest";
import type { BuildInsight } from "./aggregate";
import { sortBuildsByDpm } from "@/components/BuildLeaderboard";

function build(
  partial: Partial<BuildInsight> & { fingerprint: string },
): BuildInsight {
  return {
    fingerprint: partial.fingerprint,
    items: partial.items ?? [1001],
    games: partial.games ?? 10,
    wins: partial.wins ?? 5,
    wr: partial.wr ?? 0.5,
    wilsonLower: partial.wilsonLower ?? 0.3,
    confidence: partial.confidence ?? "medium",
    avgDamage: partial.avgDamage ?? 20_000,
    durationSec: partial.durationSec ?? 1800,
    kills: 0,
    deaths: 0,
    assists: 0,
    damage: 0,
    gold: 0,
    cs: 0,
    vision: 0,
  } as unknown as BuildInsight;
}

describe("sortBuildsByDpm", () => {
  it("prioriza DPM com amostra mínima e empurra amostra fraca", () => {
    const lowSampleHighDpm = build({
      fingerprint: "low",
      games: 2,
      avgDamage: 50_000,
      durationSec: 1200,
      wilsonLower: 0.1,
    });
    const solidHigh = build({
      fingerprint: "high",
      games: 8,
      avgDamage: 30_000,
      durationSec: 1800,
      wilsonLower: 0.4,
    });
    const solidLow = build({
      fingerprint: "mid",
      games: 8,
      avgDamage: 15_000,
      durationSec: 1800,
      wilsonLower: 0.5,
    });

    const ordered = sortBuildsByDpm([lowSampleHighDpm, solidLow, solidHigh]);
    expect(ordered.map((b) => b.fingerprint)).toEqual(["high", "mid", "low"]);
  });
});
