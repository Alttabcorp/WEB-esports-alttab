import { getRedis } from "@/lib/cache/redis";
import { db } from "@/lib/db";
import { findOwnMatchMissingTimeline, getAppProfile } from "@/lib/db/persist";
import { ensureMatchTimeline } from "@/lib/live/matchTimeline";
import {
  getDdragonVersion,
  getItemCatalog,
  type ItemCatalogEntry,
} from "@/lib/ddragon";
import { eloFromRanked } from "@/lib/meta/collect";
import {
  bandForTier,
  ingestMatch,
  type CommunityBand,
} from "@/lib/meta/community";
import { getRiotClient, resolveRouting } from "@/lib/riot/client";
import { isPlatformRegion, type PlatformRegion } from "@/lib/riot/regions";
import type {
  LeagueEntryDto,
  MatchDto,
  RankedDivision,
  RankedTier,
} from "@/lib/riot/types";

/** 1 req a cada 4s ≈ 30/2min — ~30% da cota pessoal (100/2min). */
const TICK_MS = 4_000;
/** Se o app já usou isso da janela de 2 min, o coletor espera. */
const APP_BUDGET_RESERVED = 50;
const ERROR_BACKOFF_MS = 60_000;
const CONTEXT_TTL_MS = 30 * 60_000;
const CATALOG_TTL_MS = 6 * 60 * 60_000;
const LOCAL_SEED_EVERY_MS = 10 * 60_000;
/** Por fila — curta para voltar logo a explorar jogadores e alternar faixas. */
const MAX_MATCH_QUEUE = 40;
const MAX_PRIORITY_PLAYERS = 120;
const MAX_EXPLORED = 5_000;
const INTEREST_SLOTS = 5;
/** Jogadores por consulta ao ladder — lote pequeno evita lista velha na memória. */
const LADDER_BATCH = 12;
const SOLO_QUEUE_ID = 420;
const DIVISIONS: RankedDivision[] = ["I", "II", "III", "IV"];
const APEX_LISTS = ["challenger", "grandmaster", "master"] as const;

type Target = { puuid: string; band: CommunityBand; championId?: number };
type Lane = "priority" | "ladder";

type Context = {
  platform: PlatformRegion;
  userPuuid: string;
  playerId: string;
  tier: RankedTier;
  band: CommunityBand;
  mainChampions: number[];
  /** Campeões com build no Arsenal — também ganham agregado por confronto. */
  arsenalChampions: number[];
  at: number;
};

type CrawlerState = {
  started: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  ctx: Context | null;
  catalog: Map<number, ItemCatalogEntry> | null;
  catalogAt: number;
  lastLocalSeedAt: number;
  interest: number[];
  priorityPlayers: Target[];
  ladder: Record<"peer" | "high", Target[]>;
  bandIngested: Record<"peer" | "high", number>;
  matches: Record<Lane, { matchId: string; band: CommunityBand }[]>;
  explored: Set<string>;
  tickCount: number;
  timelineIdleUntil: number;
  timelineFailed: Set<string>;
  stats: {
    startedAt: number;
    requests: number;
    matchesIngested: number;
    localMatchesIngested: number;
    timelinesFetched: number;
    lastTickAt: number | null;
    lastError: string | null;
    paused: string | null;
  };
};

const g = globalThis as unknown as { communityCrawler?: CrawlerState };

function state(): CrawlerState {
  if (!g.communityCrawler) {
    g.communityCrawler = {
      started: false,
      timer: null,
      ctx: null,
      catalog: null,
      catalogAt: 0,
      lastLocalSeedAt: 0,
      interest: [],
      priorityPlayers: [],
      ladder: { peer: [], high: [] },
      bandIngested: { peer: 0, high: 0 },
      matches: { priority: [], ladder: [] },
      explored: new Set(),
      tickCount: 0,
      timelineIdleUntil: 0,
      timelineFailed: new Set(),
      stats: {
        startedAt: Date.now(),
        requests: 0,
        matchesIngested: 0,
        localMatchesIngested: 0,
        timelinesFetched: 0,
        lastTickAt: null,
        lastError: null,
        paused: null,
      },
    };
  }
  return g.communityCrawler;
}

