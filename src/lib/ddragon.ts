const FALLBACK_VERSION = "15.19.1";

let cachedVersion: string | null = null;

export async function getDdragonVersion(): Promise<string> {
  if (cachedVersion) return cachedVersion;
  try {
    const res = await fetch("https://ddragon.leagueoflegends.com/api/versions.json", {
      next: { revalidate: 3600 },
    });
    if (!res.ok) return FALLBACK_VERSION;
    const versions = (await res.json()) as string[];
    cachedVersion = versions[0] ?? FALLBACK_VERSION;
    return cachedVersion;
  } catch {
    return FALLBACK_VERSION;
  }
}

export function championIconUrl(version: string, championName: string): string {
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${championName}.png`;
}

/**
 * Crest / ícone de maestria (Community Dragon).
 * Níveis 1–3: ícone clássico da coleção; 4+ (e lendário): crest.
 */
export function masteryCrestUrl(level: number): string {
  const lv = Math.max(0, Math.min(10, Math.floor(level)));
  if (lv >= 4) {
    return `https://raw.communitydragon.org/latest/game/assets/ux/mastery/legendarychampionmastery/masterycrest_level${lv}.png`;
  }
  return `https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-collections/global/default/images/item-element/mastery-${lv}.png`;
}

/**
 * Emblema de elo oficial do client (Community Dragon `ranked-emblem/emblem-*.png`).
 * Servimos versão trimada em /public — o PNG cru é 2560×1440 com o crest no centro;
 * mini-crests são silhueta flat de UI, não o emblema do jogo.
 */
export function rankedEmblemUrl(tier: string | null | undefined): string {
  const raw = (tier ?? "").toUpperCase().replace(/\s+/g, "");
  const map: Record<string, string> = {
    IRON: "iron",
    BRONZE: "bronze",
    SILVER: "silver",
    GOLD: "gold",
    PLATINUM: "platinum",
    EMERALD: "emerald",
    DIAMOND: "diamond",
    MASTER: "master",
    GRANDMASTER: "grandmaster",
    CHALLENGER: "challenger",
  };
  const key = map[raw] ?? "iron";
  return `/rank-emblems/${key}.png`;
}

/**
 * Nomes/aliases que o LCU ou a Riot às vezes devolvem ≠ chave Data Dragon.
 * Chave do mapa = normalizado (minúsculo, sem espaços/pontuação).
 */
const CHAMPION_KEY_ALIASES: Record<string, string> = {
  wukong: "MonkeyKing",
  monkeyking: "MonkeyKing",
  renata: "RenataGlasc",
  renataglasc: "RenataGlasc",
  nunu: "Nunu",
  nunuwillump: "Nunu",
  chogath: "Chogath",
  "cho'gath": "Chogath",
  kaisa: "Kaisa",
  "kai'sa": "Kaisa",
  khazix: "Khazix",
  "kha'zix": "Khazix",
  leblanc: "Leblanc",
  leesin: "LeeSin",
  masteryi: "MasterYi",
  missfortune: "MissFortune",
  drmundo: "DrMundo",
  jarvaniv: "JarvanIV",
  tahmkench: "TahmKench",
  twistedfate: "TwistedFate",
  xinzhao: "XinZhao",
  aurelionsol: "AurelionSol",
  belveth: "Belveth",
  "bel'veth": "Belveth",
  ksante: "KSante",
  "k'sante": "KSante",
  velkoz: "Velkoz",
  "vel'koz": "Velkoz",
  reksai: "RekSai",
  "rek'sai": "RekSai",
  kogmaw: "KogMaw",
  "kog'maw": "KogMaw",
};

function normalizeChampToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9']/g, "");
}

/**
 * Resolve a chave Data Dragon a partir de id e/ou nome (LCU / Riot).
 * Nunca devolve só o número do id — isso quebra a URL do ícone.
 */
