import {
  championStatsAtLevel,
  emptyFlatItemStats,
  sumFlatItemStats,
  type ChampionBaseStats,
  type FlatItemStats,
  type ItemCatalogEntry,
} from "@/lib/ddragon";

export type CombatTotals = {
  hp: number;
  mana: number;
  ad: number;
  ap: number;
  armor: number;
  mr: number;
  attackSpeed: number;
  crit: number;
  /** Multiplicador de crit (1.75 base + flat do item). */
  critDamage: number;
  moveSpeed: number;
  abilityHaste: number;
  lethality: number;
  armorPenPercent: number;
  magicPenFlat: number;
  magicPenPercent: number;
  lifeSteal: number;
};

export type BuildCalcResult = {
  base: ReturnType<typeof championStatsAtLevel>;
  fromItems: FlatItemStats;
  totals: CombatTotals;
  aaDpsPhysical: number;
  aaDamagePerHit: number;
};

export function mitigateDamage(
  raw: number,
  resist: number,
  flatPen: number,
  percentPen: number,
): number {
  const afterFlat = Math.max(0, resist - flatPen);
  const effective = afterFlat * (1 - Math.min(1, Math.max(0, percentPen)));
  return raw * (100 / (100 + effective));
}

/**
 * Stats totais + DPS de auto vs dummy.
 * Crit médio: dmg * (1 + crit * (critDamage - 1)).
 */
export function calculateBuild(input: {
  champBase: ChampionBaseStats;
  level: number;
  itemIds: number[];
  itemCatalog: Iterable<ItemCatalogEntry>;
  dummyArmor?: number;
  dummyMr?: number;
}): BuildCalcResult {
  const byId = new Map(
    [...input.itemCatalog].map((i) => [i.id, i] as const),
  );
  const itemStats = input.itemIds
    .filter((id) => id > 0)
    .map((id) => byId.get(id)?.stats ?? emptyFlatItemStats());
  const fromItems = sumFlatItemStats(itemStats);
  const base = championStatsAtLevel(input.champBase, input.level);

  const attackSpeed = base.attackSpeed * (1 + fromItems.attackSpeed);
  const crit = Math.min(1, base.crit + fromItems.crit);
  const critDamage = 1.75 + fromItems.critDamage;
  const ad = base.ad + fromItems.ad;
  const totals: CombatTotals = {
    hp: base.hp + fromItems.hp,
    mana: base.mana + fromItems.mana,
    ad,
    ap: fromItems.ap,
    armor: base.armor + fromItems.armor,
    mr: base.mr + fromItems.mr,
    attackSpeed,
    crit,
    critDamage,
    moveSpeed:
      (base.moveSpeed + fromItems.moveSpeedFlat) *
      (1 + fromItems.moveSpeedPercent),
    abilityHaste: fromItems.abilityHaste,
    lethality: fromItems.lethality,
    armorPenPercent: fromItems.armorPenPercent,
    magicPenFlat: fromItems.magicPenFlat,
    magicPenPercent: fromItems.magicPenPercent,
    lifeSteal: fromItems.lifeSteal,
  };

  const avgHit =
    ad * (1 + crit * (critDamage - 1));
  const dummyArmor = input.dummyArmor ?? 100;
  const aaDamagePerHit = mitigateDamage(
    avgHit,
    dummyArmor,
    totals.lethality,
    totals.armorPenPercent,
  );
  const aaDpsPhysical = aaDamagePerHit * Math.max(0.2, attackSpeed);

  return {
    base,
    fromItems,
    totals,
    aaDpsPhysical,
    aaDamagePerHit,
  };
}
