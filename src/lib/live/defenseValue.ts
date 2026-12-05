import type { FlatItemStats, ItemCatalogEntry } from "@/lib/ddragon";

/**
 * Vida vs resistência por ouro, contra a mistura real de dano do time inimigo.
 *
 * Ouro: 1 armadura = 20g = 7,5 HP; 1 RM = 18g = 6,75 HP (2,67g/HP).
 * Com fração p de dano físico e armadura efetiva A (após penetração):
 *   dano por HP:  D = p·100/(100+A) + q·100/(100+M)
 *   eHP = HP / D
 * Armadura rende mais eHP por ouro que vida quando
 *   HP·p·k·100 / ((100+A)²·D) > 7,5      (k = 1 − %pen)
 * Com p = 1 e sem penetração isso é exatamente HP > 7,5·(100+A).
 */

export const HP_PER_ARMOR_GOLD = 7.5;
export const HP_PER_MR_GOLD = 6.75;
/** Margem para não alternar a dica a cada ponto de stat. */
const DECISION_MARGIN = 1.15;
/** Peso do prior do campeão frente ao ouro em itens (≈ 1 lendário). */
const PRIOR_GOLD = 1500;
/** Valor mínimo de stats defensivos no preço para entrar como sugestão. */
const MIN_DEFENSIVE_SHARE = 0.7;

export type EnemyInput = {
  championId: number;
  level: number;
  itemIds: number[];
};

export type EnemyThreat = {
  championId: number;
  /** Peso no dano do time (ouro em itens + nível). */
  weight: number;
  /** Fração física 0–1 do dano deste inimigo. */
  physical: number;
  lethality: number;
  armorPenPercent: number;
  magicPenFlat: number;
  magicPenPercent: number;
};

export type DefenseMix = {
  physical: number;
  magic: number;
  lethality: number;
  armorPenPercent: number;
  magicPenFlat: number;
  magicPenPercent: number;
};

export type DefenseEval = {
  mix: DefenseMix;
  effectiveArmor: number;
  effectiveMr: number;
  ehp: number;
  /** eHP por ouro da armadura ÷ eHP por ouro da vida (>1 = armadura rende mais). */
  armorVsHealth: number;
  mrVsHealth: number;
  /** "balanced": perto do equilíbrio — não empurra nenhum stat. */
  prefer: "armor" | "mr" | "health" | "balanced";
  promoteTag: "Armor" | "SpellBlock" | "Health" | null;
  tip: string;
};

function sumStats(
  itemIds: number[],
  catalog: Map<number, ItemCatalogEntry>,
): { stats: FlatItemStats | null; adGold: number; apGold: number; gold: number } {
  let adGold = 0;
  let apGold = 0;
  let gold = 0;
  let stats: FlatItemStats | null = null;
  for (const id of itemIds) {
    const it = catalog.get(id);
    if (!it) continue;
    gold += it.gold;
    const s = it.stats;
    adGold +=
      s.ad * 35 +
      s.lethality * 30 +
      s.attackSpeed * 2500 +
      s.crit * 4000 +
      s.armorPenPercent * 2500;
    apGold += s.ap * 20 + s.magicPenFlat * 31 + s.magicPenPercent * 2500;
    if (!stats) stats = { ...s };
    else {
      stats.lethality += s.lethality;
      stats.armorPenPercent = Math.max(stats.armorPenPercent, s.armorPenPercent);
      stats.magicPenFlat += s.magicPenFlat;
      stats.magicPenPercent = Math.max(stats.magicPenPercent, s.magicPenPercent);
    }
  }
  return { stats, adGold, apGold, gold };
}

/** Prior físico pelo campeão (DDragon info attack/magic); 0.5 sem dado. */
export function physicalPrior(info?: { attack: number; magic: number } | null) {
  const a = info?.attack ?? 0;
  const m = info?.magic ?? 0;
  return a + m > 0 ? a / (a + m) : 0.5;
}