export function resolveChampionKey(
  input: {
    championId?: number | null;
    nameOrKey?: string | null;
  },
  maps: {
    idToKey?: Record<number, string>;
    keyToId?: Record<string, number>;
  } = {},
): string | null {
  const { championId, nameOrKey } = input;
  const idToKey = maps.idToKey ?? {};
  const keyToId = maps.keyToId ?? {};

  if (championId != null && championId > 0 && idToKey[championId]) {
    return idToKey[championId];
  }

  const raw = (nameOrKey ?? "").trim();
  if (!raw || /^\d+$/.test(raw)) {
    return championId != null && championId > 0 && idToKey[championId]
      ? idToKey[championId]
      : null;
  }

  if (keyToId[raw] != null) {
    return raw;
  }
  // Já é chave conhecida via valores do idToKey
  if (Object.values(idToKey).includes(raw)) {
    return raw;
  }

  const token = normalizeChampToken(raw);
  const aliased = CHAMPION_KEY_ALIASES[token];
  if (aliased) return aliased;

  // Match case-insensitive nas chaves conhecidas
  const keys = [
    ...Object.keys(keyToId),
    ...Object.values(idToKey),
  ];
  const hit = keys.find((k) => normalizeChampToken(k) === token);
  if (hit) return hit;

  // Último recurso: se parece chave PascalCase sem espaços, usa direto
  if (/^[A-Za-z][A-Za-z0-9]+$/.test(raw)) {
    return raw;
  }

  return null;
}

export function itemIconUrl(version: string, itemId: number): string {
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/item/${itemId}.png`;
}

export function profileIconUrl(version: string, iconId: number): string {
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/profileicon/${iconId}.png`;
}

export type ChampionCatalogEntry = {
  id: number;
  key: string;
  name: string;
};

/** Stats base + per level do champion.json. */
export type ChampionBaseStats = {
  hp: number;
  hpperlevel: number;
  mp: number;
  mpperlevel: number;
  movespeed: number;
  armor: number;
  armorperlevel: number;
  spellblock: number;
  spellblockperlevel: number;
  attackrange: number;
  hpregen: number;
  hpregenperlevel: number;
  mpregen: number;
  mpregenperlevel: number;
  crit: number;
  critperlevel: number;
  attackdamage: number;
  attackdamageperlevel: number;
  /** Base AS (ex. 0.625). */
  attackspeed: number;
  /** % AS por nível (ex. 2 = +2%/nível antes do growth). */
  attackspeedperlevel: number;
};

export type ChampionStatsEntry = ChampionCatalogEntry & {
  stats: ChampionBaseStats;
  /** Tags DDragon: Fighter, Mage, Marksman, Assassin, Tank, Support. */
  tags: string[];
  /** Notas 0–10 do DDragon — prior de dano físico vs mágico. */
  info?: { attack: number; magic: number };
};

/**
 * Crescimento por nível (wiki / client).
 * AS usa a mesma curva sobre o % per level.
 */
export function statAtLevel(
  base: number,
  perLevel: number,
  level: number,
): number {
  const lv = Math.min(18, Math.max(1, Math.floor(level)));
  if (perLevel === 0 || lv <= 1) return base;
  const growth = (lv - 1) * (0.7025 + 0.0175 * (lv - 1));
  return base + perLevel * growth;
}

export function attackSpeedAtLevel(
  baseAs: number,
  asPerLevelPercent: number,
  level: number,
): number {
  const lv = Math.min(18, Math.max(1, Math.floor(level)));
  if (asPerLevelPercent === 0 || lv <= 1) return baseAs;
  const growth = (lv - 1) * (0.7025 + 0.0175 * (lv - 1));
  return baseAs * (1 + (asPerLevelPercent / 100) * growth);
}

export type FlatItemStats = {
  ad: number;
  ap: number;
  armor: number;
  mr: number;
  hp: number;
  mana: number;
  /** Fração 0–1 (ex. 0.3 = +30% AS). */
  attackSpeed: number;
  /** Fração 0–1. */
  crit: number;
  moveSpeedFlat: number;
  moveSpeedPercent: number;
  critDamage: number;
  lethality: number;
  armorPenPercent: number;
  magicPenFlat: number;
  magicPenPercent: number;
  lifeSteal: number;
  omnivamp: number;
  abilityHaste: number;
  /** Fração 0–1. */
  tenacity: number;
};

