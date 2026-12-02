/**
 * Equilíbrio ouro → eHP (wiki LoL).
 * Físico: HP ?= 7.5 × (Armor + 100)
 * Mágico: HP ?= 6.75 × (MR + 100)
 *
 * Acima da linha → resistência do tipo ainda compensa.
 * Abaixo → priorize vida.
 * Só faz sentido sob dano quase puro daquele tipo.
 */

export type DamageAxis = "physical" | "magic" | "mixed";

export type EhpPreference = "armor" | "mr" | "health";

export type EhpBalanceResult = {
  axis: DamageAxis;
  prefer: EhpPreference;
  threshold: number;
  maxHealth: number;
  armor: number;
  magicResist: number;
  /** Uma linha para o companion. */
  tip: string;
  /** Tag DDragon a promover na build (se existir no sufixo). */
  promoteTag: "Armor" | "SpellBlock" | "Health" | null;
};

const ARMOR_HP_SLOPE = 7.5;
const MR_HP_SLOPE = 6.75;

export function physicalThreshold(armor: number): number {
  return ARMOR_HP_SLOPE * (armor + 100);
}

export function magicThreshold(mr: number): number {
  return MR_HP_SLOPE * (mr + 100);
}

/**
 * Inferência grosseira do eixo de dano do laner pelos tags do inventário.
 * Sem tags → mixed (silencia tip ofensivo de resist).
 */
export function inferDamageAxisFromItemTags(
  tags: Iterable<string>,
): DamageAxis {
  const set = new Set(tags);
  const adish =
    set.has("Damage") ||
    set.has("CriticalStrike") ||
    set.has("AttackSpeed") ||
    set.has("ArmorPenetration") ||
    set.has("LifeSteal");
  const apish =
    set.has("SpellDamage") ||
    set.has("MagicPenetration") ||
    set.has("SpellVamp");

  if (adish && !apish) return "physical";
  if (apish && !adish) return "magic";
  if (adish && apish) return "mixed";
  return "mixed";
}

export function evaluateEhpBalance(input: {
  maxHealth: number;
  armor: number;
  magicResist: number;
  axis: DamageAxis;
}): EhpBalanceResult | null {
  const maxHealth = Number(input.maxHealth);
  const armor = Number(input.armor);
  const magicResist = Number(input.magicResist);
  if (
    !Number.isFinite(maxHealth) ||
    maxHealth <= 0 ||
    !Number.isFinite(armor) ||
    !Number.isFinite(magicResist)
  ) {
    return null;
  }

  if (input.axis === "mixed") {
    return {
      axis: "mixed",
      prefer: "health",
      threshold: 0,
      maxHealth,
      armor,
      magicResist,
      tip: "Dano misto no laner — vida costuma valer mais que stack de uma resist.",
      promoteTag: "Health",
    };
  }

  if (input.axis === "physical") {
    const threshold = physicalThreshold(armor);
    const preferArmor = maxHealth >= threshold;
    return {
      axis: "physical",
      prefer: preferArmor ? "armor" : "health",
      threshold,
      maxHealth,
      armor,
      magicResist,
      tip: preferArmor
        ? "Vs AD: armadura ainda compensa (HP acima da linha 7,5×(armor+100))."
        : "Vs AD: priorize vida agora (HP abaixo da linha de equilíbrio).",
      promoteTag: preferArmor ? "Armor" : "Health",
    };
  }

  const threshold = magicThreshold(magicResist);
  const preferMr = maxHealth >= threshold;
  return {
    axis: "magic",
    prefer: preferMr ? "mr" : "health",
    threshold,
    maxHealth,
    armor,
    magicResist,
    tip: preferMr
      ? "Vs AP: MR ainda compensa (HP acima da linha 6,75×(MR+100))."
      : "Vs AP: priorize vida agora (HP abaixo da linha de equilíbrio).",
    promoteTag: preferMr ? "SpellBlock" : "Health",
  };
}
