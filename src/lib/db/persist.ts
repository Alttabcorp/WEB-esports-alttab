import { Prisma } from "@/generated/prisma/client";
import { AGGREGATE_TTL_MS } from "@/lib/cache/matches";
import { getRedis, redisSetJson } from "@/lib/cache/redis";
import { db } from "@/lib/db";
import {
  findAllies,
  findLanerEnemy,
  type AggregateResult,
} from "@/lib/stats/aggregate";
import { extractRunesFromParticipant, parseRuneFingerprint } from "@/lib/stats/runes";
import { extractSpells } from "@/lib/stats/spells";
import { normalizeRole, type RoleKey } from "@/lib/stats/roles";
import { buildFingerprint } from "@/lib/stats/builds";
import type { PlatformRegion } from "@/lib/riot/regions";
import type {
  LeagueEntryDto,
  MatchDto,
  MatchTimelineDto,
  QueueFilter,
  SummonerDto,
} from "@/lib/riot/types";
import { QUEUE_IDS } from "@/lib/riot/types";
import {
  extractTimelineSignals,
  type TimelineSignals,
} from "@/lib/stats/timelineSignals";
import {
  clampAnalysisMatchCount,
  clampMatchCount,
} from "@/lib/stats/limits";
import {
  PLAYER_TIMEZONE,
  patchFromGameVersion,
  type TemporalInsights,
} from "@/lib/stats/temporal";
import { winRate } from "@/lib/stats/wilson";

export type StoredAnalyzeResponse = AggregateResult & {
  cached: boolean;
  matchIdsFetched: number;
  queue: QueueFilter;
  source?: "db" | "riot" | "redis";
};

export async function findPlayerByPuuid(puuid: string) {
  return db.player.findUnique({ where: { puuid } });
}

export async function findPlayerByIdentity(
  platform: string,
  gameName: string,
  tagLine: string,
) {
  const exact = await db.player.findFirst({
    where: { platform, gameName, tagLine },
  });
  if (exact) return exact;

  const candidates = await db.player.findMany({ where: { platform } });
  const gn = gameName.toLowerCase();
  const tl = tagLine.toLowerCase();
  return (
    candidates.find(
      (p) =>
        p.gameName.toLowerCase() === gn && p.tagLine.toLowerCase() === tl,
    ) ?? null
  );
}

export async function countStoredMatches(
  playerId: string,
  queue: QueueFilter = "ranked",
): Promise<number> {
  const queueFilter =
    queue === "all"
      ? undefined
      : { queueId: { in: QUEUE_IDS[queue] } };

  return db.playerMatch.count({
    where: {
      playerId,
      ...(queueFilter ? { match: queueFilter } : {}),
    },
  });
}

/** Partidas já persistidas — sem chamar a Riot. */
export async function getStoredMatchesForPlayer(
  playerId: string,
  options: {
    count: number;
    queue: QueueFilter;
    /** Se true, usa teto de análise acumulada (não o bootstrap). */
    forAnalysis?: boolean;
  },
): Promise<MatchDto[]> {
  const queueFilter =
    options.queue === "all"
      ? undefined
      : { queueId: { in: QUEUE_IDS[options.queue] } };

  const take = options.forAnalysis
    ? clampAnalysisMatchCount(options.count)
    : clampMatchCount(options.count);

  const rows = await db.playerMatch.findMany({
    where: {
      playerId,
      ...(queueFilter ? { match: queueFilter } : {}),
    },
    select: { match: { select: { payload: true } } },
    orderBy: { match: { gameCreation: "desc" } },
    take,
  });

  return rows.map((r) => r.match.payload as unknown as MatchDto);
}

export type MatchHistoryRow = {
  matchId: string;
  gameCreation: number;
  gameDuration: number;
  queueId: number;
  patch: string;
  win: boolean;
  championId: number;
  championName: string;
  role: RoleKey;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  items: number[];
  enemyChampionId: number | null;
  enemyChampionName: string | null;
  /** Detalhes extras (expandível na UI). */
  champLevel: number;
  goldEarned: number;
  damageToChamps: number;
  visionScore: number;
  summoner1Id: number | null;
  summoner2Id: number | null;
  killParticipation: number | null;
  teamKills: number | null;
  /** Fatia do dano do time (0–100), do payload. */
  teamDamageSharePct: number | null;
  controlWardsPlaced: number | null;
  turretPlatesTaken: number | null;
  soloKills: number | null;
  /** True se Match.timeline já está no banco. */
  hasTimeline: boolean;
  /** Só se Match.timeline já foi buscado. */
  goldDiffAt10: number | null;
  csAt10: number | null;
  deathsBefore10: number | null;
  lossShape: "early_hole" | "late_throw" | "contested" | null;
  /** ΔPDL atribuído (snapshot ou estimativa). */
  lpDelta: number | null;
  lpDeltaSource: "snapshot" | "estimate" | null;
};

const TIMELINE_SIGNALS_TTL_SECONDS = 30 * 24 * 60 * 60;

function timelineSignalsKey(matchId: string, puuid: string) {
  return `lp:tlsig:v1:${matchId}:${puuid}`;
}

/**
 * Sinais derivados da timeline (imutáveis). Timeline crua tem ~800 KB:
 * só é lida do Postgres em cache miss do Redis.
 */
async function loadTimelineSignals(
  items: { matchId: string; dto: MatchDto }[],
  puuid: string,
): Promise<Map<string, TimelineSignals>> {
  const out = new Map<string, TimelineSignals>();
  if (items.length === 0) return out;

  const keys = items.map((i) => timelineSignalsKey(i.matchId, puuid));
  let cached: (string | null)[] = [];
  try {
    cached = await getRedis().mget(...keys);
  } catch {
    cached = [];
  }

  const missing: { matchId: string; dto: MatchDto }[] = [];
  items.forEach((item, i) => {
    const raw = cached[i];
    if (raw) {
      try {
        out.set(item.matchId, JSON.parse(raw) as TimelineSignals);
        return;
      } catch {
        // cache corrompido — recalcula
      }
    }
    missing.push(item);
  });
  if (missing.length === 0) return out;

  const dtoById = new Map(missing.map((m) => [m.matchId, m.dto]));
  for (const m of missing) {
    const row = await db.match.findUnique({
      where: { matchId: m.matchId },
      select: { timeline: true },
    });
    if (!row?.timeline) continue;
    const signals = extractTimelineSignals(
      dtoById.get(m.matchId)!,
      row.timeline as unknown as MatchTimelineDto,
      puuid,
    );
    if (!signals) continue;
    out.set(m.matchId, signals);
    try {
      await redisSetJson(
        timelineSignalsKey(m.matchId, puuid),
        signals,
        TIMELINE_SIGNALS_TTL_SECONDS,
      );
    } catch {
      // Redis offline — segue sem cache
    }
  }
  return out;
}

