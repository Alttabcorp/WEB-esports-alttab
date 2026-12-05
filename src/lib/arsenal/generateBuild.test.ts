import { describe, expect, it } from "vitest";
import {
  emptyFlatItemStats,
  type ChampionBaseStats,
  type FlatItemStats,
  type ItemCatalogEntry,
  type ItemRank,
} from "@/lib/ddragon";
import type { ChampionAbilities } from "@/lib/arsenal/merakiAbilities";
import { buildChampionProfile, generateBuild } from "./generateBuild";

function item(
  id: number,
  name: string,
  stats: Partial<FlatItemStats>,
  opts: {
    rank?: ItemRank;
    from?: number[];
    tags?: string[];
    passives?: string[];
    gold?: number;
  } = {},
): ItemCatalogEntry {
  return {
    id,
    name,
    tags: opts.tags ?? [],
    gold: opts.gold ?? 3000,
    into: [],
    from: opts.from ?? [],
    stats: { ...emptyFlatItemStats(), ...stats },
    description: "",
    rank: opts.rank ?? "legendary",
    uniquePassives: opts.passives ?? [],
  };
}

const CATALOG: ItemCatalogEntry[] = [
  item(1001, "Boots", { moveSpeedFlat: 25 }, { rank: "component", gold: 300 }),
  item(3006, "Berserker's Greaves", { attackSpeed: 0.25, moveSpeedFlat: 45 }, { rank: "boots", from: [1001], gold: 1100 }),
  item(3020, "Sorcerer's Shoes", { magicPenFlat: 12, moveSpeedFlat: 45 }, { rank: "boots", from: [1001], gold: 1100 }),
  item(3047, "Plated Steelcaps", { armor: 25, moveSpeedFlat: 45 }, { rank: "boots", from: [1001], gold: 1100 }),
  item(3173, "Chainlaced Crushers", { mr: 30, tenacity: 0.35, moveSpeedFlat: 45 }, { rank: "boots", from: [3111], gold: 1300 }),
  item(3031, "Infinity Edge", { ad: 65, crit: 0.25 }, { gold: 3500 }),
  item(3046, "Phantom Dancer", { attackSpeed: 0.6, crit: 0.25, moveSpeedPercent: 0.1 }, { gold: 2650 }),
  item(3072, "Bloodthirster", { ad: 80, lifeSteal: 0.15 }, { gold: 3400 }),
  item(3071, "Black Cleaver", { ad: 40, hp: 400, abilityHaste: 20 }),
  item(3142, "Youmuu's Ghostblade", { ad: 55, lethality: 18 }, { gold: 2800 }),
  item(3089, "Rabadon's Deathcap", { ap: 130 }, { gold: 3500 }),
  item(6655, "Luden's Echo", { ap: 90, mana: 600, abilityHaste: 10 }, { gold: 2750 }),
  item(3115, "Nashor's Tooth", { ap: 80, attackSpeed: 0.5, abilityHaste: 15 }, { gold: 2900 }),
  item(3004, "Manamune", { ad: 35, mana: 500, abilityHaste: 15 }, { gold: 2900, passives: ["Awe"] }),
  item(3075, "Thornmail", { hp: 150, armor: 75 }, { gold: 2450 }),
  item(3065, "Spirit Visage", { hp: 450, mr: 60, abilityHaste: 10 }, { gold: 2700 }),
  item(6665, "Jak'Sho", { hp: 350, armor: 45, mr: 45 }, { gold: 3200 }),
  item(3083, "Warmog's Armor", { hp: 1000 }, { gold: 3100 }),
  item(3053, "Sterak's Gage", { hp: 400, tenacity: 0.2 }, { gold: 3200, passives: ["Lifeline"] }),
  item(3156, "Maw of Malmortius", { ad: 60, mr: 40, abilityHaste: 15 }, { gold: 3100, passives: ["Lifeline"] }),
  item(3013, "Gunmetal Greaves", { attackSpeed: 0.3, abilityHaste: 10 }, { from: [3006], gold: 1500 }),
  item(3107, "Redemption", { ap: 0, hp: 200, abilityHaste: 15 }, { gold: 2300 }),
];