export function emptyFlatItemStats(): FlatItemStats {
  return {
    ad: 0,
    ap: 0,
    armor: 0,
    mr: 0,
    hp: 0,
    mana: 0,
    attackSpeed: 0,
    crit: 0,
    moveSpeedFlat: 0,
    moveSpeedPercent: 0,
    critDamage: 0,
    lethality: 0,
    armorPenPercent: 0,
    magicPenFlat: 0,
    magicPenPercent: 0,
    lifeSteal: 0,
    omnivamp: 0,
    abilityHaste: 0,
    tenacity: 0,
  };
}

/** Converte mapa stats do item.json → FlatItemStats. */
export function parseItemDragonStats(
  raw: Record<string, number> | undefined,
): FlatItemStats {
  const s = emptyFlatItemStats();
  if (!raw) return s;
  const n = (k: string) => {
    const v = raw[k];
    return Number.isFinite(v) ? Number(v) : 0;
  };
  s.ad = n("FlatPhysicalDamageMod");
  s.ap = n("FlatMagicDamageMod");
  s.armor = n("FlatArmorMod");
  s.mr = n("FlatSpellBlockMod");
  s.hp = n("FlatHPPoolMod");
  s.mana = n("FlatMPPoolMod");
  s.attackSpeed = n("PercentAttackSpeedMod");
  s.crit = n("FlatCritChanceMod");
  s.moveSpeedFlat = n("FlatMovementSpeedMod");
  s.moveSpeedPercent = n("PercentMovementSpeedMod");
  s.critDamage = n("FlatCritDamageMod");
  s.lethality = n("FlatLethality") || n("PhysicalLethality");
  s.armorPenPercent =
    n("PercentArmorPenetrationMod") || n("PercentBonusArmorPenetrationMod");
  s.magicPenFlat = n("FlatMagicPenetrationMod");
  s.magicPenPercent = n("PercentMagicPenetrationMod");
  s.lifeSteal = n("PercentLifeStealMod");
  s.omnivamp = n("PercentOmnivampMod") || n("PercentSpellVampMod");
  s.abilityHaste = n("FlatAbilityHaste") || n("AbilityHaste");
  return s;
}

export function sumFlatItemStats(list: FlatItemStats[]): FlatItemStats {
  const out = emptyFlatItemStats();
  for (const s of list) {
    out.ad += s.ad;
    out.ap += s.ap;
    out.armor += s.armor;
    out.mr += s.mr;
    out.hp += s.hp;
    out.mana += s.mana;
    out.attackSpeed += s.attackSpeed;
    out.crit += s.crit;
    out.moveSpeedFlat += s.moveSpeedFlat;
    out.moveSpeedPercent += s.moveSpeedPercent;
    out.critDamage += s.critDamage;
    out.lethality += s.lethality;
    out.armorPenPercent += s.armorPenPercent;
    out.magicPenFlat += s.magicPenFlat;
    out.magicPenPercent += s.magicPenPercent;
    out.lifeSteal += s.lifeSteal;
    out.omnivamp += s.omnivamp;
    out.abilityHaste += s.abilityHaste;
    out.tenacity += s.tenacity;
  }
  return out;
}

/** Completa stats ausentes no DDragon (AH, letalidade, pen…) sem sobrescrever os presentes. */
export function fillMissingItemStats(
  primary: FlatItemStats,
  fallback: FlatItemStats,
): FlatItemStats {
  const out = { ...primary };
  for (const k of Object.keys(out) as (keyof FlatItemStats)[]) {
    if (!out[k] && fallback[k]) out[k] = fallback[k];
  }
  return out;
}

/** Map numeric championId → Data Dragon key via community CDN (cdn versioned). */
export async function getChampionIdToKey(
  version: string,
): Promise<Record<number, string>> {
  const catalog = await getChampionCatalog(version);
  const map: Record<number, string> = {};
  for (const champ of catalog) {
    map[champ.id] = champ.key;
  }
  return map;
}

export async function getChampionCatalog(
  version: string,
): Promise<ChampionCatalogEntry[]> {
  const full = await getChampionStatsCatalog(version);
  return full.map(({ id, key, name }) => ({ id, key, name }));
}