/** Histórico recente a partir do Postgres (sem Riot). */
export async function listMatchHistory(
  playerId: string,
  puuid: string,
  options: { count?: number; queue?: QueueFilter } = {},
): Promise<MatchHistoryRow[]> {
  const count = Math.min(Math.max(options.count ?? 30, 1), 80);
  const queue = options.queue ?? "ranked";
  const queueFilter =
    queue === "all" ? undefined : { queueId: { in: QUEUE_IDS[queue] } };

  const rows = await db.playerMatch.findMany({
    where: {
      playerId,
      ...(queueFilter ? { match: queueFilter } : {}),
    },
    select: {
      win: true,
      championId: true,
      items: true,
      enemyChampionId: true,
      match: {
        select: {
          matchId: true,
          gameCreation: true,
          gameDuration: true,
          queueId: true,
          gameVersion: true,
          payload: true,
          timelineFetchedAt: true,
        },
      },
    },
    orderBy: { match: { gameCreation: "desc" } },
    take: count,
  });

  const signalsByMatch = await loadTimelineSignals(
    rows
      .filter((r) => r.match.timelineFetchedAt != null)
      .map((r) => ({
        matchId: r.match.matchId,
        dto: r.match.payload as unknown as MatchDto,
      })),
    puuid,
  );

  const matchDtos: MatchDto[] = [];
  const built: Omit<MatchHistoryRow, "lpDelta" | "lpDeltaSource">[] = [];

  for (const row of rows) {
    const dto = row.match.payload as unknown as MatchDto;
    const me = dto.info.participants.find((p) => p.puuid === puuid);
    if (!me) continue;
    matchDtos.push(dto);
    const hasTimeline = row.match.timelineFetchedAt != null;
    const tl = signalsByMatch.get(row.match.matchId) ?? null;
    const enemyId = row.enemyChampionId;
    const enemy =
      enemyId != null
        ? dto.info.participants.find((p) => p.championId === enemyId)
        : null;
    const teammates = dto.info.participants.filter(
      (p) => p.teamId === me.teamId,
    );
    const teamKills = teammates.reduce((s, p) => s + p.kills, 0);
    const kp =
      teamKills > 0
        ? Math.round(((me.kills + me.assists) / teamKills) * 100)
        : null;
    const teamDmg = teammates.reduce(
      (s, p) => s + (p.totalDamageDealtToChampions ?? 0),
      0,
    );
    const dmgShare =
      teamDmg > 0
        ? Math.round((me.totalDamageDealtToChampions / teamDmg) * 100)
        : null;
    const ch = me.challenges;
    built.push({
      matchId: row.match.matchId,
      gameCreation: Number(row.match.gameCreation),
      gameDuration: row.match.gameDuration,
      queueId: row.match.queueId,
      patch: patchFromGameVersion(
        row.match.gameVersion ?? dto.info.gameVersion,
      ),
      win: row.win,
      championId: row.championId,
      championName: me.championName,
      role: normalizeRole(me.teamPosition, me.individualPosition),
      kills: me.kills,
      deaths: me.deaths,
      assists: me.assists,
      cs: me.totalMinionsKilled + me.neutralMinionsKilled,
      items: row.items.filter((id) => id > 0),
      enemyChampionId: enemyId,
      enemyChampionName: enemy?.championName ?? null,
      champLevel: me.champLevel ?? 0,
      goldEarned: me.goldEarned ?? 0,
      damageToChamps: me.totalDamageDealtToChampions ?? 0,
      visionScore: me.visionScore ?? 0,
      summoner1Id: me.summoner1Id ?? null,
      summoner2Id: me.summoner2Id ?? null,
      killParticipation: kp,
      teamKills,
      teamDamageSharePct: dmgShare,
      controlWardsPlaced:
        ch?.controlWardsPlaced != null &&
        Number.isFinite(Number(ch.controlWardsPlaced))
          ? Number(ch.controlWardsPlaced)
          : null,
      turretPlatesTaken:
        ch?.turretPlatesTaken != null &&
        Number.isFinite(Number(ch.turretPlatesTaken))
          ? Number(ch.turretPlatesTaken)
          : null,
      soloKills:
        ch?.soloKills != null && Number.isFinite(Number(ch.soloKills))
          ? Number(ch.soloKills)
          : null,
      hasTimeline,
      goldDiffAt10: tl?.goldDiffAt10 ?? null,
      csAt10: tl?.csAt10 ?? null,
      deathsBefore10: tl?.deathsBefore10 ?? null,
      lossShape: tl?.lossShape ?? null,
    });
  }

  const { estimateMatchLpDeltas } = await import("@/lib/stats/matchLpDelta");
  const snapshots = await listRankSnapshots(playerId, {
    sinceMs: 45 * 24 * 60 * 60_000,
    limit: 400,
  });
  const deltaMap = estimateMatchLpDeltas({
    matches: matchDtos,
    puuid,
    snapshots: snapshots.map((s) => ({
      queueType: s.queueType,
      ladderScore: s.ladderScore,
      createdAt: s.createdAt,
      games: s.wins + s.losses,
    })),
  });

  return built.map((row) => {
    const d = deltaMap.get(row.matchId);
    return {
      ...row,
      lpDelta: d?.lpDelta ?? null,
      lpDeltaSource: d?.source ?? null,
    };
  });
}

export async function upsertPlayer(input: {
  puuid: string;
  gameName: string;
  tagLine: string;
  platform: PlatformRegion;
  summoner: SummonerDto | null;
  ranked: LeagueEntryDto[];
  rankSource?: string;
  /**
   * Quando false (ex.: sync de referência), não grava RankSnapshot.
   * Stats/PDL do “eu” só usam snapshots do AppProfile.
   */
  recordRank?: boolean;
}) {
  const player = await db.player.upsert({
    where: { puuid: input.puuid },
    create: {
      puuid: input.puuid,
      gameName: input.gameName,
      tagLine: input.tagLine,
      platform: input.platform,
      profileIconId: input.summoner?.profileIconId ?? null,
      summonerLevel: input.summoner?.summonerLevel ?? null,
      rankedJson: input.ranked as unknown as Prisma.InputJsonValue,
    },
    update: {
      gameName: input.gameName,
      tagLine: input.tagLine,
      platform: input.platform,
      profileIconId: input.summoner?.profileIconId ?? null,
      summonerLevel: input.summoner?.summonerLevel ?? null,
      rankedJson: input.ranked as unknown as Prisma.InputJsonValue,
    },
  });

  if (input.recordRank !== false) {
    await recordRankSnapshots(
      player.id,
      input.ranked,
      input.rankSource ?? "sync",
    );
  }
  return player;
}

