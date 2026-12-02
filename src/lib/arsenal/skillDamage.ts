import { mitigateDamage, type CombatTotals } from "@/lib/arsenal/buildCalc";
import type {
  ChampionAbilities,
  ChampionSkill,
  SkillDamageEffect,
  SkillSlot,
} from "@/lib/arsenal/merakiAbilities";

export type SkillDamageLine = {
  attribute: string;
  raw: number;
  mitigated: number | null;
  damageType: SkillDamageEffect["damageType"];
};

export type SkillDamageResult = {
  slot: SkillSlot;
  name: string;
  rank: number;
  damaging: boolean;
  lines: SkillDamageLine[];
  /** Soma dos mitigated (ou raw se true/unknown). */
  totalMitigated: number | null;
};

function effectDamage(
  effect: SkillDamageEffect,
  rank: number,
  totals: CombatTotals,
  bonusAd: number,
): number {
  const idx = Math.min(
    effect.baseByRank.length - 1,
    Math.max(0, rank - 1),
  );
  const base = effect.baseByRank[idx] ?? 0;
  return (
    base +
    effect.ratioAd * totals.ad +
    effect.ratioBonusAd * bonusAd +
    effect.ratioAp * totals.ap +
    effect.ratioHp * totals.hp
  );
}

export function calculateSkillDamage(input: {
  abilities: ChampionAbilities;
  totals: CombatTotals;
  /** AD do champ sem itens — para bonus AD. */
  baseAd: number;
  ranks: Partial<Record<SkillSlot, number>>;
  dummyArmor: number;
  dummyMr: number;
}): SkillDamageResult[] {
  const bonusAd = Math.max(0, input.totals.ad - input.baseAd);
  const out: SkillDamageResult[] = [];

  for (const skill of input.abilities.skills) {
    if (skill.slot === "P") continue;
    const rank = Math.min(
      skill.maxRank,
      Math.max(1, input.ranks[skill.slot] ?? skill.maxRank),
    );
    if (!skill.damaging) {
      out.push({
        slot: skill.slot,
        name: skill.name,
        rank,
        damaging: false,
        lines: [],
        totalMitigated: null,
      });
      continue;
    }

    const lines: SkillDamageLine[] = [];
    let sum = 0;
    let anyMitigated = false;

    for (const effect of skill.effects) {
      const raw = effectDamage(effect, rank, input.totals, bonusAd);
      let mitigated: number | null = raw;
      if (effect.damageType === "physical") {
        mitigated = mitigateDamage(
          raw,
          input.dummyArmor,
          input.totals.lethality,
          input.totals.armorPenPercent,
        );
        anyMitigated = true;
      } else if (effect.damageType === "magic") {
        mitigated = mitigateDamage(
          raw,
          input.dummyMr,
          input.totals.magicPenFlat,
          input.totals.magicPenPercent,
        );
        anyMitigated = true;
      } else if (effect.damageType === "true") {
        mitigated = raw;
        anyMitigated = true;
      } else {
        mitigated = raw;
        anyMitigated = true;
      }
      lines.push({
        attribute: effect.attribute,
        raw,
        mitigated,
        damageType: effect.damageType,
      });
      sum += mitigated ?? 0;
    }

    out.push({
      slot: skill.slot,
      name: skill.name,
      rank,
      damaging: true,
      lines,
      totalMitigated: anyMitigated ? sum : null,
    });
  }

  return out;
}

export function skillBySlot(
  abilities: ChampionAbilities,
  slot: SkillSlot,
): ChampionSkill | undefined {
  return abilities.skills.find((s) => s.slot === slot);
}