export async function getChampionStatsCatalog(
  version: string,
): Promise<ChampionStatsEntry[]> {
  const res = await fetch(
    `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`,
    { next: { revalidate: 3600 } },
  );
  if (!res.ok) return [];
  const json = (await res.json()) as {
    data: Record<
      string,
      {
        key: string;
        id: string;
        name: string;
        stats: ChampionBaseStats;
        tags?: string[];
        info?: { attack?: number; magic?: number };
      }
    >;
  };
  return Object.values(json.data)
    .map((champ) => ({
      id: Number(champ.key),
      key: champ.id,
      name: champ.name,
      stats: champ.stats,
      tags: champ.tags ?? [],
      info: {
        attack: Number(champ.info?.attack ?? 0),
        magic: Number(champ.info?.magic ?? 0),
      },
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function championStatsAtLevel(
  base: ChampionBaseStats,
  level: number,
): {
  hp: number;
  mana: number;
  armor: number;
  mr: number;
  ad: number;
  attackSpeed: number;
  moveSpeed: number;
  attackRange: number;
  crit: number;
} {
  return {
    hp: statAtLevel(base.hp, base.hpperlevel, level),
    mana: statAtLevel(base.mp, base.mpperlevel, level),
    armor: statAtLevel(base.armor, base.armorperlevel, level),
    mr: statAtLevel(base.spellblock, base.spellblockperlevel, level),
    ad: statAtLevel(base.attackdamage, base.attackdamageperlevel, level),
    attackSpeed: attackSpeedAtLevel(
      base.attackspeed,
      base.attackspeedperlevel,
      level,
    ),
    moveSpeed: base.movespeed,
    attackRange: base.attackrange,
    crit: statAtLevel(base.crit, base.critperlevel, level),
  };
}

export type ItemCatalogEntry = {
  id: number;
  name: string;
  tags: string[];
  gold: number;
  into: number[];
  from: number[];
  /** Stats flat do item.json (pode ser tudo zero). */
  stats: FlatItemStats;
  /** Texto curto do item (HTML DDragon stripado). */
  description: string;
  /** Item final, bota, componente ou outro (Meraki rank; fallback heurístico). */
  rank: ItemRank;
  /** Passivas únicas: dois itens com o mesmo nome não acumulam. */
  uniquePassives: string[];
};

export type ItemRank = "legendary" | "boots" | "component" | "other";

function resolveItemRank(input: {
  merakiRank: string[] | null;
  tags: string[];
  into: number[];
  gold: number;
}): ItemRank {
  const r = input.merakiRank;
  if (r?.includes("BOOTS")) return "boots";
  if (r?.includes("LEGENDARY")) return "legendary";
  if (r?.some((x) => x === "EPIC" || x === "BASIC")) return "component";
  if (input.tags.includes("Boots")) {
    return input.into.length === 0 && input.gold >= 900 ? "boots" : "component";
  }
  if (input.into.length === 0 && input.gold >= 2200) return "legendary";
  if (input.into.length > 0) return "component";
  return "other";
}

/**
 * Itens compráveis (não consumíveis baratos / trinkets).
 * Prioriza itens “completos” (sem into) para o cadastro de builds.
 */
export async function getItemCatalog(
  version: string,
): Promise<ItemCatalogEntry[]> {
  const res = await fetch(
    `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/item.json`,
    { next: { revalidate: 3600 } },
  );
  if (!res.ok) return [];
  const json = (await res.json()) as {
    data: Record<
      string,
      {
        name: string;
        gold?: { total?: number; purchasable?: boolean };
        tags?: string[];
        into?: string[];
        from?: string[];
        maps?: Record<string, boolean>;
        stats?: Record<string, number>;
        description?: string;
        plaintext?: string;
        inStore?: boolean;
        hideFromAll?: boolean;
        requiredChampion?: string;
        requiredAlly?: string;
      }
    >;
  };

  const { fetchMerakiItems } = await import("@/lib/arsenal/merakiItems");
  const meraki = await fetchMerakiItems();

  const IGNORE_TAGS = new Set(["Consumable", "Trinket", "Jungle", "Lane"]);
  const out: ItemCatalogEntry[] = [];
  for (const [idStr, item] of Object.entries(json.data)) {
    const id = Number(idStr);
    if (!Number.isFinite(id) || id <= 0) continue;
    // IDs ≥ 10000 são variantes de Arena/Swarm (ex.: 323003 = Archangel's de Arena).
    if (id >= 10000) continue;
    if (item.gold?.purchasable === false) continue;
    if (item.inStore === false || item.hideFromAll) continue;
    if (item.requiredChampion || item.requiredAlly) continue;
    const gold = item.gold?.total ?? 0;
    if (gold < 400) continue;
    const tags = item.tags ?? [];
    if (tags.some((t) => IGNORE_TAGS.has(t))) continue;
    // SR only when maps presente
    if (item.maps && item.maps["11"] === false) continue;
    const rawDesc = item.plaintext || item.description || "";
    const description = rawDesc
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .trim();
    const into = (item.into ?? []).map(Number).filter((n) => n > 0);
    const m = meraki.get(id) ?? null;
    if (m?.removed) continue;
    const ddStats = parseItemDragonStats(item.stats);
    out.push({
      id,
      name: item.name,
      tags,
      gold,
      into,
      from: (item.from ?? []).map(Number).filter((n) => n > 0),
      stats: m ? fillMissingItemStats(ddStats, m.stats) : ddStats,
      description,
      rank: resolveItemRank({
        merakiRank: m?.rank ?? null,
        tags,
        into,
        gold,
      }),
      uniquePassives: m?.uniquePassives ?? [],
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Ícone de skill/passiva do campeão (arquivo vindo do champion.json). */
export function championAbilityIconUrl(
  version: string,
  imageFile: string,
  kind: "spell" | "passive" = "spell",
): string {
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/${kind}/${imageFile}`;
}

export type ChampionAbilityIcons = Partial<
  Record<"P" | "Q" | "W" | "E" | "R", { image: string; kind: "spell" | "passive" }>
>;

/** Ícones QWER + passiva a partir do champion full DDragon. */
export async function getChampionAbilityIcons(
  version: string,
  championKey: string,
): Promise<ChampionAbilityIcons> {
  try {
    const res = await fetch(
      `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion/${championKey}.json`,
      { next: { revalidate: 3600 } },
    );
    if (!res.ok) return {};
    const json = (await res.json()) as {
      data: Record<
        string,
        {
          passive?: { image?: { full?: string } };
          spells?: Array<{ image?: { full?: string } }>;
        }
      >;
    };
    const champ = json.data[championKey];
    if (!champ) return {};
    const slots = ["Q", "W", "E", "R"] as const;
    const out: ChampionAbilityIcons = {};
    if (champ.passive?.image?.full) {
      out.P = { image: champ.passive.image.full, kind: "passive" };
    }
    champ.spells?.slice(0, 4).forEach((sp, i) => {
      const slot = slots[i];
      if (slot && sp.image?.full) {
        out[slot] = { image: sp.image.full, kind: "spell" };
      }
    });
    return out;
  } catch {
    return {};
  }
}

/** Linhas legíveis dos stats flat (tooltip de item). */
export function formatItemStatLines(stats: FlatItemStats): string[] {
  const lines: string[] = [];
  const push = (label: string, v: number, suffix = "") => {
    if (!v) return;
    lines.push(`+${Number.isInteger(v) ? v : v.toFixed(2)}${suffix} ${label}`);
  };
  push("AD", stats.ad);
  push("AP", stats.ap);
  push("Armor", stats.armor);
  push("MR", stats.mr);
  push("HP", stats.hp);
  push("Mana", stats.mana);
  if (stats.attackSpeed) {
    lines.push(`+${Math.round(stats.attackSpeed * 100)}% Attack Speed`);
  }
  if (stats.crit) {
    lines.push(`+${Math.round(stats.crit * 100)}% Crit`);
  }
  push("MS", stats.moveSpeedFlat);
  if (stats.moveSpeedPercent) {
    lines.push(`+${Math.round(stats.moveSpeedPercent * 100)}% MS`);
  }
  push("Lethality", stats.lethality);
  if (stats.armorPenPercent) {
    lines.push(`+${Math.round(stats.armorPenPercent * 100)}% Armor Pen`);
  }
  push("Magic Pen", stats.magicPenFlat);
  if (stats.magicPenPercent) {
    lines.push(`+${Math.round(stats.magicPenPercent * 100)}% Magic Pen`);
  }
  if (stats.lifeSteal) {
    lines.push(`+${Math.round(stats.lifeSteal * 100)}% Life Steal`);
  }
  if (stats.omnivamp) {
    lines.push(`+${Math.round(stats.omnivamp * 100)}% Omnivamp`);
  }
  push("Ability Haste", stats.abilityHaste);
  if (stats.tenacity) {
    lines.push(`+${Math.round(stats.tenacity * 100)}% Tenacity`);
  }
  return lines;
}

export function runeStyleLabel(styleId: number): string {
  const labels: Record<number, string> = {
    8000: "Precision",
    8100: "Domination",
    8200: "Sorcery",
    8300: "Inspiration",
    8400: "Resolve",
  };
  return labels[styleId] ?? `Style ${styleId}`;
}

/** Data Dragon rune icons live under /cdn/img/ (not versioned like champion icons). */
export function runeIconUrl(iconPath: string): string {
  const cleaned = iconPath.replace(/^\//, "");
  return `https://ddragon.leagueoflegends.com/cdn/img/${cleaned}`;
}

export type RuneMeta = {
  id: number;
  key: string;
  name: string;
  icon: string;
  styleId: number;
  styleName: string;
  isKeystone: boolean;
};

export type RuneCatalog = {
  byId: Record<number, RuneMeta>;
  styles: Record<number, { id: number; name: string; icon: string }>;
};

type RunesReforgedJson = Array<{
  id: number;
  key: string;
  icon: string;
  name: string;
  slots: Array<{ runes: Array<{ id: number; key: string; icon: string; name: string }> }>;
}>;

export type SpellMeta = {
  id: number;
  key: string;
  name: string;
  image: string;
};

export type SpellCatalog = Record<number, SpellMeta>;

let cachedRuneCatalog: RuneCatalog | null = null;
let cachedSpellCatalog: SpellCatalog | null = null;

export function spellIconUrl(version: string, imageFile: string): string {
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/${imageFile}`;
}

export async function getSpellCatalog(version: string): Promise<SpellCatalog> {
  if (cachedSpellCatalog) return cachedSpellCatalog;
  const res = await fetch(
    `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/summoner.json`,
    { next: { revalidate: 3600 } },
  );
  if (!res.ok) return {};
  const json = (await res.json()) as {
    data: Record<
      string,
      { key: string; id: string; name: string; image: { full: string } }
    >;
  };
  const map: SpellCatalog = {};
  for (const spell of Object.values(json.data)) {
    map[Number(spell.key)] = {
      id: Number(spell.key),
      key: spell.id,
      name: spell.name,
      image: spell.image.full,
    };
  }
  cachedSpellCatalog = map;
  return map;
}

export async function getRuneCatalog(version: string): Promise<RuneCatalog> {
  if (cachedRuneCatalog) return cachedRuneCatalog;

  const res = await fetch(
    `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/runesReforged.json`,
    { next: { revalidate: 3600 } },
  );
  if (!res.ok) {
    return { byId: {}, styles: {} };
  }

  const json = (await res.json()) as RunesReforgedJson;
  const byId: Record<number, RuneMeta> = {};
  const styles: RuneCatalog["styles"] = {};

  for (const tree of json) {
    styles[tree.id] = { id: tree.id, name: tree.name, icon: tree.icon };
    tree.slots.forEach((slot, slotIndex) => {
      for (const rune of slot.runes) {
        byId[rune.id] = {
          id: rune.id,
          key: rune.key,
          name: rune.name,
          icon: rune.icon,
          styleId: tree.id,
          styleName: tree.name,
          isKeystone: slotIndex === 0,
        };
      }
    });
  }

  cachedRuneCatalog = { byId, styles };
  return cachedRuneCatalog;
}
