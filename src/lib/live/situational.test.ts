import { describe, expect, it } from "vitest";
import { emptyFlatItemStats, type FlatItemStats } from "@/lib/ddragon";
import { playStyleFromItems, situationalItems, type SituationalEnemy } from "./situational";

function item(id: number, stats: Partial<FlatItemStats> = {}) {
  return { id, tags: [], stats: { ...emptyFlatItemStats(), ...stats } };
}

const catalog = new Map(
  [
    item(3031, { ad: 65, crit: 0.25 }), // Infinity Edge
    item(3089, { ap: 130 }), // Rabadon
    item(3068, { hp: 450, armor: 50 }), // Sunfire
    item(3123),
    item(3916),
    item(3076),
    item(3139),
    item(3157),
    item(3026),
  ].map((i) => [i.id, i]),
);

const enemy = (championId: number, kills = 0, deaths = 0): SituationalEnemy => ({
  championId,
  itemIds: [],
  kills,
  deaths,
});

const run = (enemies: SituationalEnemy[], style: "physical" | "magic" | "tank", buildItems: number[] = []) =>
  situationalItems({
    enemies,
    catalog,
    ownedIds: [],
    buildItems,
    style,
    championName: (id) => `C${id}`,
  });

describe("playStyleFromItems", () => {
  it("lê o estilo pelo ouro em atributos", () => {
    expect(playStyleFromItems([3031], catalog)).toBe("physical");
    expect(playStyleFromItems([3089], catalog)).toBe("magic");
    expect(playStyleFromItems([3068], catalog)).toBe("tank");
    expect(playStyleFromItems([], catalog)).toBeNull();
  });
});

describe("situationalItems", () => {
  it("antiheal pelo estilo contra curador", () => {
    expect(run([enemy(8)], "magic").map((p) => p.itemId)).toEqual([3916]);
    expect(run([enemy(8)], "tank").map((p) => p.itemId)).toEqual([3076]);
  });

  it("sem antiheal se a build já tem", () => {
    expect(run([enemy(8)], "physical", [3123])).toEqual([]);
  });

  it("Mercurial só para quem bate físico", () => {
    expect(run([enemy(90)], "physical").map((p) => p.kind)).toEqual(["cleanse"]);
    expect(run([enemy(90)], "magic")).toEqual([]);
  });

  it("burst: dois assassinos ou um alimentado", () => {
    expect(run([enemy(238)], "magic")).toEqual([]);
    expect(run([enemy(238), enemy(7)], "magic").map((p) => p.itemId)).toEqual([3157]);
    const fed = run([enemy(238, 6, 1)], "physical");
    expect(fed[0]).toMatchObject({ itemId: 3026, kind: "burst" });
    expect(fed[0].reason).toContain("6/1");
  });

  it("tanque não recebe sugestão de burst", () => {
    expect(run([enemy(238), enemy(7)], "tank")).toEqual([]);
  });
});
