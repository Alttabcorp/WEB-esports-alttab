import {
  getAppProfile,
  getLatestAnalysisRun,
  getReferenceInsightsForChampion,
  getStoredMatchesForPlayer,
  listSavedBuilds,
  type SavedChampionBuildView,
} from "@/lib/db/persist";
import { db } from "@/lib/db";
import type { MetaChampionResult } from "@/lib/meta/types";
import { buildFingerprint } from "@/lib/stats/builds";
import type { ItemCatalogEntry } from "@/lib/ddragon";
import type { QueueFilter } from "@/lib/riot/types";
import { winRate } from "@/lib/stats/wilson";

export type BuildArchetype = "general" | "damage" | "bruiser" | "tank";

export type RecommendedBuild = {
  id: string;
  archetype: BuildArchetype;
  items: number[];
  source: "reference" | "meta" | "saved" | "personal" | "empty";
  label: string;
  games: number;
  wr: number | null;
  score: number;
};

const DAMAGE_TAGS = new Set([
  "Damage",
  "SpellDamage",
  "CriticalStrike",
  "ArmorPenetration",
  "MagicPenetration",
  "AttackSpeed",
  "LifeSteal",
  "SpellVamp",
]);
const TANK_TAGS = new Set([
  "Armor",
  "SpellBlock",
  "Health",
  "HealthRegen",
  "Slow",
]);

type BuildCandidate = {
  items: number[];
  games: number;
  wins: number;
  source: RecommendedBuild["source"];
  label: string;
};

function scoreBuild(
  items: number[],
  catalog: Map<number, ItemCatalogEntry>,
  archetype: BuildArchetype,
): number {
  let dmg = 0;
  let tank = 0;
  for (const id of items) {
    const tags = catalog.get(id)?.tags ?? [];
    for (const t of tags) {
      if (DAMAGE_TAGS.has(t)) dmg += 1;
      if (TANK_TAGS.has(t)) tank += 1;
    }
  }
  if (archetype === "damage") return dmg * 2 - tank;
  if (archetype === "tank") return tank * 2 - dmg;
  if (archetype === "bruiser") return Math.min(dmg, tank) * 2 + (dmg + tank);
  return dmg + tank;
}

function toRecommended(
  c: BuildCandidate & { score: number },
  archetype: BuildArchetype,
): RecommendedBuild {
  const fp = buildFingerprint(c.items);
  return {
    id: `${c.source}:${fp}:${archetype}`,
    archetype,
    items: c.items.slice(0, 6),
    source: c.source,
    label: c.label,
    games: c.games,
    wr: c.games > 0 ? winRate(c.wins, c.games) : null,
    score: c.score,
  };
}

function pickForArchetype(
  candidates: BuildCandidate[],
  catalog: Map<number, ItemCatalogEntry>,
  archetype: BuildArchetype,
): RecommendedBuild | null {
  if (candidates.length === 0) return null;
  const scored = candidates
    .map((c) => ({
      ...c,
      score: scoreBuild(c.items, catalog, archetype),
    }))
    .filter((c) => c.games >= 1 && c.items.length > 0);

  if (scored.length === 0) return null;

  scored.sort((a, b) => {
    if (archetype === "general") {
      return b.games - a.games || b.wins - a.wins;
    }
    return b.score - a.score || b.games - a.games;
  });

  const top = scored[0]!;
  if (archetype !== "general" && top.score <= 0 && scored.length > 1) {
    const byGames = [...scored].sort((a, b) => b.games - a.games)[0]!;
    return toRecommended(
      {
        ...byGames,
        label: `${byGames.label} (amostra sem perfil ${archetype})`,
      },
      archetype,
    );
  }

  return toRecommended(top, archetype);
}

function mergeCandidates(list: BuildCandidate[]): BuildCandidate[] {
  const map = new Map<string, BuildCandidate>();
  for (const c of list) {
    const fp = buildFingerprint(c.items);
    if (fp === "empty") continue;
    const prev = map.get(fp);
    if (!prev) {
      map.set(fp, { ...c, items: [...c.items] });
      continue;
    }
    // Preferir fonte com mais jogos; empate: personal > saved > reference > meta
    const rank = (s: BuildCandidate["source"]) =>
      s === "personal" ? 4 : s === "saved" ? 3 : s === "reference" ? 2 : 1;
    if (
      c.games > prev.games ||
      (c.games === prev.games && rank(c.source) > rank(prev.source))
    ) {
      prev.items = [...c.items];
      prev.label = c.label;
      prev.source = c.source;
    }
    prev.games += c.games;
    prev.wins += c.wins;
  }
  return [...map.values()];
}

