import { describe, expect, it } from "vitest";
import {
  calculateBuild,
  mitigateDamage,
} from "./buildCalc";
import type { ChampionBaseStats, ItemCatalogEntry } from "@/lib/ddragon";
import { emptyFlatItemStats } from "@/lib/ddragon";

const yorickBase: ChampionBaseStats = {
  hp: 650,
  hpperlevel: 114,
  mp: 300,
  mpperlevel: 60,
  movespeed: 340,
  armor: 39,
  armorperlevel: 5.2,
  spellblock: 32,
  spellblockperlevel: 2.05,
  attackrange: 175,
  hpregen: 8,
  hpregenperlevel: 0.8,
  mpregen: 7.5,
  mpregenperlevel: 0.75,
  crit: 0,
  critperlevel: 0,
  attackdamage: 62,
  attackdamageperlevel: 5,
  attackspeed: 0.625,
  attackspeedperlevel: 2,
};

function item(
  id: number,
  partial: Partial<ReturnType<typeof emptyFlatItemStats>>,
): ItemCatalogEntry {
  return {
    id,
    name: `Item${id}`,
    tags: ["Damage"],
    gold: 3000,
    into: [],
    from: [],
    stats: { ...emptyFlatItemStats(), ...partial },
    description: "",
    rank: "legendary",
    uniquePassives: [],
  };
}

describe("mitigateDamage", () => {
  it("100 armor halves physical", () => {
    expect(mitigateDamage(100, 100, 0, 0)).toBeCloseTo(50);
  });
});

describe("calculateBuild", () => {
  it("soma AD de itens e sobe DPS", () => {
    const bare = calculateBuild({
      champBase: yorickBase,
      level: 1,
      itemIds: [],
      itemCatalog: [],
      dummyArmor: 0,
    });
    const withIe = calculateBuild({
      champBase: yorickBase,
      level: 1,
      itemIds: [3031],
      itemCatalog: [
        item(3031, { ad: 65, crit: 0.25, critDamage: 0.4 }),
      ],
      dummyArmor: 0,
    });
    expect(withIe.totals.ad).toBeGreaterThan(bare.totals.ad);
    expect(withIe.aaDpsPhysical).toBeGreaterThan(bare.aaDpsPhysical);
  });
});
