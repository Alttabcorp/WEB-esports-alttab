import type {
  ChampionBaseStats,
  FlatItemStats,
  ItemCatalogEntry,
} from "@/lib/ddragon";
import type { ChampionAbilities } from "@/lib/arsenal/merakiAbilities";

export type GenArchetype = "damage" | "bruiser" | "tank";

export const GEN_ARCHETYPE_LABEL: Record<GenArchetype, string> = {
  damage: "Dano",
  bruiser: "Bruiser",
  tank: "Tank",
};

export type ChampionBuildProfile = {
  damage: "physical" | "magic";
  ranged: boolean;
  usesMana: boolean;
  /** Dano vem mais de ataque básico que de skills. */
  autoAttacker: boolean;
  /** Crit faz sentido (atirador / AA à distância). */
  critUser: boolean;
  /** Skills escalam com HP — tank/bruiser também gera dano. */
  hpScaling: boolean;
  /** Letalidade só rende em assassino (burst curto). */
  assassin: boolean;
  /** Classe tank (não mago-tank como Malphite/Cho): "Dano" mantém resistências. */
  tank: boolean;
  /** Linhas legíveis do porquê do perfil. */
  summary: string[];
};

export type GeneratedPick = {
  itemId: number;
  reasons: string[];
};

export type GeneratedBuild = {
  archetype: GenArchetype;
  items: number[];
  picks: GeneratedPick[];
  notes: string[];
};

type StatKey = keyof FlatItemStats;

/** Valor em ouro por unidade (referência de eficiência de ouro do SR). */
const GOLD_VALUE: Record<StatKey, number> = {
  ad: 35,
  ap: 20,
  armor: 20,
  mr: 18,
  hp: 2.67,
  mana: 1.4,
  attackSpeed: 2500,
  crit: 4000,
  moveSpeedFlat: 12,
  moveSpeedPercent: 3950,
  critDamage: 0,
  lethality: 30,
  armorPenPercent: 2500,
  magicPenFlat: 31,
  magicPenPercent: 2500,
  lifeSteal: 3000,
  omnivamp: 4000,
  abilityHaste: 26.67,
  tenacity: 1500,
};

const STAT_LABEL: Partial<Record<StatKey, string>> = {
  ad: "AD",
  ap: "AP",
  armor: "Armadura",
  mr: "RM",
  hp: "HP",
  mana: "Mana",
  attackSpeed: "Vel. ataque",
  crit: "Crítico",
  moveSpeedFlat: "Vel. mov.",
  moveSpeedPercent: "Vel. mov.",
  lethality: "Letalidade",
  armorPenPercent: "Pen. armadura",
  magicPenFlat: "Pen. mágica",
  magicPenPercent: "Pen. mágica",
  lifeSteal: "Roubo de vida",
  omnivamp: "Omnivamp",
  abilityHaste: "Aceleração",
  tenacity: "Tenacidade",
};

/** Itens de suporte/encantador — não fazem sentido em build de dano/bruiser/tank solo. */
const SUPPORT_ITEM_IDS = new Set([
  3107, 3222, 3190, 3109, 3050, 2524, 6617, 6620, 2065, 4005, 6616, 3504,
  6621, 3011,
]);

/**
 * Passiva de dano que escala com HP/resistência (Sunfire, Hollow Radiance,
 * Thornmail, Heartsteel, Unending, Iceborn, Dead Man's) — é o dano real de um
 * tank e não aparece nos stats.
 */
const TANK_DAMAGE_ITEM_IDS = new Set([3068, 6664, 3075, 3084, 2502, 6662, 3742]);
/** Valor em ouro atribuído à passiva — estimativa, não simulação. */
const TANK_DAMAGE_PASSIVE_GOLD = 1500;
const TANK_DAMAGE_FACTOR: Record<GenArchetype, number> = {
  damage: 1,
  bruiser: 0.5,
  tank: 0.3,
};

