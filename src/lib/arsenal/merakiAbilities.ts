export type SkillSlot = "Q" | "W" | "E" | "R" | "P";

export type SkillDamageEffect = {
  attribute: string;
  /** Base por rank da skill (tamanho = maxRank). */
  baseByRank: number[];
  ratioAd: number;
  ratioAp: number;
  ratioHp: number;
  ratioBonusAd: number;
  /** Escala com HP bônus, armadura ou RM — usado só no perfil, não no dano. */
  defenseScaling?: boolean;
  damageType: "physical" | "magic" | "true" | "unknown";
};

export type ChampionSkill = {
  slot: SkillSlot;
  name: string;
  maxRank: number;
  damaging: boolean;
  effects: SkillDamageEffect[];
};

export type ChampionProfileRaw = {
  adaptiveType: "PHYSICAL_DAMAGE" | "MAGIC_DAMAGE" | null;
  attackType: "MELEE" | "RANGED" | null;
  /** MANA, ENERGY, FRENZY, NONE… */
  resource: string | null;
  /** Ex.: JUGGERNAUT, DIVER, MARKSMAN, BURST, ENCHANTER. */
  roles: string[];
  /** 0–100: 0 = depende de ataque básico, 100 = de habilidades. */
  abilityReliance: number | null;
};

export type ChampionAbilities = {
  key: string;
  championId: number;
  skills: ChampionSkill[];
  profile: ChampionProfileRaw;
};

type MerakiModifier = {
  values?: number[];
  units?: string[];
};

type MerakiLeveling = {
  attribute?: string;
  modifiers?: MerakiModifier[];
};

type MerakiEffect = {
  description?: string;
  leveling?: MerakiLeveling[];
};

type MerakiAbility = {
  name?: string;
  maxrank?: number;
  effects?: MerakiEffect[];
};

function parseUnitRatio(unit: string): {
  ratioAd: number;
  ratioAp: number;
  ratioHp: number;
  ratioBonusAd: number;
  isPercent: boolean;
} {
  const u = unit.trim().toLowerCase();
  const isPercent = u.includes("%");
  if (u.includes("% bAD".toLowerCase()) || u.includes("% bonus ad")) {
    return { ratioAd: 0, ratioAp: 0, ratioHp: 0, ratioBonusAd: 1, isPercent };
  }
  if (u.includes("% ad") || u === "ad" || u.includes("%ad")) {
    return { ratioAd: 1, ratioAp: 0, ratioHp: 0, ratioBonusAd: 0, isPercent };
  }
  if (u.includes("% ap") || u === "ap" || u.includes("%ap")) {
    return { ratioAd: 0, ratioAp: 1, ratioHp: 0, ratioBonusAd: 0, isPercent };
  }
  if (
    u.includes("% health") ||
    u.includes("% hp") ||
    u.includes("% max health") ||
    u.includes("% maximum health")
  ) {
    return { ratioAd: 0, ratioAp: 0, ratioHp: 1, ratioBonusAd: 0, isPercent };
  }
  return { ratioAd: 0, ratioAp: 0, ratioHp: 0, ratioBonusAd: 0, isPercent };
}

function isDefenseUnit(unit: string): boolean {
  const u = unit.trim().toLowerCase();
  if (!u.includes("%") || u.includes("target")) return false;
  return (
    u.includes("bonus health") ||
    u.includes("bonus hp") ||
    u.includes("armor") ||
    u.includes("magic resist")
  );
}

function inferDamageType(
  attribute: string,
  description: string,
): SkillDamageEffect["damageType"] {
  const t = `${attribute} ${description}`.toLowerCase();
  if (t.includes("true damage")) return "true";
  if (t.includes("magic")) return "magic";
  if (t.includes("physical")) return "physical";
  return "unknown";
}