export async function recordRankSnapshots(
  playerId: string,
  ranked: LeagueEntryDto[],
  source = "sync",
  options?: { force?: boolean },
): Promise<void> {
  const { entryToRankPoint, SOLO_QUEUE, FLEX_QUEUE } = await import(
    "@/lib/stats/lpLedger"
  );
  const wanted = ranked.filter(
    (e) => e.queueType === SOLO_QUEUE || e.queueType === FLEX_QUEUE,
  );
  if (wanted.length === 0) return;
  const force = options?.force === true;

  for (const entry of wanted) {
    const point = entryToRankPoint(entry);
    const latest = await db.rankSnapshot.findFirst({
      where: { playerId, queueType: point.queueType },
      orderBy: { createdAt: "desc" },
    });
    // Evita spam: só grava se LP/tier mudou ou último snapshot tem >25min
    // `force` — pós-partida / sync manual (fecha snapshotStale).
    const ageMs = latest
      ? Date.now() - latest.createdAt.getTime()
      : Number.POSITIVE_INFINITY;
    const changed =
      !latest ||
      latest.ladderScore !== point.ladderScore ||
      latest.wins !== point.wins ||
      latest.losses !== point.losses;
    if (!force && !changed && ageMs < 25 * 60_000) continue;

    await db.rankSnapshot.create({
      data: {
        playerId,
        queueType: point.queueType,
        tier: point.tier,
        rank: point.rank,
        lp: point.lp,
        wins: point.wins,
        losses: point.losses,
        ladderScore: point.ladderScore,
        source,
      },
    });
  }
}