function isTankDamageItem(item: ItemCatalogEntry, profile: ChampionBuildProfile) {
  return profile.tank && TANK_DAMAGE_ITEM_IDS.has(item.id);
}

/** Passivas que exigem mana para funcionar (Manamune, Archangel's, Winter's…). */
const MANA_PASSIVES = new Set(["Awe", "Manaflow"]);

const ROLE_LABEL: Record<string, string> = {
  JUGGERNAUT: "juggernaut",
  DIVER: "diver",
  FIGHTER: "lutador",
  ASSASSIN: "assassino",
  MARKSMAN: "atirador",
  MAGE: "mago",
  BURST: "burst",
  BATTLEMAGE: "battlemage",
  ARTILLERY: "artilharia",
  TANK: "tank",
  VANGUARD: "vanguarda",
  WARDEN: "guardião",
  ENCHANTER: "encantador",
  CATCHER: "catcher",
  SKIRMISHER: "skirmisher",
  SPECIALIST: "especialista",
};

export function buildChampionProfile(input: {
  tags: string[];
  stats: ChampionBaseStats;
  abilities: ChampionAbilities | null;
}): ChampionBuildProfile {
  const raw = input.abilities?.profile ?? null;
  const roles = raw?.roles ?? [];
  const tags = input.tags;

  let adRatio = 0;
  let apRatio = 0;
  let hpRatio = 0;
  let defenseScaling = false;
  for (const s of input.abilities?.skills ?? []) {
    for (const e of s.effects) {
      adRatio += e.ratioAd + e.ratioBonusAd;
      apRatio += e.ratioAp;
      hpRatio += e.ratioHp;
      if (e.defenseScaling) defenseScaling = true;
    }
  }

  // adaptiveType vem dos stats base (Leona/Rammus/Shen saem "físico"), não da
  // escala das skills — quando as skills são claramente de um tipo, elas mandam.
  // Só sobrescreve quando o outro tipo é praticamente zero (Yorick tem AP nos
  // lacaios, mas é AD). Juggernaut fica fora: o Q do Nasus é dano no ataque
  // básico e não aparece como razão de AD.
  const damage: ChampionBuildProfile["damage"] =
    apRatio > 0.3 && adRatio < 0.15 && !roles.includes("JUGGERNAUT")
      ? "magic"
      : adRatio > 0.3 && apRatio < 0.15
        ? "physical"
        : raw?.adaptiveType === "MAGIC_DAMAGE"
          ? "magic"
          : raw?.adaptiveType === "PHYSICAL_DAMAGE"
            ? "physical"
            : apRatio > adRatio || tags.includes("Mage")
              ? "magic"
              : "physical";
  const tank =
    (roles.includes("TANK") || (roles.length === 0 && tags.includes("Tank"))) &&
    !roles.includes("MAGE");

  const ranged = raw?.attackType
    ? raw.attackType === "RANGED"
    : input.stats.attackrange > 325;

  const resource = raw?.resource ?? null;
  const usesMana = resource ? resource === "MANA" : input.stats.mp > 0;

  const reliance = raw?.abilityReliance;
  const isMarksman = roles.includes("MARKSMAN") || tags.includes("Marksman");
  const autoAttacker =
    isMarksman || (reliance != null ? reliance <= 35 : false);
  const critUser = isMarksman || (autoAttacker && ranged);
  const hpScaling = hpRatio > 0.01 || defenseScaling;
  const assassin =
    roles.includes("ASSASSIN") ||
    (roles.length === 0 && tags.includes("Assassin"));

  const summary: string[] = [];
  summary.push(
    `${damage === "magic" ? "Dano mágico" : "Dano físico"} · ${ranged ? "à distância" : "corpo a corpo"}`,
  );
  if (reliance != null) {
    summary.push(
      autoAttacker
        ? `Depende de ataque básico (${100 - reliance}% AA)`
        : `Depende de habilidades (${reliance}% skills)`,
    );
  }
  summary.push(
    usesMana
      ? "Usa mana"
      : `Sem mana${resource && resource !== "NONE" ? ` (${resource.toLowerCase()})` : ""} — itens de mana descartados`,
  );
  if (roles.length) {
    summary.push(
      `Classe: ${roles.map((r) => ROLE_LABEL[r] ?? r.toLowerCase()).join(", ")}`,
    );
  }
  if (hpScaling) summary.push("Skills escalam com HP/resistências");

  return {
    damage,
    ranged,
    usesMana,
    autoAttacker,
    critUser,
    hpScaling,
    assassin,
    tank,
    summary,
  };
}

