import { describe, expect, it } from "vitest";
import { gameFollowed, summarizeAdherence, type AdviceGame } from "./itemAdviceStats";

function g(events: [number | null, number][]): AdviceGame {
  return {
    championId: 516,
    startedAt: 0,
    events: events.map(([rec, bought], i) => ({ rec, bought, t: i * 300 })),
  };
}

describe("gameFollowed", () => {
  it("metade ou mais das compras recomendadas conta como seguiu", () => {
    expect(gameFollowed(g([[1, 1], [2, 3]]))).toBe(true);
    expect(gameFollowed(g([[1, 4], [2, 3]]))).toBe(false);
  });

  it("sem recomendação não conta", () => {
    expect(gameFollowed(g([[null, 1]]))).toBeNull();
  });
});

describe("summarizeAdherence", () => {
  it("só compara WR com 30+ partidas e 10+ em cada lado", () => {
    const rows = [
      ...Array.from({ length: 20 }, (_, i) => ({ game: g([[1, 1]]), win: i < 12 })),
      ...Array.from({ length: 9 }, () => ({ game: g([[1, 2]]), win: false })),
      { game: g([[1, 2]]), win: null },
    ];
    const s = summarizeAdherence(rows);
    expect(s).toMatchObject({ games: 30, events: 30, followedEvents: 20, linked: 29 });
    expect(s.following).toEqual({ games: 20, wins: 12 });
    expect(s.comparable).toBe(false);

    const more = summarizeAdherence([...rows, { game: g([[1, 2]]), win: true }]);
    expect(more.linked).toBe(30);
    expect(more.comparable).toBe(true);
  });
});