export type MetaCacheInfo = {
  present: boolean;
  band: string | null;
  sampleGames: number;
  samplePlayers: number;
  updatedAt: string | null;
  /** Snapshot existe mas builds vazias / amostra fraca. */
  weak: boolean;
};

async function loadMetaSnapshot(
  platform: string,
  championId: number,
  prefer?: {
    band?: string | null;
    tier?: string | null;
    division?: string | null;
  },
): Promise<{
  candidates: BuildCandidate[];
  info: MetaCacheInfo;
}> {
  const emptyInfo: MetaCacheInfo = {
    present: false,
    band: null,
    sampleGames: 0,
    samplePlayers: 0,
    updatedAt: null,
    weak: false,
  };
  try {
    let pick = null as Awaited<ReturnType<typeof db.metaSnapshot.findFirst>>;
    const band = prefer?.band?.toUpperCase();
    if (band === "PEER" && prefer?.tier) {
      pick = await db.metaSnapshot.findFirst({
        where: {
          platform,
          championId,
          band: "PEER",
          tier: prefer.tier.toUpperCase(),
          ...(prefer.division
            ? { division: prefer.division.toUpperCase() }
            : {}),
        },
        orderBy: { updatedAt: "desc" },
      });
    }
    if (!pick && band === "HIGH") {
      pick = await db.metaSnapshot.findFirst({
        where: { platform, championId, band: "HIGH" },
        orderBy: { updatedAt: "desc" },
      });
    }
    if (!pick) {
      pick =
        (await db.metaSnapshot.findFirst({
          where: { platform, championId, band: "HIGH" },
          orderBy: { updatedAt: "desc" },
        })) ??
        (await db.metaSnapshot.findFirst({
          where: { platform, championId },
          orderBy: { updatedAt: "desc" },
        }));
    }
    if (!pick?.result) return { candidates: [], info: emptyInfo };

    const result = pick.result as unknown as MetaChampionResult;
    const out: BuildCandidate[] = [];
    for (const b of result.builds ?? []) {
      if (!b.items?.length || b.games < 1) continue;
      out.push({
        items: b.items,
        games: b.games,
        wins: b.wins,
        source: "meta",
        label: `Meta ${pick.band} · ${b.games}j`,
      });
    }
    for (const m of result.monos ?? []) {
      if (!m.topBuild?.items?.length) continue;
      out.push({
        items: m.topBuild.items,
        games: m.topBuild.games,
        wins: m.topBuild.wins,
        source: "meta",
        label: `Mono meta · ${m.label}`,
      });
    }
    return {
      candidates: out,
      info: {
        present: true,
        band: pick.band,
        sampleGames: pick.sampleGames,
        samplePlayers: pick.samplePlayers,
        updatedAt: pick.updatedAt.toISOString(),
        weak: out.length === 0 || pick.sampleGames < 3,
      },
    };
  } catch {
    return { candidates: [], info: emptyInfo };
  }
}

async function loadPersonalBuilds(
  championId: number,
): Promise<BuildCandidate[]> {
  const profile = await getAppProfile();
  if (!profile?.playerId || !profile.puuid) return [];

  const queue = (profile.queue || "ranked") as QueueFilter;
  const analysis = await getLatestAnalysisRun(
    profile.playerId,
    queue,
    profile.matchCount,
    { allowNearbyCount: true },
  );
  const fromAnalysis = analysis?.champions?.find(
    (c) => c.championId === championId,
  );
  if (fromAnalysis?.topBuilds?.length) {
    return fromAnalysis.topBuilds
      .filter((b) => b.items?.length)
      .slice(0, 8)
      .map((b) => ({
        items: b.items,
        games: b.games,
        wins: b.wins,
        source: "personal" as const,
        label: `Seu histórico · ${b.games}j`,
      }));
  }

  // Fallback: agregar partidas salvas (sem esperar analysis run).
  try {
    const matches = await getStoredMatchesForPlayer(profile.playerId, {
      count: Math.min(Math.max(profile.matchCount, 80), 200),
      queue,
    });
    const builds = new Map<
      string,
      { items: number[]; games: number; wins: number }
    >();
    for (const match of matches) {
      const me = match.info.participants.find((p) => p.puuid === profile.puuid);
      if (!me || me.championId !== championId) continue;
      const items = [
        me.item0,
        me.item1,
        me.item2,
        me.item3,
        me.item4,
        me.item5,
      ].filter((id) => id > 0);
      const fp = buildFingerprint(items);
      if (fp === "empty") continue;
      if (!builds.has(fp)) builds.set(fp, { items, games: 0, wins: 0 });
      const b = builds.get(fp)!;
      b.games += 1;
      if (me.win) b.wins += 1;
    }
    return [...builds.values()]
      .sort((a, b) => b.games - a.games || b.wins - a.wins)
      .slice(0, 8)
      .map((b) => ({
        items: b.items,
        games: b.games,
        wins: b.wins,
        source: "personal" as const,
        label: `Seu histórico · ${b.games}j`,
      }));
  } catch {
    return [];
  }
}