function weightsFor(
  profile: ChampionBuildProfile,
  archetype: GenArchetype,
): Record<StatKey, number> {
  const phys = profile.damage === "physical";
  const w: Record<StatKey, number> = {
    ad: 0,
    ap: 0,
    armor: 0,
    mr: 0,
    hp: 0,
    mana: 0,
    attackSpeed: 0,
    crit: 0,
    moveSpeedFlat: 0.25,
    moveSpeedPercent: 0.25,
    critDamage: 0,
    lethality: 0,
    armorPenPercent: 0,
    magicPenFlat: 0,
    magicPenPercent: 0,
    lifeSteal: 0,
    omnivamp: 0,
    abilityHaste: profile.autoAttacker ? 0.45 : 0.9,
    tenacity: 0,
  };

  const dmg = archetype === "damage" ? 1 : archetype === "bruiser" ? 0.8 : 0.1;
  const pen = archetype === "damage" ? 1 : archetype === "bruiser" ? 0.3 : 0;
  let def = archetype === "damage" ? 0.1 : archetype === "bruiser" ? 0.45 : 1;
  // Tank em "Dano": se as skills escalam com resistência, defesa também é dano.
  if (archetype === "damage" && profile.tank) {
    def = profile.hpScaling ? 0.5 : 0.3;
  }

  if (phys) {
    w.ad = dmg;
    w.lethality = profile.assassin ? pen : 0;
    w.armorPenPercent = pen;
  } else {
    w.ap = dmg;
    w.magicPenFlat = pen;
    w.magicPenPercent = pen;
  }

  if (profile.autoAttacker) {
    const asCap = profile.tank ? 0.5 : 1;
    w.attackSpeed =
      archetype === "tank" ? 0.1 : archetype === "bruiser" ? 0.6 * asCap : asCap;
    w.lifeSteal = archetype === "tank" || profile.tank ? 0.1 : 0.7;
  } else {
    // Roubo de vida só cura em ataque básico — quem vive de skill ganha pouco.
    w.attackSpeed = 0.1;
    w.lifeSteal = 0;
  }
  w.crit = profile.critUser && archetype === "damage" ? 1 : 0;
  w.omnivamp = archetype === "tank" ? 0.2 : profile.ranged ? 0.4 : 0.75;

  w.hp = def;
  w.armor = def;
  w.mr = def;
  if (archetype === "bruiser") w.hp = 0.6;
  if (profile.hpScaling && archetype !== "damage") w.hp *= 1.25;
  w.tenacity = archetype === "damage" ? 0 : 0.5;

  if (archetype === "tank") w.abilityHaste = Math.max(w.abilityHaste, 0.7);
  if (archetype === "bruiser") w.abilityHaste = Math.max(w.abilityHaste, 0.8);

  w.mana = profile.usesMana ? (profile.autoAttacker ? 0.1 : 0.35) : 0;

  return w;
}

type ItemEval = { value: number; contrib: [StatKey | "tankPassive", number][] };