/** Calculadora avisa qual campeão o usuário está olhando — vira prioridade. */
export function noteChampionInterest(championId: number): void {
  const s = state();
  s.interest = [championId, ...s.interest.filter((c) => c !== championId)].slice(
    0,
    INTEREST_SLOTS,
  );
}

function priorityChampions(s: CrawlerState): Set<number> {
  return new Set([...s.interest, ...(s.ctx?.mainChampions ?? [])]);
}

function matchupChampions(s: CrawlerState): Set<number> {
  return new Set([...priorityChampions(s), ...(s.ctx?.arsenalChampions ?? [])]);
}

export function getCrawlerStatus() {
  const s = state();
  return {
    running: s.started,
    band: s.ctx?.band ?? null,
    priorityChampions: [...priorityChampions(s)],
    queuedMatches: s.matches.priority.length + s.matches.ladder.length,
    queuedPriorityPlayers: s.priorityPlayers.length,
    ingestedByBand: { ...s.bandIngested },
    ...s.stats,
  };
}

async function loadContext(s: CrawlerState): Promise<Context | null> {
  if (s.ctx && Date.now() - s.ctx.at < CONTEXT_TTL_MS) return s.ctx;
  const profile = await getAppProfile();
  if (!profile?.playerId || !isPlatformRegion(profile.platform)) return null;
  const player = await db.player.findUnique({
    where: { id: profile.playerId },
    select: { rankedJson: true },
  });
  const elo = eloFromRanked(
    (player?.rankedJson as unknown as LeagueEntryDto[] | null) ?? [],
  );
  const tier = elo?.tier ?? ("GOLD" as RankedTier);
  const mains = await db.playerMatch.groupBy({
    by: ["championId"],
    where: { playerId: profile.playerId },
    _count: { championId: true },
    orderBy: { _count: { championId: "desc" } },
    take: 6,
  });
  const arsenal = await db.savedChampionBuild.findMany({
    where: { appProfileId: "default" },
    select: { championId: true },
    distinct: ["championId"],
  });
  s.ctx = {
    platform: profile.platform,
    userPuuid: profile.puuid,
    playerId: profile.playerId,
    tier,
    band: bandForTier(tier),
    mainChampions: mains.map((m) => m.championId),
    arsenalChampions: arsenal.map((a) => a.championId),
    at: Date.now(),
  };
  return s.ctx;
}

async function loadCatalog(
  s: CrawlerState,
): Promise<Map<number, ItemCatalogEntry>> {
  if (s.catalog && Date.now() - s.catalogAt < CATALOG_TTL_MS) return s.catalog;
  const version = await getDdragonVersion();
  const items = await getItemCatalog(version);
  s.catalog = new Map(items.map((i) => [i.id, i]));
  s.catalogAt = Date.now();
  return s.catalog;
}

/** Outros 9 participantes das partidas do próprio usuário — custo zero de API. */
async function seedFromLocalMatches(
  s: CrawlerState,
  ctx: Context,
  catalog: Map<number, ItemCatalogEntry>,
): Promise<void> {
  if (Date.now() - s.lastLocalSeedAt < LOCAL_SEED_EVERY_MS) return;
  s.lastLocalSeedAt = Date.now();

  const redis = getRedis();
  const markKey = `comm:v1:seeded:${ctx.playerId}`;
  const since = BigInt((await redis.get(markKey)) ?? "0");
  let newest = since;

  for (;;) {
    const rows = await db.playerMatch.findMany({
      where: {
        playerId: ctx.playerId,
        match: { queueId: { in: [420, 440] }, gameCreation: { gt: newest } },
      },
      select: {
        match: { select: { gameCreation: true, payload: true } },
      },
      orderBy: { match: { gameCreation: "asc" } },
      take: 50,
    });
    if (rows.length === 0) break;
    for (const r of rows) {
      const counted = await ingestMatch(r.match.payload as unknown as MatchDto, {
        platform: ctx.platform,
        band: ctx.band,
        catalog,
        excludePuuid: ctx.userPuuid,
        matchupChampionIds: matchupChampions(s),
      });
      if (counted) s.stats.localMatchesIngested += 1;
      const created = BigInt(r.match.gameCreation);
      if (created > newest) newest = created;
    }
    await redis.set(markKey, newest.toString());
    if (rows.length < 50) break;
  }
}