function parseLeveling(
  leveling: MerakiLeveling,
  description: string,
  maxRank: number,
): SkillDamageEffect | null {
  const attribute = leveling.attribute ?? "Damage";
  const mods = leveling.modifiers ?? [];
  if (mods.length === 0) return null;

  let baseByRank: number[] = [];
  let ratioAd = 0;
  let ratioAp = 0;
  let ratioHp = 0;
  let ratioBonusAd = 0;
  let defenseScaling = false;

  for (const mod of mods) {
    const values = (mod.values ?? []).map(Number).filter((n) => Number.isFinite(n));
    if (values.length === 0) continue;
    const unit = (mod.units ?? [])[0] ?? "";
    const parsed = parseUnitRatio(unit);

    if (isDefenseUnit(unit)) {
      defenseScaling = true;
    } else if (
      parsed.ratioAd ||
      parsed.ratioAp ||
      parsed.ratioHp ||
      parsed.ratioBonusAd
    ) {
      // values are percentages when unit has %
      const scale = parsed.isPercent ? 0.01 : 1;
      const v = values[0] ?? 0;
      ratioAd += parsed.ratioAd * v * scale;
      ratioAp += parsed.ratioAp * v * scale;
      ratioHp += parsed.ratioHp * v * scale;
      ratioBonusAd += parsed.ratioBonusAd * v * scale;
    } else {
      // base damage — take first maxRank values (or interpolate if longer = per champ level)
      if (values.length >= maxRank && values.length <= 6) {
        baseByRank = values.slice(0, maxRank);
      } else if (values.length === 18) {
        // per champion level — map roughly to ranks later; use evenly spaced
        baseByRank = Array.from({ length: maxRank }, (_, i) => {
          const idx = Math.min(
            17,
            Math.round((i / Math.max(1, maxRank - 1)) * 17),
          );
          return values[idx]!;
        });
      } else if (values.length === 1) {
        baseByRank = Array(maxRank).fill(values[0]);
      } else if (baseByRank.length === 0) {
        baseByRank = values.slice(0, maxRank);
        while (baseByRank.length < maxRank) {
          baseByRank.push(baseByRank[baseByRank.length - 1] ?? 0);
        }
      }
    }
  }

  const hasDamage =
    baseByRank.some((v) => v > 0) ||
    ratioAd > 0 ||
    ratioAp > 0 ||
    ratioHp > 0 ||
    ratioBonusAd > 0 ||
    defenseScaling;
  if (!hasDamage) return null;

  if (baseByRank.length === 0) {
    baseByRank = Array(maxRank).fill(0);
  }

  return {
    attribute,
    baseByRank,
    ratioAd,
    ratioAp,
    ratioHp,
    ratioBonusAd,
    ...(defenseScaling ? { defenseScaling } : {}),
    damageType: inferDamageType(attribute, description),
  };
}

function parseAbility(
  slot: SkillSlot,
  list: MerakiAbility[] | undefined,
): ChampionSkill | null {
  const ability = list?.[0];
  if (!ability?.name) return null;
  const maxRank =
    slot === "R" ? 3 : slot === "P" ? 1 : Number(ability.maxrank) || 5;
  const effects: SkillDamageEffect[] = [];
  for (const effect of ability.effects ?? []) {
    for (const leveling of effect.leveling ?? []) {
      const parsed = parseLeveling(
        leveling,
        effect.description ?? "",
        maxRank,
      );
      if (parsed) effects.push(parsed);
    }
  }
  return {
    slot,
    name: ability.name,
    maxRank,
    damaging: effects.length > 0,
    effects,
  };
}

type MerakiChampionRaw = {
  id?: number;
  key?: string;
  abilities?: Record<string, MerakiAbility[]>;
  adaptiveType?: string | null;
  attackType?: string | null;
  resource?: string | null;
  roles?: string[] | null;
  attributeRatings?: { abilityReliance?: number | null } | null;
};

function parseProfile(raw: MerakiChampionRaw): ChampionProfileRaw {
  const adaptive = raw.adaptiveType?.toUpperCase();
  const attack = raw.attackType?.toUpperCase();
  const reliance = Number(raw.attributeRatings?.abilityReliance);
  return {
    adaptiveType:
      adaptive === "PHYSICAL_DAMAGE" || adaptive === "MAGIC_DAMAGE"
        ? adaptive
        : null,
    attackType: attack === "MELEE" || attack === "RANGED" ? attack : null,
    resource: raw.resource ? raw.resource.toUpperCase() : null,
    roles: (raw.roles ?? []).map((r) => String(r).toUpperCase()),
    abilityReliance: Number.isFinite(reliance) ? reliance : null,
  };
}

export function parseMerakiChampion(
  raw: MerakiChampionRaw,
): ChampionAbilities | null {
  const key = raw.key;
  const championId = Number(raw.id);
  if (!key || !Number.isFinite(championId)) return null;
  const abilities = raw.abilities ?? {};
  const skills: ChampionSkill[] = [];
  for (const slot of ["Q", "W", "E", "R", "P"] as SkillSlot[]) {
    const skill = parseAbility(slot, abilities[slot]);
    if (skill) skills.push(skill);
  }
  return { key, championId, skills, profile: parseProfile(raw) };
}

export async function fetchMerakiAbilities(
  championKey: string,
): Promise<ChampionAbilities | null> {
  const key = championKey.trim();
  if (!key) return null;
  try {
    const res = await fetch(
      `https://cdn.merakianalytics.com/riot/lol/resources/latest/en-US/champions/${encodeURIComponent(key)}.json`,
      { next: { revalidate: 3600 } },
    );
    if (!res.ok) return null;
    return parseMerakiChampion((await res.json()) as MerakiChampionRaw);
  } catch {
    return null;
  }
}