export function enemyThreat(
  enemy: EnemyInput,
  catalog: Map<number, ItemCatalogEntry>,
  prior: number,
): EnemyThreat {
  const { stats, adGold, apGold, gold } = sumStats(enemy.itemIds, catalog);
  const physical =
    (prior * PRIOR_GOLD + adGold) / (PRIOR_GOLD + adGold + apGold);
  return {
    championId: enemy.championId,
    weight: 500 + gold + enemy.level * 100,
    physical: Math.min(1, Math.max(0, physical)),
    lethality: stats?.lethality ?? 0,
    armorPenPercent: stats?.armorPenPercent ?? 0,
    magicPenFlat: stats?.magicPenFlat ?? 0,
    magicPenPercent: stats?.magicPenPercent ?? 0,
  };
}

export function combineThreats(threats: EnemyThreat[]): DefenseMix {
  let phys = 0;
  let mag = 0;
  let leth = 0;
  let apen = 0;
  let mflat = 0;
  let mpen = 0;
  for (const t of threats) {
    const pw = t.weight * t.physical;
    const mw = t.weight * (1 - t.physical);
    phys += pw;
    mag += mw;
    leth += pw * t.lethality;
    apen += pw * t.armorPenPercent;
    mflat += mw * t.magicPenFlat;
    mpen += mw * t.magicPenPercent;
  }
  const total = phys + mag;
  if (total <= 0) {
    return {
      physical: 0.5,
      magic: 0.5,
      lethality: 0,
      armorPenPercent: 0,
      magicPenFlat: 0,
      magicPenPercent: 0,
    };
  }
  return {
    physical: phys / total,
    magic: mag / total,
    lethality: phys > 0 ? leth / phys : 0,
    armorPenPercent: phys > 0 ? apen / phys : 0,
    magicPenFlat: mag > 0 ? mflat / mag : 0,
    magicPenPercent: mag > 0 ? mpen / mag : 0,
  };
}

function effectiveResist(raw: number, penPercent: number, flat: number) {
  return Math.max(0, raw * (1 - penPercent) - flat);
}

function damagePerHp(mix: DefenseMix, effArmor: number, effMr: number) {
  return (
    (mix.physical * 100) / (100 + effArmor) + (mix.magic * 100) / (100 + effMr)
  );
}

export function ehpFor(
  hp: number,
  armor: number,
  mr: number,
  mix: DefenseMix,
): number {
  const a = effectiveResist(armor, mix.armorPenPercent, mix.lethality);
  const m = effectiveResist(mr, mix.magicPenPercent, mix.magicPenFlat);
  return hp / damagePerHp(mix, a, m);
}