const BASE: ChampionBaseStats = {
  hp: 600, hpperlevel: 100, mp: 300, mpperlevel: 40, movespeed: 335,
  armor: 30, armorperlevel: 4, spellblock: 32, spellblockperlevel: 2,
  attackrange: 125, hpregen: 8, hpregenperlevel: 0.8, mpregen: 7,
  mpregenperlevel: 0.5, crit: 0, critperlevel: 0, attackdamage: 60,
  attackdamageperlevel: 3, attackspeed: 0.65, attackspeedperlevel: 2,
};

function abilities(profile: Partial<ChampionAbilities["profile"]>): ChampionAbilities {
  return {
    key: "Test",
    championId: 1,
    skills: [],
    profile: {
      adaptiveType: null,
      attackType: null,
      resource: null,
      roles: [],
      abilityReliance: null,
      ...profile,
    },
  };
}

const marksman = buildChampionProfile({
  tags: ["Marksman"],
  stats: { ...BASE, attackrange: 525 },
  abilities: abilities({
    adaptiveType: "PHYSICAL_DAMAGE",
    attackType: "RANGED",
    resource: "MANA",
    roles: ["MARKSMAN"],
    abilityReliance: 10,
  }),
});

const mage = buildChampionProfile({
  tags: ["Mage"],
  stats: { ...BASE, attackrange: 550 },
  abilities: abilities({
    adaptiveType: "MAGIC_DAMAGE",
    attackType: "RANGED",
    resource: "MANA",
    roles: ["MAGE", "BURST"],
    abilityReliance: 100,
  }),
});

const manalessFighter = buildChampionProfile({
  tags: ["Fighter"],
  stats: BASE,
  abilities: abilities({
    adaptiveType: "PHYSICAL_DAMAGE",
    attackType: "MELEE",
    resource: "FRENZY",
    roles: ["FIGHTER", "DIVER"],
    abilityReliance: 10,
  }),
});

const juggernaut = buildChampionProfile({
  tags: ["Fighter"],
  stats: BASE,
  abilities: abilities({
    adaptiveType: "PHYSICAL_DAMAGE",
    attackType: "MELEE",
    resource: "MANA",
    roles: ["JUGGERNAUT"],
    abilityReliance: 60,
  }),
});

const byId = new Map(CATALOG.map((i) => [i.id, i]));
const names = (ids: number[]) => ids.map((id) => byId.get(id)!.name);

describe("buildChampionProfile", () => {
  it("lê tipo de dano, alcance e recurso do Meraki", () => {
    expect(marksman).toMatchObject({
      damage: "physical",
      ranged: true,
      autoAttacker: true,
      critUser: true,
    });
    expect(mage).toMatchObject({ damage: "magic", autoAttacker: false });
    expect(manalessFighter.usesMana).toBe(false);
    expect(manalessFighter.critUser).toBe(false);
  });
});

