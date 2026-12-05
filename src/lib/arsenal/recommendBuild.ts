import {
  getAppProfile,
  getReferenceInsightsForChampion,
  listSavedBuilds,
  type SavedChampionBuildView,
} from "@/lib/db/persist";
import { db } from "@/lib/db";
import { eloFromRanked } from "@/lib/meta/collect";
import {
  bandForTier,
  readCommunityItems,
  type CommunityItemsSummary,
} from "@/lib/meta/community";
import { getCrawlerStatus } from "@/lib/meta/crawler";
import { buildFingerprint } from "@/lib/stats/builds";
import type { ChampionStatsEntry, ItemCatalogEntry } from "@/lib/ddragon";
import {
  QUEUE_IDS,
  type LeagueEntryDto,
  type QueueFilter,
} from "@/lib/riot/types";
import { bandLabel } from "@/lib/meta/bandLabel";
import { winRate } from "@/lib/stats/wilson";
import type { ChampionAbilities } from "@/lib/arsenal/merakiAbilities";
import {
  buildChampionProfile,
  generateBuild,
  type ChampionBuildProfile,
  type GenArchetype,
  type GeneratedBuild,
} from "@/lib/arsenal/generateBuild";
import {
  summarizePersonalItems,
  type PersonalItemsSummary,
} from "@/lib/arsenal/personalItems";

export type RecommendedBuild = {
  id: string;
  items: number[];
  source: "reference" | "community" | "saved" | "personal" | "generated";
  label: string;
  games: number;
  wr: number | null;
};

type BuildCandidate = {
  items: number[];
  games: number;
  wins: number;
  source: RecommendedBuild["source"];
  label: string;
};

function toRecommended(c: BuildCandidate): RecommendedBuild {
  return {
    id: `${c.source}:${buildFingerprint(c.items)}`,
    items: c.items.slice(0, 6),
    source: c.source,
    label: c.label,
    games: c.games,
    wr: c.games > 0 && c.source !== "saved" ? winRate(c.wins, c.games) : null,
  };
}

export type CommunityPack = {
  /** Faixa do jogador (tier) — null se ele já é Mestre+ (cai em `high`). */
  peer: CommunityItemsSummary | null;
  high: CommunityItemsSummary | null;
  crawler: ReturnType<typeof getCrawlerStatus>;
};

async function loadCommunity(input: {
  platform: string;
  championId: number;
  role: string | null;
  currentPatch: string | null;
  catalog: Map<number, ItemCatalogEntry>;
}): Promise<CommunityPack> {
  const crawler = getCrawlerStatus();
  const empty = { peer: null, high: null, crawler };
  if (!input.currentPatch) return empty;
  try {
    const profile = await getAppProfile();
    const player = profile?.playerId
      ? await db.player.findUnique({
          where: { id: profile.playerId },
          select: { rankedJson: true },
        })
      : null;
    const elo = eloFromRanked(
      (player?.rankedJson as unknown as LeagueEntryDto[] | null) ?? [],
    );
    const peerBand = bandForTier(elo?.tier ?? null);
    const read = (band: string) =>
      readCommunityItems({
        platform: input.platform,
        championId: input.championId,
        band,
        role: input.role,
        currentPatch: input.currentPatch!,
        catalog: input.catalog,
      });
    const [peer, high] = await Promise.all([
      peerBand !== "HIGH" && peerBand !== "UNKNOWN"
        ? read(peerBand)
        : Promise.resolve(null),
      read("HIGH"),
    ]);
    return { peer, high, crawler };
  } catch {
    return empty;
  }
}

async function loadPersonalItems(
  championId: number,
  catalog: Map<number, ItemCatalogEntry>,
): Promise<PersonalItemsSummary | null> {
  const profile = await getAppProfile();
  if (!profile?.playerId) return null;
  const queue = (profile.queue || "ranked") as QueueFilter;
  try {
    const rows = await db.playerMatch.findMany({
      where: {
        playerId: profile.playerId,
        championId,
        ...(queue === "all"
          ? {}
          : { match: { queueId: { in: QUEUE_IDS[queue] } } }),
      },
      select: { items: true, win: true, role: true },
    });
    return summarizePersonalItems(
      rows.map((r) => ({ items: r.items ?? [], win: r.win, role: r.role })),
      catalog,
    );
  } catch {
    return null;
  }
}

export type RecommendBuildsResult = {
  /** Builds com amostra (histórico, refs, meta, Arsenal) para o seletor. */
  candidates: RecommendedBuild[];
  personal: PersonalItemsSummary | null;
  community: CommunityPack;
  profile: ChampionBuildProfile;
  generated: Record<GenArchetype, GeneratedBuild>;
};

/**
 * Builds para a calculadora: seu histórico e o da comunidade (agregado pelo
 * coletor), refs/Arsenal e builds geradas por perfil do campeão.
 */
export async function resolveRecommendedBuilds(input: {
  championId: number;
  champion: ChampionStatsEntry;
  abilities: ChampionAbilities | null;
  platform: string;
  itemCatalog: ItemCatalogEntry[];
  currentPatch: string | null;
}): Promise<RecommendBuildsResult> {
  const catalog = new Map(input.itemCatalog.map((i) => [i.id, i]));
  const candidates: BuildCandidate[] = [];

  const personal = await loadPersonalItems(input.championId, catalog);
  if (personal && personal.typical.length >= 3) {
    candidates.push({
      items: personal.typical,
      games: personal.formedGames,
      wins: 0,
      source: "personal",
      label: `Sua build típica · ${personal.formedGames}j`,
    });
  }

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

  const community = await loadCommunity({
    platform: input.platform,
    championId: input.championId,
    role: personal?.role ?? null,
    currentPatch: input.currentPatch,
    catalog,
  });
  for (const [summary, name] of [
    [community.peer, community.peer ? bandLabel(community.peer.band) : ""],
    [community.high, "Alto elo"],
  ] as const) {
    if (!summary || summary.typical.length < 3) continue;
    candidates.push({
      items: summary.typical,
      games: summary.formedGames,
      wins: 0,
      source: "community",
      label: `Comunidade ${name} · ${summary.formedGames}j`,
    });
  }

  const saved = await listSavedBuilds();
  for (const s of saved.filter(
    (b: SavedChampionBuildView) => b.championId === input.championId,
  )) {
    if (!s.items?.length) continue;
    candidates.push({
      items: s.items,
      games: 0,
      wins: 0,
      source: "saved",
      label: `Arsenal · ${s.name}${s.isDefault ? " (padrão)" : ""}`,
    });
  }

  const seen = new Set<string>();
  const list: RecommendedBuild[] = [];
  for (const c of candidates) {
    const fp = buildFingerprint(c.items);
    if (fp === "empty" || seen.has(fp)) continue;
    seen.add(fp);
    const rec = toRecommended(c);
    // Build típica: WR da build inteira não existe (é agregado por item).
    if (c.source === "personal" || c.source === "community") rec.wr = null;
    list.push(rec);
  }

  const profile = buildChampionProfile({
    tags: input.champion.tags,
    stats: input.champion.stats,
    abilities: input.abilities,
  });
  const generated = {} as Record<GenArchetype, GeneratedBuild>;
  for (const a of ["damage", "bruiser", "tank"] as GenArchetype[]) {
    generated[a] = generateBuild({
      catalog: input.itemCatalog,
      profile,
      archetype: a,
    });
  }

  return {
    candidates: list.slice(0, 12),
    personal,
    community,
    profile,
    generated,
  };
}
