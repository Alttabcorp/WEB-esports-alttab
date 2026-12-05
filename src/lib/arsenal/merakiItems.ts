import { emptyFlatItemStats, type FlatItemStats } from "@/lib/ddragon";

export type MerakiItemInfo = {
  rank: string[];
  stats: FlatItemStats;
  /** Nomes de passivas únicas (ex.: "Lifeline", "Cleave") — não acumulam. */
  uniquePassives: string[];
  removed: boolean;
  requiredAlly: string;
  requiredChampion: string;
};

type MerakiStat = {
  flat?: number;
  percent?: number;
};

type MerakiRawItem = {
  id?: number;
  rank?: string[];
  removed?: boolean;
  requiredAlly?: string;
  requiredChampion?: string;
  stats?: Record<string, MerakiStat>;
  passives?: { unique?: boolean; name?: string | null }[];
};

const TTL_MS = 6 * 60 * 60_000;

const cache = globalThis as unknown as {
  merakiItems?: { at: number; data: Map<number, MerakiItemInfo> };
};

function num(v: number | undefined): number {
  return Number.isFinite(v) ? Number(v) : 0;
}

/** Meraki mistura flat/percent conforme o stat; normaliza para o formato DDragon (frações 0–1). */
export function parseMerakiItemStats(
  raw: Record<string, MerakiStat> | undefined,
): FlatItemStats {
  const s = emptyFlatItemStats();
  if (!raw) return s;
  const flat = (k: string) => num(raw[k]?.flat);
  const pct = (k: string) => num(raw[k]?.percent) / 100;
  s.ad = flat("attackDamage");
  s.ap = flat("abilityPower");
  s.armor = flat("armor");
  s.mr = flat("magicResistance");
  s.hp = flat("health");
  s.mana = flat("mana");
  s.attackSpeed = (flat("attackSpeed") || num(raw.attackSpeed?.percent)) / 100;
  s.crit =
    (num(raw.criticalStrikeChance?.percent) ||
      flat("criticalStrikeChance")) /
    100;
  s.moveSpeedFlat = flat("movespeed");
  s.moveSpeedPercent = pct("movespeed");
  s.lethality = flat("lethality");
  s.armorPenPercent = pct("armorPenetration");
  s.magicPenFlat = flat("magicPenetration");
  s.magicPenPercent = pct("magicPenetration");
  s.lifeSteal = pct("lifesteal") || flat("lifesteal") / 100;
  s.omnivamp = pct("omnivamp") || flat("omnivamp") / 100;
  s.abilityHaste = flat("abilityHaste");
  s.tenacity = pct("tenacity") || flat("tenacity") / 100;
  return s;
}

export function parseMerakiItems(
  json: Record<string, MerakiRawItem>,
): Map<number, MerakiItemInfo> {
  const out = new Map<number, MerakiItemInfo>();
  for (const [idStr, it] of Object.entries(json)) {
    const id = Number(it.id ?? idStr);
    if (!Number.isFinite(id)) continue;
    out.set(id, {
      rank: it.rank ?? [],
      stats: parseMerakiItemStats(it.stats),
      uniquePassives: (it.passives ?? [])
        .filter((p) => p.unique && p.name)
        .map((p) => String(p.name)),
      removed: Boolean(it.removed),
      requiredAlly: it.requiredAlly ?? "",
      requiredChampion: it.requiredChampion ?? "",
    });
  }
  return out;
}

/**
 * items.json da Meraki (~3 MB) — acima do limite do data cache do Next,
 * por isso o cache fica em memória do processo.
 */
export async function fetchMerakiItems(): Promise<Map<number, MerakiItemInfo>> {
  const hit = cache.merakiItems;
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  try {
    const res = await fetch(
      "https://cdn.merakianalytics.com/riot/lol/resources/latest/en-US/items.json",
      { cache: "no-store" },
    );
    if (!res.ok) return hit?.data ?? new Map();
    const data = parseMerakiItems(
      (await res.json()) as Record<string, MerakiRawItem>,
    );
    cache.merakiItems = { at: Date.now(), data };
    return data;
  } catch {
    return hit?.data ?? new Map();
  }
}