type LadderSide = "peer" | "high";

/** Faixa com menos partidas na sessão — mantém seu elo e alto elo equilibrados. */
function laggingSide(s: CrawlerState, ctx: Context): LadderSide {
  if (ctx.band === "HIGH") return "high";
  return s.bandIngested.high < s.bandIngested.peer ? "high" : "peer";
}

async function refillLadder(
  s: CrawlerState,
  ctx: Context,
  side: LadderSide,
): Promise<void> {
  const client = getRiotClient();
  const high = side === "high";
  s.stats.requests += 1;

  let targets: Target[] = [];
  if (high) {
    const list = APEX_LISTS[Math.floor(Math.random() * APEX_LISTS.length)];
    const league =
      list === "challenger"
        ? await client.getChallengerLeague(ctx.platform)
        : list === "grandmaster"
          ? await client.getGrandmasterLeague(ctx.platform)
          : await client.getMasterLeague(ctx.platform);
    targets = league.entries
      .filter((e) => e.puuid)
      .map((e) => ({ puuid: e.puuid!, band: "HIGH" }));
  } else {
    const division = DIVISIONS[Math.floor(Math.random() * DIVISIONS.length)];
    const page = 1 + Math.floor(Math.random() * 3);
    const entries = await client.getLeagueEntries(
      ctx.platform,
      ctx.tier,
      division,
      page,
    );
    targets = entries
      .filter((e) => e.puuid)
      .map((e) => ({ puuid: e.puuid!, band: ctx.band }));
  }
  s.ladder[side] = shuffle(
    targets.filter((t) => !s.explored.has(t.puuid) && t.puuid !== ctx.userPuuid),
  ).slice(0, LADDER_BATCH);
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function markExplored(s: CrawlerState, puuid: string) {
  if (s.explored.size >= MAX_EXPLORED) s.explored.clear();
  s.explored.add(puuid);
}

async function exploreNext(
  s: CrawlerState,
  ctx: Context,
  wantPriority: boolean,
): Promise<void> {
  const fromPriority = wantPriority && s.priorityPlayers.length > 0;
  let target: Target;
  if (fromPriority) {
    // Campeão aberto na calculadora primeiro, depois seus mains em ordem.
    const order = [...priorityChampions(s)];
    const rank = (t: Target) => {
      const i = order.indexOf(t.championId ?? -1);
      return i < 0 ? order.length : i;
    };
    let best = 0;
    for (let i = 1; i < s.priorityPlayers.length; i++) {
      if (rank(s.priorityPlayers[i]!) < rank(s.priorityPlayers[best]!)) best = i;
    }
    target = s.priorityPlayers.splice(best, 1)[0]!;
  } else {
    const side = laggingSide(s, ctx);
    if (s.ladder[side].length === 0) {
      await refillLadder(s, ctx, side);
      return;
    }
    target = s.ladder[side].shift()!;
  }
  markExplored(s, target.puuid);
  s.stats.requests += 1;
  const ids = await getRiotClient().getMatchIdsByPuuid(
    resolveRouting(ctx.platform),
    target.puuid,
    { count: fromPriority ? 20 : 10, queue: SOLO_QUEUE_ID },
  );
  const redis = getRedis();
  const queue = s.matches[fromPriority ? "priority" : "ladder"];
  const queued = (id: string) =>
    s.matches.priority.some((m) => m.matchId === id) ||
    s.matches.ladder.some((m) => m.matchId === id);
  for (const matchId of ids) {
    if (queue.length >= MAX_MATCH_QUEUE) break;
    if (await redis.exists(`comm:v1:seen:${matchId}`)) continue;
    if (queued(matchId)) continue;
    queue.push({ matchId, band: target.band });
  }
}

async function fetchNextMatch(
  s: CrawlerState,
  ctx: Context,
  catalog: Map<number, ItemCatalogEntry>,
  lane: Lane,
): Promise<void> {
  const next = s.matches[lane].shift()!;
  if (await getRedis().exists(`comm:v1:seen:${next.matchId}`)) return;
  s.stats.requests += 1;
  const match = await getRiotClient().getMatch(
    resolveRouting(ctx.platform),
    next.matchId,
  );
  const counted = await ingestMatch(match, {
    platform: ctx.platform,
    band: next.band,
    catalog,
    excludePuuid: ctx.userPuuid,
    matchupChampionIds: matchupChampions(s),
  });
  if (!counted) return;
  s.stats.matchesIngested += 1;
  s.bandIngested[next.band === "HIGH" ? "high" : "peer"] += 1;

  const wanted = priorityChampions(s);
  for (const p of counted) {
    if (!wanted.has(p.championId) || s.explored.has(p.puuid)) continue;
    if (s.priorityPlayers.some((t) => t.puuid === p.puuid)) continue;
    if (s.priorityPlayers.length >= MAX_PRIORITY_PLAYERS) break;
    s.priorityPlayers.push({
      puuid: p.puuid,
      band: next.band,
      championId: p.championId,
    });
  }
}

/** Sem timeline faltando: não consulta o banco de novo por um tempo. */
const TIMELINE_IDLE_MS = 30 * 60_000;

async function backfillOwnTimeline(s: CrawlerState, ctx: Context): Promise<boolean> {
  if (Date.now() < s.timelineIdleUntil) return false;
  const champions = [...new Set([...priorityChampions(s), ...ctx.arsenalChampions])];
  const matchId = await findOwnMatchMissingTimeline(ctx.playerId, champions, [
    ...s.timelineFailed,
  ]);
  if (!matchId) {
    s.timelineIdleUntil = Date.now() + TIMELINE_IDLE_MS;
    return false;
  }
  s.stats.requests += 1;
  const timeline = await ensureMatchTimeline(ctx.platform, matchId);
  if (!timeline) {
    // 404/expirada: pula esta partida nas próximas rodadas.
    s.timelineFailed.add(matchId);
    return true;
  }
  s.stats.timelinesFetched += 1;
  await getRedis().del(`itemorder:v1:${matchId}:${ctx.userPuuid}`);
  return true;
}

async function tick(s: CrawlerState): Promise<number> {
  s.stats.lastTickAt = Date.now();
  const ctx = await loadContext(s);
  if (!ctx) {
    s.stats.paused = "sem perfil configurado";
    return ERROR_BACKOFF_MS;
  }
  const catalog = await loadCatalog(s);
  await seedFromLocalMatches(s, ctx, catalog);

  if (getRiotClient().recentRequestCount() >= APP_BUDGET_RESERVED) {
    s.stats.paused = "cota Riot em uso pelo app";
    return TICK_MS * 3;
  }
  s.stats.paused = null;

  s.tickCount += 1;
  // Suas timelines vêm antes da comunidade: são a ordem real de compra do Coach.
  if (s.tickCount % 3 === 0 && (await backfillOwnTimeline(s, ctx))) {
    return TICK_MS;
  }
  // Metade das rodadas para mains dos seus campeões, metade para o ladder
  // (que alterna seu elo e alto elo) — uma fila não pode afogar a outra.
  const wantPriority = s.tickCount % 2 === 0;
  const priorityReady =
    s.matches.priority.length > 0 || s.priorityPlayers.length > 0;
  const lane: Lane = wantPriority && priorityReady ? "priority" : "ladder";
  if (s.matches[lane].length > 0) {
    await fetchNextMatch(s, ctx, catalog, lane);
  } else {
    await exploreNext(s, ctx, lane === "priority");
  }
  return TICK_MS;
}

function schedule(s: CrawlerState, ms: number) {
  s.timer = setTimeout(async () => {
    let next = TICK_MS;
    try {
      next = await tick(s);
      s.stats.lastError = null;
    } catch (error) {
      s.stats.lastError = error instanceof Error ? error.message : String(error);
      next = ERROR_BACKOFF_MS;
    }
    schedule(s, next);
  }, ms);
  s.timer.unref?.();
}

export function startCommunityCrawler(): void {
  const s = state();
  if (s.started) return;
  s.started = true;
  s.stats.startedAt = Date.now();
  // Espera o servidor subir antes da primeira rodada.
  schedule(s, 15_000);
}
