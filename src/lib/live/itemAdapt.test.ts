import { describe, expect, it } from "vitest";
import { adaptBuildOrder, enemyItemSignals } from "./itemAdapt";

const catalog = [
  { id: 3031, tags: ["CriticalStrike", "Damage"] }, // IE
  { id: 3036, tags: ["ArmorPenetration", "Damage"] }, // LDR
  { id: 3123, tags: ["Damage", "ArmorPenetration"] }, // Executioner's
  { id: 3071, tags: ["Damage", "CooldownReduction", "ArmorPenetration"] }, // BC
  { id: 3143, tags: ["Armor", "Health"], stats: { armor: 75 } }, // Randuin's
  { id: 3075, tags: ["Armor", "Health"], stats: { armor: 75 } }, // Thornmail
  { id: 3047, tags: ["Armor", "Boots"], stats: { armor: 25 } }, // Steelcaps
  { id: 3089, tags: ["SpellDamage"] }, // Rabadon
  { id: 3083, tags: ["Health", "HealthRegen"] }, // Warmog's
  { id: 3072, tags: ["Damage", "LifeSteal"], stats: { lifeSteal: 0.15 } }, // BT
];

const MALPHITE = 54;
const DARIUS = 122;
const SORAKA = 16;

describe("enemyItemSignals", () => {
  it("um item de armadura não é 'empilhou armadura'", () => {
    const s = enemyItemSignals([{ championId: DARIUS, itemIds: [3047] }], catalog);
    expect(s.armorStacker).toBeNull();
  });

  it("regeneração de vida (Warmog's) não conta como cura", () => {
    const s = enemyItemSignals([{ championId: MALPHITE, itemIds: [3083] }], catalog);
    expect(s.healers).toEqual([]);
  });

  it("cura vem de item de roubo de vida ou do kit", () => {
    const s = enemyItemSignals(
      [
        { championId: DARIUS, itemIds: [3072] },
        { championId: SORAKA, itemIds: [] },
      ],
      catalog,
    );
    expect(s.healers).toEqual([DARIUS, SORAKA]);
  });
});

describe("adaptBuildOrder", () => {
  it("sobe pen quando alguém do time passou do limiar de armadura", () => {
    const r = adaptBuildOrder({
      buildItems: [3031, 3036, 3071],
      ownedIds: [],
      enemies: [
        { championId: DARIUS, itemIds: [] },
        { championId: MALPHITE, itemIds: [3143, 3047] },
      ],
      catalog,
      championName: (id) => (id === MALPHITE ? "Malphite" : "?"),
    });
    expect(r.adapted).toBe(true);
    expect(r.items[0]).toBe(3036);
    expect(r.reason).toMatch(/Malphite tem 100 de armadura/);
  });

  it("não sobe pen com uma bota de armadura só", () => {
    const r = adaptBuildOrder({
      buildItems: [3031, 3036, 3071],
      ownedIds: [],
      enemies: [{ championId: DARIUS, itemIds: [3047] }],
      catalog,
    });
    expect(r.adapted).toBe(false);
  });

  it("sobe antiheal da build contra curador de kit, mesmo sem itens", () => {
    const r = adaptBuildOrder({
      buildItems: [3031, 3036, 3123],
      ownedIds: [3031],
      enemies: [{ championId: SORAKA, itemIds: [] }],
      catalog,
    });
    expect(r.adapted).toBe(true);
    expect(r.items).toEqual([3031, 3123, 3036]);
    expect(r.reason).toMatch(/antiheal/);
  });

  it("não inventa itens fora da build", () => {
    const r = adaptBuildOrder({
      buildItems: [3031, 3089],
      ownedIds: [],
      enemies: [{ championId: SORAKA, itemIds: [3143, 3075] }],
      catalog,
    });
    expect([...r.items].sort()).toEqual([3031, 3089]);
  });

  it("promove tag de vida efetiva só se o item já está na build", () => {
    const r = adaptBuildOrder({
      buildItems: [3031, 3143, 3036],
      ownedIds: [],
      enemies: [],
      catalog,
      preferPromoteTag: "Armor",
    });
    expect(r.adapted).toBe(true);
    expect(r.items[0]).toBe(3143);
    expect(r.reason).toMatch(/armadura rende mais/);
  });
});