export async function listRankSnapshots(
  playerId: string,
  options?: { queueType?: string; sinceMs?: number; limit?: number },
) {
  const since =
    options?.sinceMs != null ? new Date(Date.now() - options.sinceMs) : undefined;
  return db.rankSnapshot.findMany({
    where: {
      playerId,
      ...(options?.queueType ? { queueType: options.queueType } : {}),
      ...(since ? { createdAt: { gte: since } } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: options?.limit ?? 200,
  });
}

export async function getDayLpSummaryForPlayer(
  playerId: string,
  puuid: string,
  options?: { queueType?: string },
) {
  const { computeDayLpSummary, QUEUE_ID_BY_TYPE, SOLO_QUEUE } = await import(
    "@/lib/stats/lpLedger"
  );
  const queueType = options?.queueType ?? SOLO_QUEUE;
  const queueId = QUEUE_ID_BY_TYPE[queueType];
  const snapshots = await listRankSnapshots(playerId, {
    queueType,
    sinceMs: 3 * 24 * 60 * 60_000,
  });
  // Só conta partidas da mesma fila do snapshot (Solo ≠ Flex).
  const rows = await db.playerMatch.findMany({
    where: {
      playerId,
      player: { puuid },
      match: {
        queueId: queueId != null ? queueId : { in: QUEUE_IDS.ranked },
      },
    },
    select: { win: true, match: { select: { gameCreation: true } } },
    orderBy: { match: { gameCreation: "desc" } },
    take: 40,
  });
  const gamesToday = rows.map((r) => ({
    win: r.win,
    createdAt: Number(r.match.gameCreation),
  }));

  return {
    ...computeDayLpSummary({
      snapshots,
      queueType,
      gamesToday,
    }),
    lastGameAt: gamesToday[0]?.createdAt ?? null,
  };
}

export type DayLpByQueue = {
  solo: Awaited<ReturnType<typeof getDayLpSummaryForPlayer>>;
  flex: Awaited<ReturnType<typeof getDayLpSummaryForPlayer>>;
  /** Fila de acompanhamento (preferência do perfil ou heurística). */
  active: Awaited<ReturnType<typeof getDayLpSummaryForPlayer>>;
};

export async function getDayLpByQueue(
  playerId: string,
  puuid: string,
  options?: {
    prefer?: QueueFilter;
    /** Consulta a partida ao vivo (spectator) para saber a fila atual. */
    livePlatform?: PlatformRegion;
  },
): Promise<DayLpByQueue> {
  const { FLEX_QUEUE, SOLO_QUEUE } = await import("@/lib/stats/lpLedger");
  const prefer = options?.prefer;
  const explicit = prefer === "solo" || prefer === "flex";
  const [solo, flex, liveQueue] = await Promise.all([
    getDayLpSummaryForPlayer(playerId, puuid, { queueType: SOLO_QUEUE }),
    getDayLpSummaryForPlayer(playerId, puuid, { queueType: FLEX_QUEUE }),
    !explicit && options?.livePlatform
      ? import("@/lib/live/currentQueue").then((m) =>
          m.getLiveRankedQueueType(options.livePlatform!, puuid),
        )
      : Promise.resolve(null),
  ]);
  const lastToday = (s: typeof solo) =>
    s.gamesToday > 0 ? (s.lastGameAt ?? 0) : -1;
  const active =
    prefer === "solo"
      ? solo
      : prefer === "flex"
        ? flex
        : liveQueue === FLEX_QUEUE
          ? flex
          : liveQueue === SOLO_QUEUE
            ? solo
            : lastToday(flex) > lastToday(solo)
              ? flex
              : solo;
  return { solo, flex, active };
}

export async function getFreshAnalysisRun(
  playerId: string,
  queue: QueueFilter,
  count: number,
): Promise<StoredAnalyzeResponse | null> {
  return getLatestAnalysisRun(playerId, queue, count, {
    maxAgeMs: AGGREGATE_TTL_MS,
  });
}

/** Última análise persistida (TTL opcional). */
export async function getLatestAnalysisRun(
  playerId: string,
  queue: QueueFilter,
  count: number,
  options?: { maxAgeMs?: number; allowNearbyCount?: boolean },
): Promise<StoredAnalyzeResponse | null> {
  const cutoff =
    options?.maxAgeMs != null
      ? new Date(Date.now() - options.maxAgeMs)
      : undefined;

  const run = await db.analysisRun.findFirst({
    where: {
      playerId,
      queue,
      ...(options?.allowNearbyCount ? {} : { count }),
      ...(cutoff ? { createdAt: { gte: cutoff } } : {}),
    },
    orderBy: { createdAt: "desc" },
  });

  if (!run) return null;

  const result = normalizeAggregateResult(
    run.result as unknown as AggregateResult,
  );
  return {
    ...result,
    cached: true,
    matchIdsFetched: run.analyzedGames,
    queue,
    source: "db",
  };
}

export async function getLastAnalysisSyncedAt(
  playerId: string,
): Promise<Date | null> {
  const run = await db.analysisRun.findFirst({
    where: { playerId },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return run?.createdAt ?? null;
}

function emptyTemporal(): TemporalInsights {
  return {
    timezone: PLAYER_TIMEZONE,
    byHour: [],
    byDayOfWeek: [],
    byPatch: [],
    currentPatch: null,
    sessionIndex: [],
    afterWinStreaks: [],
    afterLossStreaks: [],
    byRefillGap: [],
    bySessionLength: [],
    recentForm: null,
    champByHour: [],
    roleByHour: [],
    avoidList: [],
    bestPlayWindow: null,
    bestDay: null,
    alerts: [],
  };
}

function normalizeAggregateResult(result: AggregateResult): AggregateResult {
  const temporal = {
    ...emptyTemporal(),
    ...(result.temporal ?? {}),
    afterLossStreaks: result.temporal?.afterLossStreaks ?? [],
    byRefillGap: result.temporal?.byRefillGap ?? [],
    bySessionLength: result.temporal?.bySessionLength ?? [],
    recentForm: result.temporal?.recentForm ?? null,
    champByHour: result.temporal?.champByHour ?? [],
    roleByHour: result.temporal?.roleByHour ?? [],
    avoidList: result.temporal?.avoidList ?? [],
  };

  return {
    ...result,
    temporal,
    champions: (result.champions ?? []).map((c) => ({
      ...c,
      topBuilds: c.topBuilds ?? [],
      topRunes: (c.topRunes ?? []).map((r) => ({
        ...r,
        primaryPerkIds: r.primaryPerkIds ?? [r.keystone],
        subPerkIds: r.subPerkIds ?? [],
        perkIds: r.perkIds ?? [r.keystone],
      })),
      matchups: c.matchups ?? [],
      allySynergies: c.allySynergies ?? [],
      matchupBuilds: c.matchupBuilds ?? [],
      matchupRunes: (c.matchupRunes ?? []).map((r) => ({
        ...r,
        primaryPerkIds: r.primaryPerkIds ?? [r.keystone],
        subPerkIds: r.subPerkIds ?? [],
        perkIds: r.perkIds ?? [r.keystone],
      })),
      matchupSpells: c.matchupSpells ?? [],
    })),
    topRecommendations: (result.topRecommendations ?? []).map((c) => ({
      ...c,
      topBuilds: c.topBuilds ?? [],
      topRunes: (c.topRunes ?? []).map((r) => ({
        ...r,
        primaryPerkIds: r.primaryPerkIds ?? [r.keystone],
        subPerkIds: r.subPerkIds ?? [],
        perkIds: r.perkIds ?? [r.keystone],
      })),
      matchups: c.matchups ?? [],
      allySynergies: c.allySynergies ?? [],
      matchupBuilds: c.matchupBuilds ?? [],
      matchupRunes: (c.matchupRunes ?? []).map((r) => ({
        ...r,
        primaryPerkIds: r.primaryPerkIds ?? [r.keystone],
        subPerkIds: r.subPerkIds ?? [],
        perkIds: r.perkIds ?? [r.keystone],
      })),
      matchupSpells: c.matchupSpells ?? [],
    })),
    topAllySynergies: result.topAllySynergies ?? [],
  };
}

/**
 * Upsert por `Match.matchId` (Riot) + `PlayerMatch (playerId, matchId)`.
 * Não duplica — create só na 1ª vez; update em re-sync.
 * @returns IDs Riot que criaram vínculo novo neste player.
 */
export async function persistMatchesForPlayer(
  playerId: string,
  puuid: string,
  matches: MatchDto[],
): Promise<{ newRiotMatchIds: string[] }> {
  const newRiotMatchIds: string[] = [];

  for (const match of matches) {
    const riotId = match.metadata.matchId;
    const me = match.info.participants.find((p) => p.puuid === puuid);
    const existing = await db.match.findUnique({
      where: { matchId: riotId },
      select: { id: true },
    });
    const saved = await db.match.upsert({
      where: { matchId: riotId },
      create: {
        matchId: riotId,
        queueId: match.info.queueId,
        gameCreation: BigInt(match.info.gameCreation),
        gameDuration: match.info.gameDuration,
        gameVersion: match.info.gameVersion ?? null,
        payload: match as unknown as Prisma.InputJsonValue,
      },
      update: {
        queueId: match.info.queueId,
        gameCreation: BigInt(match.info.gameCreation),
        gameDuration: match.info.gameDuration,
        gameVersion: match.info.gameVersion ?? null,
        payload: match as unknown as Prisma.InputJsonValue,
      },
    });

    if (!me) continue;

    const priorLink = existing
      ? await db.playerMatch.findUnique({
          where: {
            playerId_matchId: { playerId, matchId: existing.id },
          },
          select: { id: true },
        })
      : null;

    const role = normalizeRole(me.teamPosition, me.individualPosition);
    const enemy = findLanerEnemy(match, me);
    const allies = findAllies(match, me);
    const runes = extractRunesFromParticipant(me);
    const spells = extractSpells(me);
    const items = [me.item0, me.item1, me.item2, me.item3, me.item4, me.item5];
    const allyChampionIds = allies.map((a) => a.championId);

    await db.playerMatch.upsert({
      where: {
        playerId_matchId: {
          playerId,
          matchId: saved.id,
        },
      },
      create: {
        playerId,
        matchId: saved.id,
        championId: me.championId,
        win: me.win,
        role,
        items,
        enemyChampionId: enemy?.championId ?? null,
        allyChampionIds,
        primaryStyle: runes.primaryStyle,
        subStyle: runes.subStyle,
        keystone: runes.keystone,
        perkIds: runes.perkIds,
        runeFingerprint: runes.runeFingerprint,
        summoner1Id: spells.summoner1Id,
        summoner2Id: spells.summoner2Id,
        spellFingerprint: spells.spellFingerprint,
      },
      update: {
        championId: me.championId,
        win: me.win,
        role,
        items,
        enemyChampionId: enemy?.championId ?? null,
        allyChampionIds,
        primaryStyle: runes.primaryStyle,
        subStyle: runes.subStyle,
        keystone: runes.keystone,
        perkIds: runes.perkIds,
        runeFingerprint: runes.runeFingerprint,
        summoner1Id: spells.summoner1Id,
        summoner2Id: spells.summoner2Id,
        spellFingerprint: spells.spellFingerprint,
      },
    });

    if (!priorLink) newRiotMatchIds.push(riotId);
  }

  return { newRiotMatchIds };
}

/** Quais IDs Riot já estão ligados a este player (para pular fetch). */
export async function existingPlayerRiotMatchIds(
  playerId: string,
  riotMatchIds: string[],
): Promise<Set<string>> {
  if (riotMatchIds.length === 0) return new Set();
  const rows = await db.match.findMany({
    where: { matchId: { in: riotMatchIds } },
    select: {
      matchId: true,
      players: {
        where: { playerId },
        select: { id: true },
        take: 1,
      },
    },
  });
  return new Set(
    rows.filter((r) => r.players.length > 0).map((r) => r.matchId),
  );
}

export async function persistAnalysisRun(input: {
  playerId: string;
  queue: QueueFilter;
  count: number;
  stats: AggregateResult;
}): Promise<void> {
  const run = await db.analysisRun.create({
    data: {
      playerId: input.playerId,
      queue: input.queue,
      count: input.count,
      analyzedGames: input.stats.analyzedGames,
      wins: input.stats.wins,
      overallWr: input.stats.overallWr,
      result: input.stats as unknown as Prisma.InputJsonValue,
      championStats: {
        create: input.stats.champions.map((c) => ({
          championId: c.championId,
          championName: c.championName,
          games: c.games,
          wins: c.wins,
          wr: c.wr,
          wilsonLower: c.wilsonLower,
          lift: c.lift,
          confidence: c.confidence,
          kda: c.kda,
          csPerMin: c.csPerMin,
          avgDamage: c.avgDamage,
        })),
      },
      buildStats: {
        create: input.stats.champions.flatMap((c) =>
          c.topBuilds.map((b) => ({
            championId: c.championId,
            fingerprint: b.fingerprint,
            items: b.items,
            games: b.games,
            wins: b.wins,
            wr: b.wr,
            wilsonLower: b.wilsonLower,
            lift: b.lift,
            confidence: b.confidence,
          })),
        ),
      },
      matchupStats: {
        create: [
          ...input.stats.bestMatchups,
          ...input.stats.worstMatchups,
        ].map((m) => ({
          myChampionId: m.myChampionId,
          enemyChampionId: m.enemyChampionId,
          enemyChampionName: m.enemyChampionName,
          role: m.role,
          games: m.games,
          wins: m.wins,
          wr: m.wr,
          wilsonLower: m.wilsonLower,
          lift: m.lift,
          confidence: m.confidence,
        })),
      },
      roleStats: {
        create: input.stats.roles.map((r) => ({
          role: r.role,
          games: r.games,
          wins: r.wins,
          wr: r.wr,
          wilsonLower: r.wilsonLower,
          lift: r.lift,
          confidence: r.confidence,
          kda: r.kda,
        })),
      },
      runeStats: {
        create: input.stats.champions.flatMap((c) =>
          c.topRunes.map((r) => ({
            championId: c.championId,
            role: r.role,
            fingerprint: r.fingerprint,
            primaryStyle: r.primaryStyle,
            keystone: r.keystone,
            subStyle: r.subStyle,
            primaryPerkIds: r.primaryPerkIds ?? [],
            subPerkIds: r.subPerkIds ?? [],
            perkIds: r.perkIds ?? [],
            games: r.games,
            wins: r.wins,
            wr: r.wr,
            wilsonLower: r.wilsonLower,
            lift: r.lift,
            confidence: r.confidence,
          })),
        ),
      },
      allySynergyStats: {
        create: input.stats.champions.flatMap((c) =>
          (c.allySynergies ?? []).slice(0, 8).map((s) => ({
            myChampionId: s.myChampionId,
            allyChampionId: s.allyChampionId,
            allyChampionName: s.allyChampionName,
            games: s.games,
            wins: s.wins,
            wr: s.wr,
            wilsonLower: s.wilsonLower,
            lift: s.lift,
            confidence: s.confidence,
          })),
        ),
      },
      matchupBuildStats: {
        create: input.stats.champions.flatMap((c) =>
          (c.matchupBuilds ?? []).slice(0, 10).map((b) => ({
            myChampionId: b.myChampionId,
            enemyChampionId: b.enemyChampionId,
            enemyChampionName: b.enemyChampionName,
            role: b.role,
            fingerprint: b.fingerprint,
            items: b.items,
            games: b.games,
            wins: b.wins,
            wr: b.wr,
            wilsonLower: b.wilsonLower,
            lift: b.lift,
            confidence: b.confidence,
          })),
        ),
      },
      matchupRuneStats: {
        create: input.stats.champions.flatMap((c) =>
          (c.matchupRunes ?? []).slice(0, 10).map((r) => ({
            myChampionId: r.myChampionId,
            enemyChampionId: r.enemyChampionId,
            enemyChampionName: r.enemyChampionName,
            role: r.role,
            fingerprint: r.fingerprint,
            primaryStyle: r.primaryStyle,
            keystone: r.keystone,
            subStyle: r.subStyle,
            primaryPerkIds: r.primaryPerkIds ?? [],
            subPerkIds: r.subPerkIds ?? [],
            perkIds: r.perkIds ?? [],
            games: r.games,
            wins: r.wins,
            wr: r.wr,
            wilsonLower: r.wilsonLower,
            lift: r.lift,
            confidence: r.confidence,
          })),
        ),
      },
      matchupSpellStats: {
        create: input.stats.champions.flatMap((c) =>
          (c.matchupSpells ?? []).slice(0, 10).map((s) => ({
            myChampionId: s.myChampionId,
            enemyChampionId: s.enemyChampionId,
            enemyChampionName: s.enemyChampionName,
            role: s.role,
            fingerprint: s.fingerprint,
            spellIds: s.spellIds,
            games: s.games,
            wins: s.wins,
            wr: s.wr,
            wilsonLower: s.wilsonLower,
            lift: s.lift,
            confidence: s.confidence,
          })),
        ),
      },
    },
  });

  void run;
}

export async function getMatchFromDb(
  matchId: string,
): Promise<MatchDto | null> {
  const row = await db.match.findUnique({
    where: { matchId },
    select: { payload: true },
  });
  if (!row) return null;
  return row.payload as unknown as MatchDto;
}

export async function getMatchTimelineFromDb(
  matchId: string,
): Promise<import("@/lib/riot/types").MatchTimelineDto | null> {
  const row = await db.match.findUnique({
    where: { matchId },
    select: { timeline: true },
  });
  if (!row?.timeline) return null;
  return row.timeline as unknown as import("@/lib/riot/types").MatchTimelineDto;
}

export async function saveMatchTimeline(
  matchId: string,
  timeline: import("@/lib/riot/types").MatchTimelineDto,
): Promise<void> {
  await db.match.update({
    where: { matchId },
    data: {
      timeline: timeline as unknown as Prisma.InputJsonValue,
      timelineFetchedAt: new Date(),
    },
  });
}

/** Partida ranked sua mais recente sem timeline, nos campeões pedidos. */
export async function findOwnMatchMissingTimeline(
  playerId: string,
  championIds: number[],
  excludeMatchIds: string[] = [],
): Promise<string | null> {
  if (championIds.length === 0) return null;
  const row = await db.playerMatch.findFirst({
    where: {
      playerId,
      championId: { in: championIds },
      match: {
        queueId: { in: [420, 440] },
        timeline: { equals: Prisma.DbNull },
        ...(excludeMatchIds.length ? { matchId: { notIn: excludeMatchIds } } : {}),
      },
    },
    select: { match: { select: { matchId: true } } },
    orderBy: { match: { gameCreation: "desc" } },
  });
  return row?.match.matchId ?? null;
}

/**
 * Até `limit` derrotas Solo/Duo recentes sem timeline (lazy fill).
 */
export async function listRecentLossesMissingTimeline(
  playerId: string,
  options: { limit?: number } = {},
): Promise<{ matchId: string; gameCreation: number }[]> {
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 10);
  const rows = await db.playerMatch.findMany({
    where: {
      playerId,
      win: false,
      match: {
        queueId: { in: [420, 440] },
        timeline: { equals: Prisma.DbNull },
      },
    },
    include: {
      match: { select: { matchId: true, gameCreation: true } },
    },
    orderBy: { match: { gameCreation: "desc" } },
    take: limit,
  });
  return rows.map((r) => ({
    matchId: r.match.matchId,
    gameCreation: Number(r.match.gameCreation),
  }));
}

export async function createDraftSession(input: {
  playerId: string;
  role: string;
  allyChampionIds: number[];
  enemyChampionIds: number[];
  bannedChampionIds: number[];
  recommendedChampionIds: number[];
  pickedChampionId?: number | null;
  resultJson?: Prisma.InputJsonValue;
}) {
  return db.draftSession.create({
    data: {
      playerId: input.playerId,
      role: input.role,
      allyChampionIds: input.allyChampionIds,
      enemyChampionIds: input.enemyChampionIds,
      bannedChampionIds: input.bannedChampionIds,
      recommendedChampionIds: input.recommendedChampionIds,
      pickedChampionId: input.pickedChampionId ?? null,
      resultJson: input.resultJson,
    },
  });
}

export async function updateDraftSessionPick(
  sessionId: string,
  playerId: string,
  pickedChampionId: number,
) {
  return db.draftSession.updateMany({
    where: { id: sessionId, playerId },
    data: { pickedChampionId },
  });
}

export type AppProfileView = {
  playerId: string;
  puuid: string;
  gameName: string;
  tagLine: string;
  platform: string;
  profileIconId: number | null;
  preferredRole: string;
  queue: string;
  matchCount: number;
  dailyLpTarget: number;
  dailyLpStop: number;
  dailyLpTargetFlex: number | null;
  dailyLpStopFlex: number | null;
  storedMatchCount: number;
  lastSyncedAt: string | null;
};

async function toAppProfileView(row: {
  preferredRole: string;
  queue: string;
  matchCount: number;
  dailyLpTarget?: number;
  dailyLpStop?: number;
  dailyLpTargetFlex?: number | null;
  dailyLpStopFlex?: number | null;
  player: {
    id: string;
    puuid: string;
    gameName: string;
    tagLine: string;
    platform: string;
    profileIconId: number | null;
  };
}): Promise<AppProfileView> {
  const [storedMatchCount, lastSyncedAt] = await Promise.all([
    countStoredMatches(row.player.id, row.queue as QueueFilter),
    getLastAnalysisSyncedAt(row.player.id),
  ]);

  return {
    playerId: row.player.id,
    puuid: row.player.puuid,
    gameName: row.player.gameName,
    tagLine: row.player.tagLine,
    platform: row.player.platform,
    profileIconId: row.player.profileIconId,
    preferredRole: row.preferredRole,
    queue: row.queue,
    matchCount: row.matchCount,
    dailyLpTarget: row.dailyLpTarget ?? 30,
    dailyLpStop: row.dailyLpStop ?? -40,
    dailyLpTargetFlex: row.dailyLpTargetFlex ?? null,
    dailyLpStopFlex: row.dailyLpStopFlex ?? null,
    storedMatchCount,
    lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
  };
}

export async function getAppProfile(): Promise<AppProfileView | null> {
  try {
    const row = await db.appProfile.findUnique({
      where: { id: "default" },
      include: {
        player: {
          select: {
            id: true,
            puuid: true,
            gameName: true,
            tagLine: true,
            platform: true,
            profileIconId: true,
          },
        },
      },
    });
    if (!row) return null;
    return toAppProfileView(row);
  } catch {
    // Build-time / DB offline — trata como sem perfil
    return null;
  }
}

export async function upsertAppProfile(input: {
  playerId: string;
  preferredRole?: string;
  queue?: string;
  matchCount?: number;
  dailyLpTarget?: number;
  dailyLpStop?: number;
  /** null limpa e herda Solo; undefined não altera. */
  dailyLpTargetFlex?: number | null;
  dailyLpStopFlex?: number | null;
}): Promise<AppProfileView> {
  const row = await db.appProfile.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      playerId: input.playerId,
      preferredRole: input.preferredRole ?? "MIDDLE",
      queue: input.queue ?? "ranked",
      matchCount: input.matchCount ?? 50,
      dailyLpTarget: input.dailyLpTarget ?? 30,
      dailyLpStop: input.dailyLpStop ?? -40,
      dailyLpTargetFlex: input.dailyLpTargetFlex ?? null,
      dailyLpStopFlex: input.dailyLpStopFlex ?? null,
    },
    update: {
      playerId: input.playerId,
      ...(input.preferredRole != null
        ? { preferredRole: input.preferredRole }
        : {}),
      ...(input.queue != null ? { queue: input.queue } : {}),
      ...(input.matchCount != null ? { matchCount: input.matchCount } : {}),
      ...(input.dailyLpTarget != null
        ? { dailyLpTarget: input.dailyLpTarget }
        : {}),
      ...(input.dailyLpStop != null ? { dailyLpStop: input.dailyLpStop } : {}),
      ...(input.dailyLpTargetFlex !== undefined
        ? { dailyLpTargetFlex: input.dailyLpTargetFlex }
        : {}),
      ...(input.dailyLpStopFlex !== undefined
        ? { dailyLpStopFlex: input.dailyLpStopFlex }
        : {}),
    },
    include: {
      player: {
        select: {
          id: true,
          puuid: true,
          gameName: true,
          tagLine: true,
          platform: true,
          profileIconId: true,
        },
      },
    },
  });

  return toAppProfileView(row);
}