function evaluateItem(
  item: ItemCatalogEntry,
  weights: Record<StatKey, number>,
  profile: ChampionBuildProfile,
  counts: Partial<Record<StatKey, number>>,
  critTotal: number,
  pickIndex: number,
  archetype: GenArchetype,
): ItemEval {
  const contrib: ItemEval["contrib"] = [];
  let value = 0;
  if (isTankDamageItem(item, profile)) {
    const v = TANK_DAMAGE_PASSIVE_GOLD * TANK_DAMAGE_FACTOR[archetype];
    value += v;
    contrib.push(["tankPassive", v]);
  }
  for (const k of Object.keys(GOLD_VALUE) as StatKey[]) {
    const amount = item.stats[k];
    if (!amount || !weights[k]) continue;
    let effective = amount;
    if (k === "crit") effective = Math.max(0, Math.min(amount, 1 - critTotal));
    const decay = 1 / (1 + 0.35 * (counts[k] ?? 0));
    // Penetração % rende contra alvos já resistentes — não é spike de 1º/2º item.
    const early =
      pickIndex < 2 && (k === "armorPenPercent" || k === "magicPenPercent")
        ? 0.4
        : 1;
    const v = effective * GOLD_VALUE[k] * weights[k] * decay * early;
    if (v <= 0) continue;
    value += v;
    contrib.push([k, v]);
  }

  const phys = profile.damage === "physical";
  const main = phys ? item.stats.ad : item.stats.ap;
  const off = phys ? item.stats.ap : item.stats.ad;
  // Item cujo dano principal é do tipo errado (ex.: Nashor num AD) — só sobra stat secundário.
  if (off > 0 && main <= 0) value *= 0.3;
  if (item.stats.crit > 0 && !profile.critUser) value *= 0.25;

  contrib.sort((a, b) => b[1] - a[1]);
  return { value, contrib };
}

function eligible(
  item: ItemCatalogEntry,
  profile: ChampionBuildProfile,
): boolean {
  if (SUPPORT_ITEM_IDS.has(item.id)) return false;
  if (item.tags.includes("GoldPer")) return false;
  if (
    !profile.usesMana &&
    item.uniquePassives.some((p) => MANA_PASSIVES.has(p))
  ) {
    return false;
  }
  return true;
}

function isDamageItem(
  item: ItemCatalogEntry,
  profile: ChampionBuildProfile,
): boolean {
  if (isTankDamageItem(item, profile)) return true;
  const main = profile.damage === "physical" ? item.stats.ad : item.stats.ap;
  if (main > 0) return true;
  if (!profile.autoAttacker) return false;
  return item.stats.attackSpeed > 0 || (profile.critUser && item.stats.crit > 0);
}

function isDefenseItem(item: ItemCatalogEntry): boolean {
  return item.stats.armor > 0 || item.stats.mr > 0;
}

/** Quantos itens lendários de dano a build precisa ter, no mínimo. */
const MIN_DAMAGE_ITEMS: Record<GenArchetype, number> = {
  damage: 4,
  bruiser: 3,
  tank: 0,
};

function reasonsFrom(contrib: ItemEval["contrib"]): string[] {
  const out: string[] = [];
  for (const [k] of contrib) {
    const label = k === "tankPassive" ? "Passiva de dano" : STAT_LABEL[k];
    if (label && !out.includes(label)) out.push(label);
    if (out.length >= 3) break;
  }
  return out;
}

/**
 * Build teórica por pesos de stat (eficiência de ouro × perfil do campeão).
 * Passivas de item não são modeladas — é ponto de partida, não build ótima.
 */