export function evaluateDefense(input: {
  maxHealth: number;
  armor: number;
  magicResist: number;
  mix: DefenseMix;
}): DefenseEval | null {
  const { maxHealth: hp, armor, magicResist: mr, mix } = input;
  if (![hp, armor, mr].every(Number.isFinite) || hp <= 0) return null;

  const effArmor = effectiveResist(armor, mix.armorPenPercent, mix.lethality);
  const effMr = effectiveResist(mr, mix.magicPenPercent, mix.magicPenFlat);
  const D = damagePerHp(mix, effArmor, effMr);
  // Penetração plana zerando a resist: o ponto extra é comido antes de contar.
  const kArmor = armor * (1 - mix.armorPenPercent) > mix.lethality
    ? 1 - mix.armorPenPercent
    : 0;
  const kMr = mr * (1 - mix.magicPenPercent) > mix.magicPenFlat
    ? 1 - mix.magicPenPercent
    : 0;

  const armorVsHealth =
    (hp * mix.physical * kArmor * 100) /
    ((100 + effArmor) ** 2 * D) /
    HP_PER_ARMOR_GOLD;
  const mrVsHealth =
    (hp * mix.magic * kMr * 100) / ((100 + effMr) ** 2 * D) / HP_PER_MR_GOLD;

  let prefer: DefenseEval["prefer"] = "balanced";
  const best = Math.max(armorVsHealth, mrVsHealth);
  if (best >= DECISION_MARGIN) {
    prefer = armorVsHealth >= mrVsHealth ? "armor" : "mr";
  } else if (best <= 1 / DECISION_MARGIN) {
    prefer = "health";
  }

  const physPct = Math.round(mix.physical * 100);
  const mixText = `${physPct}% físico / ${100 - physPct}% mágico`;
  const fmt = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const tip =
    prefer === "armor"
      ? `Armadura rende ${fmt(armorVsHealth)}× mais vida efetiva por ouro que vida (dano inimigo ${mixText}).`
      : prefer === "mr"
        ? `RM rende ${fmt(mrVsHealth)}× mais vida efetiva por ouro que vida (dano inimigo ${mixText}).`
        : prefer === "health"
          ? `Vida rende mais por ouro agora (armadura ${fmt(armorVsHealth)}×, RM ${fmt(mrVsHealth)}× — dano inimigo ${mixText}).`
          : `Vida e resistência rendem parecido por ouro (armadura ${fmt(armorVsHealth)}×, RM ${fmt(mrVsHealth)}× — dano inimigo ${mixText}). Siga a build.`;

  return {
    mix,
    effectiveArmor: effArmor,
    effectiveMr: effMr,
    ehp: hp / D,
    armorVsHealth,
    mrVsHealth,
    prefer,
    promoteTag:
      prefer === "armor"
        ? "Armor"
        : prefer === "mr"
          ? "SpellBlock"
          : prefer === "health"
            ? "Health"
            : null,
    tip,
  };
}

/** Ganho de vida efetiva (fração) somando vida/armadura/RM aos seus atributos. */
export function ehpGainFromStats(input: {
  maxHealth: number;
  armor: number;
  magicResist: number;
  mix: DefenseMix;
  add: { hp: number; armor: number; mr: number };
}): number {
  const base = ehpFor(input.maxHealth, input.armor, input.magicResist, input.mix);
  if (!(base > 0)) return 0;
  const after = ehpFor(
    input.maxHealth + input.add.hp,
    input.armor + input.add.armor,
    input.magicResist + input.add.mr,
    input.mix,
  );
  return after / base - 1;
}

export type DefensiveBuy = {
  itemId: number;
  gold: number;
  /** Ganho de vida efetiva (fração, ex. 0.12 = +12%). */
  ehpGain: number;
};

/**
 * Melhores compras defensivas puras com o ouro atual, por ganho de eHP.
 * Só itens cujo preço é quase todo HP/armadura/RM — o resto da build
 * (passivas, dano) continua sendo decisão da build salva.
 */
export function bestDefensiveBuys(input: {
  catalog: ItemCatalogEntry[];
  gold: number;
  maxHealth: number;
  armor: number;
  magicResist: number;
  mix: DefenseMix;
  ownedIds: Iterable<number>;
  limit?: number;
}): DefensiveBuy[] {
  const owned = new Set(input.ownedIds);
  const base = ehpFor(input.maxHealth, input.armor, input.magicResist, input.mix);
  if (!(base > 0)) return [];
  const out: DefensiveBuy[] = [];
  for (const it of input.catalog) {
    if (it.gold <= 0 || it.gold > input.gold) continue;
    if (it.rank !== "component" && it.rank !== "legendary") continue;
    if (it.rank === "legendary" && owned.has(it.id)) continue;
    const s = it.stats;
    const defGold = s.hp * 2.67 + s.armor * 20 + s.mr * 18;
    if (defGold < it.gold * MIN_DEFENSIVE_SHARE) continue;
    const after = ehpFor(
      input.maxHealth + s.hp,
      input.armor + s.armor,
      input.magicResist + s.mr,
      input.mix,
    );
    out.push({ itemId: it.id, gold: it.gold, ehpGain: after / base - 1 });
  }
  return out
    .sort((a, b) => b.ehpGain - a.ehpGain || a.gold - b.gold)
    .slice(0, input.limit ?? 2);
}