export type RecommendBuildsResult = {
  recommendations: Record<BuildArchetype, RecommendedBuild>;
  /** Lista única de builds possíveis (para o seletor da calculadora). */
  candidates: RecommendedBuild[];
  meta: MetaCacheInfo;
};

/**
 * Resolve builds recomendadas + lista de candidatos para a calculadora.
 * Meta só entra se já houver MetaSnapshot — coleta Riot é sob demanda (rate limit).
 */
export async function resolveRecommendedBuilds(input: {
  championId: number;
  platform: string;
  itemCatalog: ItemCatalogEntry[];
  metaBand?: string | null;
  metaTier?: string | null;
  metaDivision?: string | null;
}): Promise<RecommendBuildsResult> {
  const catalog = new Map(input.itemCatalog.map((i) => [i.id, i]));
  const candidates: BuildCandidate[] = [];

  candidates.push(...(await loadPersonalBuilds(input.championId)));

  const refs = await getReferenceInsightsForChampion(input.championId);
  for (const r of refs) {
    if (!r.topBuild?.items?.length) continue;
    candidates.push({
      items: r.topBuild.items,
      games: r.topBuild.games,
      wins: r.topBuild.wins,
      source: "reference",
      label: `Ref ${r.gameName}#${r.tagLine}${r.label ? ` · ${r.label}` : ""}`,
    });
  }

  const metaPack = await loadMetaSnapshot(input.platform, input.championId, {
    band: input.metaBand,
    tier: input.metaTier,
    division: input.metaDivision,
  });
  candidates.push(...metaPack.candidates);

  const saved = await listSavedBuilds();
  const savedForChamp = saved.filter(
    (b: SavedChampionBuildView) => b.championId === input.championId,
  );
  for (const s of savedForChamp) {
    if (!s.items?.length) continue;
    candidates.push({
      items: s.items,
      games: 1,
      wins: 0,
      source: "saved",
      label: `Arsenal · ${s.name}${s.isDefault ? " (padrão)" : ""}`,
    });
  }

  const merged = mergeCandidates(candidates);
  const archetypes: BuildArchetype[] = [
    "general",
    "damage",
    "bruiser",
    "tank",
  ];
  const empty = (a: BuildArchetype): RecommendedBuild => ({
    id: `empty:${a}`,
    archetype: a,
    items: [],
    source: "empty",
    label: "Sem amostra — jogue o champ, sync meta/refs ou salve no Arsenal",
    games: 0,
    wr: null,
    score: 0,
  });

  const recommendations = {} as Record<BuildArchetype, RecommendedBuild>;
  for (const a of archetypes) {
    recommendations[a] = pickForArchetype(merged, catalog, a) ?? empty(a);
  }

  const list = merged
    .map((c) =>
      toRecommended(
        { ...c, score: scoreBuild(c.items, catalog, "general") },
        "general",
      ),
    )
    .sort((a, b) => {
      const rank = (s: RecommendedBuild["source"]) =>
        s === "personal" ? 4 : s === "saved" ? 3 : s === "reference" ? 2 : 1;
      return (
        rank(b.source) - rank(a.source) ||
        b.games - a.games ||
        (b.wr ?? 0) - (a.wr ?? 0)
      );
    })
    .slice(0, 12);

  return {
    recommendations,
    candidates: list,
    meta: metaPack.info,
  };
}