export async function clearAppProfile(): Promise<void> {
  await db.appProfile.deleteMany({ where: { id: "default" } });
}

export type CoachNotesView = {
  /** Texto efetivo do dia (vazio se a data gravada ≠ hoje). */
  dailyNote: string;
  dailyNoteDate: string | null;
  /** true se a nota salva é de outro dia (UI começa limpa). */
  dailyStale: boolean;
  generalNote: string;
  todayKey: string;
};

export async function getCoachNotes(): Promise<CoachNotesView | null> {
  const { todayDateKey } = await import("@/lib/stats/temporal");
  const todayKey = todayDateKey();
  try {
    const row = await db.appProfile.findUnique({
      where: { id: "default" },
      select: {
        dailyNote: true,
        dailyNoteDate: true,
        generalNote: true,
      },
    });
    if (!row) return null;
    const dailyStale =
      Boolean(row.dailyNoteDate) && row.dailyNoteDate !== todayKey;
    return {
      dailyNote: dailyStale ? "" : (row.dailyNote ?? ""),
      dailyNoteDate: row.dailyNoteDate ?? null,
      dailyStale,
      generalNote: row.generalNote ?? "",
      todayKey,
    };
  } catch {
    return null;
  }
}

export async function upsertCoachNotes(input: {
  dailyNote?: string;
  generalNote?: string;
}): Promise<CoachNotesView> {
  const { todayDateKey } = await import("@/lib/stats/temporal");
  const todayKey = todayDateKey();
  const profile = await getAppProfile();
  if (!profile) {
    throw new Error("Configure o perfil antes de salvar notas");
  }

  const data: {
    dailyNote?: string | null;
    dailyNoteDate?: string | null;
    generalNote?: string | null;
  } = {};

  if (input.dailyNote !== undefined) {
    const trimmed = input.dailyNote.trim();
    data.dailyNote = trimmed.length ? trimmed : null;
    data.dailyNoteDate = trimmed.length ? todayKey : null;
  }
  if (input.generalNote !== undefined) {
    const trimmed = input.generalNote.trim();
    data.generalNote = trimmed.length ? trimmed : null;
  }

  await db.appProfile.update({
    where: { id: "default" },
    data,
  });

  const notes = await getCoachNotes();
  if (!notes) {
    return {
      dailyNote: "",
      dailyNoteDate: null,
      dailyStale: false,
      generalNote: "",
      todayKey,
    };
  }
  return notes;
}