describe("generateBuild", () => {
  it("atirador de dano: crit + Berserker, sem AP", () => {
    const g = generateBuild({ catalog: CATALOG, profile: marksman, archetype: "damage" });
    expect(names(g.items)).toContain("Infinity Edge");
    expect(names(g.items)).toContain("Berserker's Greaves");
    expect(names(g.items)).not.toContain("Rabadon's Deathcap");
  });

  it("mago de dano: itens de AP + bota de pen mágica", () => {
    const g = generateBuild({ catalog: CATALOG, profile: mage, archetype: "damage" });
    const first = byId.get(g.items[0]!)!;
    expect(first.stats.ap).toBeGreaterThan(0);
    expect(names(g.items)).toContain("Sorcerer's Shoes");
    expect(names(g.items)).not.toContain("Infinity Edge");
  });

  it("campeão sem mana nunca recebe item de mana", () => {
    const g = generateBuild({ catalog: CATALOG, profile: manalessFighter, archetype: "damage" });
    expect(names(g.items)).not.toContain("Manamune");
  });

  it("não acumula passivas únicas (Lifeline)", () => {
    const g = generateBuild({ catalog: CATALOG, profile: juggernaut, archetype: "bruiser" });
    const lifeline = g.items.filter((id) =>
      byId.get(id)!.uniquePassives.includes("Lifeline"),
    );
    expect(lifeline.length).toBeLessThanOrEqual(1);
  });

  it("bota só tier 2 e nunca item derivado de bota como lendário", () => {
    for (const archetype of ["damage", "bruiser", "tank"] as const) {
      const g = generateBuild({ catalog: CATALOG, profile: marksman, archetype });
      expect(names(g.items)).not.toContain("Chainlaced Crushers");
      expect(names(g.items)).not.toContain("Gunmetal Greaves");
      expect(names(g.items).filter((n) => /Greaves|Shoes|Steelcaps/.test(n)).length).toBe(1);
    }
  });

  it("tank começa com resistência; bruiser começa com dano", () => {
    const tank = generateBuild({ catalog: CATALOG, profile: juggernaut, archetype: "tank" });
    const first = byId.get(tank.items[0]!)!;
    expect(first.stats.armor + first.stats.mr).toBeGreaterThan(0);

    const bruiser = generateBuild({ catalog: CATALOG, profile: juggernaut, archetype: "bruiser" });
    expect(byId.get(bruiser.items[0]!)!.stats.ad).toBeGreaterThan(0);
  });

  it("juggernaut não prioriza letalidade; ignora item de suporte", () => {
    const g = generateBuild({ catalog: CATALOG, profile: juggernaut, archetype: "damage" });
    expect(g.items[0]).not.toBe(3142);
    expect(names(g.items)).not.toContain("Redemption");
  });

  function withSkill(
    roles: string[],
    ratios: { ad?: number; ap?: number; defense?: boolean },
  ): ChampionAbilities {
    const base = abilities({ adaptiveType: "PHYSICAL_DAMAGE", roles, abilityReliance: 70 });
    base.skills = [
      {
        slot: "Q",
        name: "Q",
        maxRank: 5,
        damaging: true,
        effects: [
          {
            attribute: "Damage",
            baseByRank: [50, 50, 50, 50, 50],
            ratioAd: ratios.ad ?? 0,
            ratioAp: ratios.ap ?? 0,
            ratioHp: 0,
            ratioBonusAd: 0,
            defenseScaling: ratios.defense,
            damageType: "magic",
          },
        ],
      },
    ];
    return base;
  }

  it("skills só com AP sobrescrevem adaptiveType físico (Leona/Rammus), exceto juggernaut", () => {
    const leona = buildChampionProfile({
      tags: ["Tank"],
      stats: BASE,
      abilities: withSkill(["TANK", "VANGUARD"], { ap: 1.9 }),
    });
    expect(leona.damage).toBe("magic");
    const nasus = buildChampionProfile({
      tags: ["Fighter"],
      stats: BASE,
      abilities: withSkill(["FIGHTER", "JUGGERNAUT", "TANK"], { ap: 1.2 }),
    });
    expect(nasus.damage).toBe("physical");
  });

  it("tank em 'Dano' prioriza itens com passiva de dano, não roubo de vida", () => {
    const ornn = buildChampionProfile({
      tags: ["Tank"],
      stats: BASE,
      abilities: withSkill(["FIGHTER", "TANK", "VANGUARD"], { ad: 1.1, defense: true }),
    });
    expect(ornn.tank).toBe(true);
    const g = generateBuild({ catalog: CATALOG, profile: ornn, archetype: "damage" });
    expect(names(g.items)).toContain("Thornmail");
    const thorn = g.picks.find((p) => p.itemId === 3075)!;
    expect(thorn.reasons).toContain("Passiva de dano");
    for (const p of g.picks) expect(p.reasons).not.toContain("Roubo de vida");
  });

  it("explica cada item com stats relevantes", () => {
    const g = generateBuild({ catalog: CATALOG, profile: marksman, archetype: "damage" });
    for (const p of g.picks) expect(p.reasons.length).toBeGreaterThan(0);
  });
});