export function generateBuild(input: {
  catalog: ItemCatalogEntry[];
  profile: ChampionBuildProfile;
  archetype: GenArchetype;
  legendaryCount?: number;
}): GeneratedBuild {
  const { profile, archetype } = input;
  const weights = weightsFor(profile, archetype);
  const legendaryCount = input.legendaryCount ?? 5;

  const bootIds = new Set(
    input.catalog
      .filter((i) => i.rank === "boots" || i.tags.includes("Boots"))
      .map((i) => i.id),
  );
  const legendaries = input.catalog.filter(
    (i) =>
      i.rank === "legendary" &&
      !bootIds.has(i.id) &&
      !i.from.some((f) => bootIds.has(f)) &&
      eligible(i, profile),
  );
  // Só tier 2 (compra direta da Bota 1001); tier 3 é upgrade de fim de jogo.
  const boots = input.catalog.filter(
    (i) => i.rank === "boots" && i.from.includes(1001),
  );

  const counts: Partial<Record<StatKey, number>> = {};
  const usedPassives = new Set<string>();
  const usedNames = new Set<string>();
  let critTotal = 0;
  let damageItems = 0;
  const picks: GeneratedPick[] = [];
  const minDamage = Math.min(
    archetype === "damage" && profile.tank ? 3 : MIN_DAMAGE_ITEMS[archetype],
    legendaryCount,
  );

  for (let n = 0; n < legendaryCount; n++) {
    const remaining = legendaryCount - n;
    const mustDamage = minDamage - damageItems >= remaining;
    let best: { item: ItemCatalogEntry; ev: ItemEval } | null = null;
    for (const item of legendaries) {
      if (picks.some((p) => p.itemId === item.id)) continue;
      if (usedNames.has(item.name)) continue;
      if (item.uniquePassives.some((p) => usedPassives.has(p))) continue;
      if (mustDamage && !isDamageItem(item, profile)) continue;
      // 1º item define o arquétipo: dano/bruiser começam com dano, tank com resistência.
      if (n === 0 && archetype !== "tank" && !isDamageItem(item, profile)) {
        continue;
      }
      if (n === 0 && archetype === "tank" && !isDefenseItem(item)) continue;
      const ev = evaluateItem(item, weights, profile, counts, critTotal, n, archetype);
      if (!best || ev.value > best.ev.value) best = { item, ev };
    }
    if (!best || best.ev.value <= 0) break;
    picks.push({ itemId: best.item.id, reasons: reasonsFrom(best.ev.contrib) });
    if (isDamageItem(best.item, profile)) damageItems += 1;
    usedNames.add(best.item.name);
    for (const p of best.item.uniquePassives) usedPassives.add(p);
    for (const k of Object.keys(GOLD_VALUE) as StatKey[]) {
      if (best.item.stats[k]) counts[k] = (counts[k] ?? 0) + 1;
    }
    critTotal += best.item.stats.crit;
  }

  let bootPick: GeneratedPick | null = null;
  {
    let best: { item: ItemCatalogEntry; ev: ItemEval } | null = null;
    for (const item of boots) {
      const ev = evaluateItem(item, weights, profile, counts, critTotal, 1, archetype);
      if (!best || ev.value > best.ev.value) best = { item, ev };
    }
    if (best) {
      bootPick = {
        itemId: best.item.id,
        reasons: reasonsFrom(best.ev.contrib),
      };
    }
  }

  const ordered = [...picks];
  if (bootPick) ordered.splice(Math.min(1, ordered.length), 0, bootPick);

  const notes = [
    profile.tank
      ? "Gerada por stats × perfil do campeão — das passivas, só a de dano de tank entra (estimada)."
      : "Gerada por stats × perfil do campeão — passivas de item não entram no cálculo.",
  ];
  if (archetype === "tank" && !profile.hpScaling && profile.damage === "physical") {
    notes.push(
      "Skills sem escala de HP/resistência detectada: tank aqui sacrifica quase todo o dano.",
    );
  }
  if (archetype === "damage" && profile.tank) {
    notes.push(
      profile.hpScaling
        ? "Tank: \"Dano\" prioriza itens com passiva de dano (Sunfire, Thornmail, Heartsteel…) e mantém defesa, porque as skills escalam com HP/resistência."
        : "Tank: \"Dano\" prioriza itens com passiva de dano (Sunfire, Thornmail, Heartsteel…).",
    );
  }
  if (archetype === "damage" && !profile.ranged && profile.damage === "magic") {
    notes.push("Mago corpo a corpo full dano fica frágil — compare com Bruiser.");
  }

  return {
    archetype,
    items: ordered.map((p) => p.itemId),
    picks: ordered,
    notes,
  };
}