export type ReferencePlayerView = {
  id: string;
  playerId: string;
  puuid: string;
  gameName: string;
  tagLine: string;
  platform: string;
  profileIconId: number | null;
  label: string | null;
  notes: string | null;
  championIds: number[];
  matchCount: number;
  storedMatchCount: number;
  lastSyncedAt: string | null;
};

export async function listReferencePlayers(): Promise<ReferencePlayerView[]> {
  const profile = await db.appProfile.findUnique({ where: { id: "default" } });
  if (!profile) return [];

  const rows = await db.referencePlayer.findMany({
    where: { appProfileId: "default" },
    include: {
      player: {
        select: {
          id: true,
          puuid: true,
          gameName: true,
          tagLine: true,
          platform: true,
          profileIconId: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return Promise.all(
    rows.map(async (row) => {
      const [storedMatchCount, lastSyncedAt] = await Promise.all([
        countStoredMatches(row.player.id, "ranked"),
        getLastAnalysisSyncedAt(row.player.id),
      ]);
      return {
        id: row.id,
        playerId: row.player.id,
        puuid: row.player.puuid,
        gameName: row.player.gameName,
        tagLine: row.player.tagLine,
        platform: row.player.platform,
        profileIconId: row.player.profileIconId,
        label: row.label,
        notes: row.notes,
        championIds: row.championIds,
        matchCount: row.matchCount,
        storedMatchCount,
        lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
      };
    }),
  );
}

export async function addReferencePlayer(input: {
  playerId: string;
  label?: string | null;
  notes?: string | null;
  championIds?: number[];
  matchCount?: number;
}): Promise<ReferencePlayerView> {
  await db.appProfile.findUniqueOrThrow({ where: { id: "default" } });

  const row = await db.referencePlayer.upsert({
    where: {
      appProfileId_playerId: {
        appProfileId: "default",
        playerId: input.playerId,
      },
    },
    create: {
      appProfileId: "default",
      playerId: input.playerId,
      label: input.label ?? null,
      notes: input.notes ?? null,
      championIds: input.championIds ?? [],
      matchCount: input.matchCount ?? 100,
    },
    update: {
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(input.championIds !== undefined
        ? { championIds: input.championIds }
        : {}),
      ...(input.matchCount !== undefined
        ? { matchCount: input.matchCount }
        : {}),
    },
    include: {
      player: {
        select: {
          id: true,
          puuid: true,
          gameName: true,
          tagLine: true,
          platform: true,
          profileIconId: true,
        },
      },
    },
  });

  const [storedMatchCount, lastSyncedAt] = await Promise.all([
    countStoredMatches(row.player.id, "ranked"),
    getLastAnalysisSyncedAt(row.player.id),
  ]);

  return {
    id: row.id,
    playerId: row.player.id,
    puuid: row.player.puuid,
    gameName: row.player.gameName,
    tagLine: row.player.tagLine,
    platform: row.player.platform,
    profileIconId: row.player.profileIconId,
    label: row.label,
    notes: row.notes,
    championIds: row.championIds,
    matchCount: row.matchCount,
    storedMatchCount,
    lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
  };
}

/**
 * Remove o link de referência. Se o Player não for o AppProfile e não tiver
 * outras referências, apaga o Player (cascade em matches/snapshots/analyses).
 */
export async function removeReferencePlayer(id: string): Promise<void> {
  const row = await db.referencePlayer.findFirst({
    where: { id, appProfileId: "default" },
    select: { id: true, playerId: true },
  });
  if (!row) return;

  await db.referencePlayer.delete({ where: { id: row.id } });
  await cleanupOrphanReferencePlayer(row.playerId);
}

/** Apaga Player órfão de referência — nunca o AppProfile. */
export async function cleanupOrphanReferencePlayer(
  playerId: string,
): Promise<boolean> {
  const [appProfile, otherRefs] = await Promise.all([
    db.appProfile.findFirst({
      where: { id: "default", playerId },
      select: { id: true },
    }),
    db.referencePlayer.count({ where: { playerId } }),
  ]);
  if (appProfile || otherRefs > 0) return false;

  await db.player.delete({ where: { id: playerId } });
  return true;
}

export type ReferenceChampionInsight = {
  referenceId: string;
  gameName: string;
  tagLine: string;
  platform: string;
  label: string | null;
  championId: number;
  championName: string;
  games: number;
  wins: number;
  wr: number;
  topBuild: { items: number[]; games: number; wins: number; wr: number } | null;
  topRune: {
    fingerprint: string;
    primaryStyle: number;
    keystone: number;
    subStyle: number;
    primaryPerkIds: number[];
    subPerkIds: number[];
    perkIds: number[];
    games: number;
    wins: number;
    wr: number;
  } | null;
};

/** Builds/runas dos refs no campeão selecionado (só banco). */
export async function getReferenceInsightsForChampion(
  championId: number,
): Promise<ReferenceChampionInsight[]> {
  const refs = await listReferencePlayers();
  const insights: ReferenceChampionInsight[] = [];

  for (const ref of refs) {
    if (
      ref.championIds.length > 0 &&
      !ref.championIds.includes(championId)
    ) {
      continue;
    }

    const matches = await getStoredMatchesForPlayer(ref.playerId, {
      count: Math.max(ref.matchCount, 50),
      queue: "ranked",
    });

    let games = 0;
    let wins = 0;
    let champName = "";
    const builds = new Map<string, { items: number[]; games: number; wins: number }>();
    const runes = new Map<
      string,
      { games: number; wins: number }
    >();

    for (const match of matches) {
      const me = match.info.participants.find((p) => p.puuid === ref.puuid);
      if (!me || me.championId !== championId) continue;
      games += 1;
      if (me.win) wins += 1;
      champName = me.championName;

      const items = [me.item0, me.item1, me.item2, me.item3, me.item4, me.item5].filter(
        (id) => id > 0,
      );
      const fp = buildFingerprint(items);
      // Remake/surrender cedo não forma build.
      if (fp !== "empty" && match.info.gameDuration >= 15 * 60) {
        if (!builds.has(fp)) builds.set(fp, { items, games: 0, wins: 0 });
        const b = builds.get(fp)!;
        b.games += 1;
        if (me.win) b.wins += 1;
      }

      const rune = extractRunesFromParticipant(me);
      if (rune.runeFingerprint) {
        if (!runes.has(rune.runeFingerprint)) {
          runes.set(rune.runeFingerprint, { games: 0, wins: 0 });
        }
        const r = runes.get(rune.runeFingerprint)!;
        r.games += 1;
        if (me.win) r.wins += 1;
      }
    }

    if (games === 0) continue;

    const topBuildEntry = [...builds.entries()].sort(
      (a, b) => b[1].games - a[1].games || b[1].wins - a[1].wins,
    )[0];
    const topRuneEntry = [...runes.entries()].sort(
      (a, b) => b[1].games - a[1].games || b[1].wins - a[1].wins,
    )[0];
    const parsedRune = topRuneEntry
      ? parseRuneFingerprint(topRuneEntry[0])
      : null;

    insights.push({
      referenceId: ref.id,
      gameName: ref.gameName,
      tagLine: ref.tagLine,
      platform: ref.platform,
      label: ref.label,
      championId,
      championName: champName || String(championId),
      games,
      wins,
      wr: winRate(wins, games),
      topBuild: topBuildEntry
        ? {
            items: topBuildEntry[1].items,
            games: topBuildEntry[1].games,
            wins: topBuildEntry[1].wins,
            wr: winRate(topBuildEntry[1].wins, topBuildEntry[1].games),
          }
        : null,
      topRune:
        topRuneEntry && parsedRune
          ? {
              fingerprint: topRuneEntry[0],
              primaryStyle: parsedRune.primaryStyle,
              keystone: parsedRune.keystone,
              subStyle: parsedRune.subStyle,
              primaryPerkIds: parsedRune.primaryPerkIds,
              subPerkIds: parsedRune.subPerkIds,
              perkIds: parsedRune.perkIds,
              games: topRuneEntry[1].games,
              wins: topRuneEntry[1].wins,
              wr: winRate(topRuneEntry[1].wins, topRuneEntry[1].games),
            }
          : null,
    });
  }

  return insights.sort((a, b) => b.games - a.games);
}

export type SavedChampionBuildView = {
  id: string;
  championId: number;
  championName: string;
  name: string;
  role: string;
  items: number[];
  enemyChampionId: number | null;
  enemyChampionName: string | null;
  isDefault: boolean;
  notes: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

function toSavedBuildView(row: {
  id: string;
  championId: number;
  championName: string;
  name: string;
  role: string;
  items: number[];
  enemyChampionId: number | null;
  enemyChampionName: string | null;
  isDefault: boolean;
  notes: string | null;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}): SavedChampionBuildView {
  return {
    id: row.id,
    championId: row.championId,
    championName: row.championName,
    name: row.name,
    role: row.role,
    items: row.items,
    enemyChampionId: row.enemyChampionId,
    enemyChampionName: row.enemyChampionName,
    isDefault: row.isDefault,
    notes: row.notes,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listSavedBuilds(input?: {
  championId?: number;
}): Promise<SavedChampionBuildView[]> {
  const profile = await db.appProfile.findUnique({ where: { id: "default" } });
  if (!profile) return [];

  const rows = await db.savedChampionBuild.findMany({
    where: {
      appProfileId: "default",
      ...(input?.championId != null ? { championId: input.championId } : {}),
    },
    orderBy: [
      { championName: "asc" },
      { isDefault: "desc" },
      { sortOrder: "asc" },
      { createdAt: "asc" },
    ],
  });
  return rows.map(toSavedBuildView);
}

export async function createSavedBuild(input: {
  championId: number;
  championName: string;
  name: string;
  role?: string;
  items: number[];
  enemyChampionId?: number | null;
  enemyChampionName?: string | null;
  isDefault?: boolean;
  notes?: string | null;
}): Promise<SavedChampionBuildView> {
  const profile = await db.appProfile.findUnique({ where: { id: "default" } });
  if (!profile) {
    throw new Error("Configure seu perfil antes de salvar builds");
  }

  const items = input.items.filter((id) => id > 0).slice(0, 6);
  if (items.length < 1) {
    throw new Error("Informe ao menos 1 item");
  }

  if (input.isDefault) {
    await db.savedChampionBuild.updateMany({
      where: {
        appProfileId: "default",
        championId: input.championId,
        isDefault: true,
      },
      data: { isDefault: false },
    });
  }

  const count = await db.savedChampionBuild.count({
    where: { appProfileId: "default", championId: input.championId },
  });

  const row = await db.savedChampionBuild.create({
    data: {
      appProfileId: "default",
      championId: input.championId,
      championName: input.championName,
      name: input.name.trim() || "Build",
      role: input.role ?? "UNKNOWN",
      items,
      enemyChampionId: input.enemyChampionId ?? null,
      enemyChampionName: input.enemyChampionName ?? null,
      isDefault: input.isDefault ?? count === 0,
      notes: input.notes?.trim() || null,
      sortOrder: count,
    },
  });
  return toSavedBuildView(row);
}

export async function updateSavedBuild(
  id: string,
  input: {
    name?: string;
    role?: string;
    items?: number[];
    enemyChampionId?: number | null;
    enemyChampionName?: string | null;
    isDefault?: boolean;
    notes?: string | null;
  },
): Promise<SavedChampionBuildView> {
  const existing = await db.savedChampionBuild.findFirst({
    where: { id, appProfileId: "default" },
  });
  if (!existing) {
    throw new Error("Build não encontrada");
  }

  if (input.isDefault) {
    await db.savedChampionBuild.updateMany({
      where: {
        appProfileId: "default",
        championId: existing.championId,
        isDefault: true,
        NOT: { id },
      },
      data: { isDefault: false },
    });
  }

  const items =
    input.items != null
      ? input.items.filter((id) => id > 0).slice(0, 6)
      : undefined;
  if (items && items.length < 1) {
    throw new Error("Informe ao menos 1 item");
  }

  const row = await db.savedChampionBuild.update({
    where: { id },
    data: {
      ...(input.name != null ? { name: input.name.trim() || existing.name } : {}),
      ...(input.role != null ? { role: input.role } : {}),
      ...(items != null ? { items } : {}),
      ...(input.enemyChampionId !== undefined
        ? { enemyChampionId: input.enemyChampionId }
        : {}),
      ...(input.enemyChampionName !== undefined
        ? { enemyChampionName: input.enemyChampionName }
        : {}),
      ...(input.isDefault != null ? { isDefault: input.isDefault } : {}),
      ...(input.notes !== undefined
        ? { notes: input.notes?.trim() || null }
        : {}),
    },
  });
  return toSavedBuildView(row);
}

export async function deleteSavedBuild(id: string): Promise<void> {
  const existing = await db.savedChampionBuild.findFirst({
    where: { id, appProfileId: "default" },
  });
  if (!existing) return;

  await db.savedChampionBuild.delete({ where: { id } });

  if (existing.isDefault) {
    const next = await db.savedChampionBuild.findFirst({
      where: {
        appProfileId: "default",
        championId: existing.championId,
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    if (next) {
      await db.savedChampionBuild.update({
        where: { id: next.id },
        data: { isDefault: true },
      });
    }
  }
}
