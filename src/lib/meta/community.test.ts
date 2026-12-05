import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ItemCatalogEntry } from "@/lib/ddragon";
import type { MatchDto } from "@/lib/riot/types";

const store = new Map<string, Map<string, number> | string>();

function hash(key: string): Map<string, number> {
  let h = store.get(key);
  if (!(h instanceof Map)) {
    h = new Map();
    store.set(key, h);
  }
  return h;
}

const fakeRedis = {
  async set(key: string, value: string, ...args: unknown[]) {
    if (args.includes("NX") && store.has(key)) return null;
    store.set(key, value);
    return "OK";
  },
  async hgetall(key: string) {
    const h = store.get(key);
    if (!(h instanceof Map)) return {};
    return Object.fromEntries([...h.entries()].map(([k, v]) => [k, String(v)]));
  },
  pipeline() {
    const ops: (() => void)[] = [];
    const p = {
      hincrby(key: string, field: string, n: number) {
        ops.push(() => {
          const h = hash(key);
          h.set(field, (h.get(field) ?? 0) + n);
        });
        return p;
      },
      expire() {
        return p;
      },
      async exec() {
        for (const op of ops) op();
        return [];
      },
    };
    return p;
  },
};

vi.mock("@/lib/cache/redis", () => ({ getRedis: () => fakeRedis }));

const {
  ingestMatch,
  readCommunityItems,
  readCommunityMatchup,
  patchOf,
  previousPatch,
  bandForTier,
} = await import("./community");

const LEG_A = 3001;
const LEG_B = 3002;
const LEG_C = 3003;
const BOOTS = 3047;

function entry(id: number, rank: ItemCatalogEntry["rank"]): ItemCatalogEntry {
  return { id, rank } as ItemCatalogEntry;
}
const catalog = new Map<number, ItemCatalogEntry>([
  [LEG_A, entry(LEG_A, "legendary")],
  [LEG_B, entry(LEG_B, "legendary")],
  [LEG_C, entry(LEG_C, "legendary")],
  [BOOTS, entry(BOOTS, "boots")],
]);

function match(
  id: string,
  players: {
    puuid: string;
    champ: number;
    items: number[];
    win: boolean;
    team?: number;
  }[],
): MatchDto {
  return {
    metadata: { matchId: id },
    info: {
      queueId: 420,
      gameVersion: "16.23.735.1",
      participants: players.map((p) => {
        const [i0 = 0, i1 = 0, i2 = 0, i3 = 0, i4 = 0, i5 = 0] = p.items;
        return {
          puuid: p.puuid,
          championId: p.champ,
          teamPosition: "TOP",
          teamId: p.team ?? 100,
          win: p.win,
          item0: i0,
          item1: i1,
          item2: i2,
          item3: i3,
          item4: i4,
          item5: i5,
        };
      }),
    },
  } as unknown as MatchDto;
}

describe("community aggregate", () => {
  beforeEach(() => store.clear());

  it("helpers", () => {
    expect(patchOf("16.23.735.1")).toBe("16.23");
    expect(previousPatch("16.23")).toBe("16.22");
    expect(previousPatch("16.1")).toBeNull();
    expect(bandForTier("CHALLENGER")).toBe("HIGH");
    expect(bandForTier("gold")).toBe("GOLD");
  });

  it("aggregates formed builds, dedupes matches and excludes the user", async () => {
    const opts = { platform: "br1", band: "GOLD", catalog, excludePuuid: "me" };
    for (let i = 0; i < 25; i++) {
      await ingestMatch(
        match(`M${i}`, [
          { puuid: `p${i}`, champ: 516, items: [BOOTS, LEG_A, LEG_B], win: i % 2 === 0 },
          // Usuário com o mesmo campeão não entra na referência.
          { puuid: "me", champ: 516, items: [LEG_C, LEG_B], win: true },
          // Build não formada (1 lendário) é descartada.
          { puuid: `q${i}`, champ: 516, items: [LEG_A], win: true },
        ]),
        opts,
      );
    }
    const again = await ingestMatch(
      match("M0", [{ puuid: "x", champ: 516, items: [LEG_A, LEG_B], win: true }]),
      opts,
    );
    expect(again).toBeNull();

    const summary = await readCommunityItems({
      platform: "br1",
      championId: 516,
      band: "GOLD",
      role: "TOP",
      currentPatch: "16.23",
      catalog,
    });
    expect(summary.formedGames).toBe(25);
    expect(summary.items.find((i) => i.itemId === LEG_C)).toBeUndefined();
    const a = summary.items.find((i) => i.itemId === LEG_A)!;
    expect(a.pickRate).toBe(1);
    expect(a.wr).toBeNull();
    expect(summary.typical).toEqual([BOOTS, LEG_A, LEG_B]);
  });

  it("hides items below the sample threshold", async () => {
    const opts = { platform: "br1", band: "GOLD", catalog };
    for (let i = 0; i < 5; i++) {
      await ingestMatch(
        match(`S${i}`, [{ puuid: `p${i}`, champ: 1, items: [LEG_A, LEG_B], win: true }]),
        opts,
      );
    }
    const summary = await readCommunityItems({
      platform: "br1",
      championId: 1,
      band: "GOLD",
      role: null,
      currentPatch: "16.23",
      catalog,
    });
    expect(summary.formedGames).toBe(5);
    expect(summary.items).toEqual([]);
    expect(summary.notes.join(" ")).toMatch(/precisa de 20/);
  });

  it("grava confronto só para campeões pedidos, somando faixas", async () => {
    const ORNN = 516;
    const DARIUS = 122;
    for (let i = 0; i < 22; i++) {
      await ingestMatch(
        match(`V${i}`, [
          { puuid: `o${i}`, champ: ORNN, items: [BOOTS, LEG_C, LEG_A], win: i % 2 === 0, team: 100 },
          { puuid: `d${i}`, champ: DARIUS, items: [LEG_A, LEG_B], win: i % 2 === 1, team: 200 },
        ]),
        {
          platform: "br1",
          band: i < 11 ? "GOLD" : "HIGH",
          catalog,
          matchupChampionIds: new Set([ORNN]),
        },
      );
    }
    const vs = await readCommunityMatchup({
      platform: "br1",
      championId: ORNN,
      enemyId: DARIUS,
      role: null,
      currentPatch: "16.23",
      catalog,
    });
    expect(vs.role).toBe("TOP");
    expect(vs.formedGames).toBe(22);
    expect(vs.typical).toEqual([BOOTS, LEG_C, LEG_A]);

    // Darius não estava na lista: nada de confronto gravado para ele.
    const reverse = await readCommunityMatchup({
      platform: "br1",
      championId: DARIUS,
      enemyId: ORNN,
      role: "TOP",
      currentPatch: "16.23",
      catalog,
    });
    expect(reverse.formedGames).toBe(0);
    expect(reverse.notes.join(" ")).toMatch(/Nenhum jogo/);
  });
});
