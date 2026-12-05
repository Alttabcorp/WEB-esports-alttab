import { describe, expect, it } from "vitest";
import type { MatchTimelineDto } from "@/lib/riot/types";
import {
  historyBuild,
  nextItemFromHistory,
  purchaseOrderFromTimeline,
  typicalPath,
  type ItemGame,
} from "./itemPath";

const BOOTS = 3047;
const KAENIC = 2504;
const RANDUIN = 3143;
const FROZEN = 3110;
const THORN = 3075;
const SUNFIRE = 3068;

function game(order: number[], win = true): ItemGame {
  return { order, win, enemyLanerId: null, timed: true };
}

describe("purchaseOrderFromTimeline", () => {
  it("ordena pela 1ª compra, ignorando outros jogadores", () => {
    const timeline = {
      metadata: { matchId: "M", participants: ["x", "me"] },
      info: {
        frameInterval: 60000,
        frames: [
          {
            timestamp: 0,
            events: [
              { type: "ITEM_PURCHASED", timestamp: 500, participantId: 2, itemId: RANDUIN },
              { type: "ITEM_PURCHASED", timestamp: 400, participantId: 1, itemId: KAENIC },
            ],
          },
          {
            timestamp: 60000,
            events: [
              { type: "ITEM_PURCHASED", timestamp: 900, participantId: 2, itemId: KAENIC },
              { type: "ITEM_PURCHASED", timestamp: 950, participantId: 2, itemId: RANDUIN },
            ],
          },
        ],
      },
    } as unknown as MatchTimelineDto;
    // Slots finais em outra ordem; Frozen sem evento vai para o fim.
    expect(purchaseOrderFromTimeline(timeline, "me", [FROZEN, KAENIC, RANDUIN])).toEqual([
      RANDUIN,
      KAENIC,
      FROZEN,
    ]);
  });
});

describe("typicalPath", () => {
  it("usa posição média e descarta item raro", () => {
    const games = [
      game([BOOTS, KAENIC, RANDUIN]),
      game([BOOTS, KAENIC, RANDUIN, FROZEN]),
      game([KAENIC, BOOTS, RANDUIN]),
      game([BOOTS, KAENIC, SUNFIRE]),
      game([BOOTS, KAENIC, RANDUIN]),
    ];
    const path = typicalPath(games).map((s) => s.itemId);
    expect(path.slice(0, 3)).toEqual([BOOTS, KAENIC, RANDUIN]);
    expect(path).not.toContain(SUNFIRE);
  });
});

describe("nextItemFromHistory", () => {
  it("escolhe o que você fecha depois dos itens que já tem", () => {
    const games = [
      ...Array.from({ length: 4 }, () => game([BOOTS, KAENIC, RANDUIN])),
      ...Array.from({ length: 6 }, () => game([BOOTS, SUNFIRE, THORN])),
    ];
    // Com Sunfire, a sequência típica dessas partidas é Thornmail.
    const pick = nextItemFromHistory(games, [BOOTS, SUNFIRE]);
    expect(pick).toEqual({ itemId: THORN, support: 6, pool: 6, basis: "history" });
  });

  it("sem amostra comparável, segue a ordem típica", () => {
    const games = [
      game([BOOTS, KAENIC, RANDUIN]),
      game([BOOTS, KAENIC, RANDUIN]),
      game([BOOTS, KAENIC, FROZEN]),
    ];
    const pick = nextItemFromHistory(games, [BOOTS]);
    expect(pick?.itemId).toBe(KAENIC);
    expect(pick?.basis).toBe("path");
  });

  it("item fora da rotina não trava a escolha", () => {
    const games = Array.from({ length: 6 }, () => game([BOOTS, KAENIC, RANDUIN]));
    const pick = nextItemFromHistory(games, [BOOTS, 9999]);
    expect(pick?.itemId).toBe(KAENIC);
    expect(pick?.basis).toBe("history");
  });
});

describe("historyBuild", () => {
  it("encaixa o próximo condicional logo após o que você tem", () => {
    const games = [
      ...Array.from({ length: 6 }, () => game([BOOTS, KAENIC, RANDUIN])),
      ...Array.from({ length: 5 }, () => game([BOOTS, SUNFIRE, THORN], false)),
    ];
    const build = historyBuild(games, [BOOTS, SUNFIRE]);
    expect(build?.next?.itemId).toBe(THORN);
    const items = build?.items ?? [];
    expect(items.indexOf(THORN)).toBe(items.filter((id) => id === BOOTS || id === SUNFIRE).length);
    expect(build?.games).toBe(11);
    expect(build?.wins).toBe(6);
  });

  it("menos de 3 partidas não vira candidato", () => {
    expect(historyBuild([game([BOOTS]), game([BOOTS])], [])).toBeNull();
  });
});
