import { describe, expect, it } from "vitest";
import { emptyFlatItemStats, type ItemCatalogEntry } from "@/lib/ddragon";
import {
  bestDefensiveBuys,
  combineThreats,
  enemyThreat,
  evaluateDefense,
  physicalPrior,
  type DefenseMix,
} from "./defenseValue";

const pure = (physical: number): DefenseMix => ({
  physical,
  magic: 1 - physical,
  lethality: 0,
  armorPenPercent: 0,
  magicPenFlat: 0,
  magicPenPercent: 0,
});

function item(
  id: number,
  gold: number,
  stats: Partial<ReturnType<typeof emptyFlatItemStats>>,
  rank: ItemCatalogEntry["rank"] = "component",
): ItemCatalogEntry {
  return {
    id,
    name: String(id),
    tags: [],
    gold,
    into: [],
    from: [],
    stats: { ...emptyFlatItemStats(), ...stats },
    description: "",
    rank,
    uniquePassives: [],
  };
}

describe("evaluateDefense", () => {
  it("reduz à regra 7,5 × (armadura + 100) sob dano 100% físico", () => {
    const armor = 80;
    const line = 7.5 * (armor + 100);
    const at = evaluateDefense({ maxHealth: line, armor, magicResist: 40, mix: pure(1) })!;
    expect(at.armorVsHealth).toBeCloseTo(1, 6);
    expect(
      evaluateDefense({ maxHealth: line * 1.3, armor, magicResist: 40, mix: pure(1) })!
        .prefer,
    ).toBe("armor");
    expect(
      evaluateDefense({ maxHealth: line * 0.8, armor, magicResist: 40, mix: pure(1) })!
        .prefer,
    ).toBe("health");
  });

  it("usa 6,75 para RM sob dano 100% mágico", () => {
    const mr = 50;
    const r = evaluateDefense({
      maxHealth: 6.75 * (mr + 100),
      armor: 50,
      magicResist: mr,
      mix: pure(0),
    })!;
    expect(r.mrVsHealth).toBeCloseTo(1, 6);
    expect(r.armorVsHealth).toBe(0);
  });

  it("dano misto derruba a armadura que a regra pura mandaria comprar", () => {
    // Regra pura: 2000 > 7,5 × 150 = 1125 → armadura. Com 50/50, vida ganha.
    const r = evaluateDefense({
      maxHealth: 2000,
      armor: 50,
      magicResist: 50,
      mix: pure(0.5),
    })!;
    expect(r.armorVsHealth).toBeLessThan(1);
    expect(r.prefer).not.toBe("armor");
  });

  it("penetração reduz o valor da armadura", () => {
    const base = { maxHealth: 3000, armor: 120, magicResist: 40 };
    const clean = evaluateDefense({ ...base, mix: pure(1) })!;
    const pen = evaluateDefense({
      ...base,
      mix: { ...pure(1), armorPenPercent: 0.35 },
    })!;
    expect(pen.effectiveArmor).toBeCloseTo(78);
    expect(pen.armorVsHealth).toBeLessThan(clean.armorVsHealth);
  });
});

describe("ameaças do time inimigo", () => {
  const catalog = new Map<number, ItemCatalogEntry>([
    [1, item(1, 3000, { ap: 100, magicPenPercent: 0.4 }, "legendary")],
    [2, item(2, 3000, { ad: 60, lethality: 18 }, "legendary")],
  ]);

  it("itens dominam o prior do campeão", () => {
    const apItems = enemyThreat(
      { championId: 1, level: 11, itemIds: [1, 1] },
      catalog,
      physicalPrior({ attack: 8, magic: 2 }),
    );
    expect(apItems.physical).toBeLessThan(0.4);
    expect(apItems.magicPenPercent).toBeCloseTo(0.4);
  });

  it("combina pelo peso de ouro e pondera a penetração pelo tipo", () => {
    const mix = combineThreats([
      enemyThreat({ championId: 1, level: 11, itemIds: [2, 2] }, catalog, 0.8),
      enemyThreat({ championId: 2, level: 11, itemIds: [] }, catalog, 0.2),
    ]);
    expect(mix.physical).toBeGreaterThan(0.6);
    expect(mix.lethality).toBeGreaterThan(20);
  });
});

describe("bestDefensiveBuys", () => {
  const catalog = [
    item(1029, 300, { armor: 15 }),
    item(1031, 800, { armor: 40 }),
    item(1028, 400, { hp: 150 }),
    item(1011, 900, { hp: 350 }),
    item(1033, 450, { mr: 25 }),
    item(9999, 900, { ad: 20, hp: 50 }),
  ];

  it("só compra o que cabe no ouro e o que é defensivo de verdade", () => {
    const buys = bestDefensiveBuys({
      catalog,
      gold: 850,
      maxHealth: 3000,
      armor: 60,
      magicResist: 40,
      mix: pure(1),
      ownedIds: [],
    });
    expect(buys.every((b) => b.gold <= 850)).toBe(true);
    expect(buys.map((b) => b.itemId)).not.toContain(9999);
    // HP alto e armadura baixa vs AD puro: Chain Vest vence.
    expect(buys[0]!.itemId).toBe(1031);
  });
});
