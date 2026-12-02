import { redisGetJson, redisSetJson } from "@/lib/cache/redis";
import { getRiotClient } from "@/lib/riot/client";
import type { PlatformRegion } from "@/lib/riot/regions";
import type { LeagueEntryDto } from "@/lib/riot/types";

const CACHE_TTL_SEC = 600;
const SOLO = "RANKED_SOLO_5x5";

const TIER_RANK: Record<string, number> = {
  IRON: 0,
  BRONZE: 1,
  SILVER: 2,
  GOLD: 3,
  PLATINUM: 4,
  EMERALD: 5,
  DIAMOND: 6,
  MASTER: 7,
  GRANDMASTER: 8,
  CHALLENGER: 9,
};

const DIV_RANK: Record<string, number> = {
  IV: 0,
  III: 1,
  II: 2,
  I: 3,
};

export type LobbyPlayerRank = {
  puuid: string;
  championId: number;
  isEnemy: boolean;
  tier: string | null;
  rank: string | null;
  lp: number | null;
  wins: number;
  losses: number;
  wr: number | null;
  label: string;
  /** Distância de elo vs você (tiers aproximados). Null se desconhecido. */
  tierDeltaVsMe: number | null;
};

export type LobbyScout = {
  enemies: LobbyPlayerRank[];
  allies: LobbyPlayerRank[];
  myLabel: string | null;
  enemiesTwoTiersAbove: number;
  threatLevel: "ok" | "caution" | "danger";
  summary: string;
};

export type LobbyThreat = {
  enemiesTwoTiersAbove: number;
  threatLevel: LobbyScout["threatLevel"];
  summary: string;
};

function cacheKey(puuid: string): string {
  return `lobby:league:${puuid}`;
}

function pickSolo(entries: LeagueEntryDto[]): LeagueEntryDto | null {
  return entries.find((e) => e.queueType === SOLO) ?? entries[0] ?? null;
}

function eloScore(tier: string | null, rank: string | null): number | null {
  if (!tier) return null;
  const t = TIER_RANK[tier.toUpperCase()];
  if (t == null) return null;
  if (t >= 7) return t * 4; // Master+
  const d = DIV_RANK[(rank ?? "IV").toUpperCase()] ?? 0;
  return t * 4 + d;
}

function formatLabel(entry: LeagueEntryDto | null): string {
  if (!entry?.tier) return "Unranked";
  const tier = entry.tier;
  if (["MASTER", "GRANDMASTER", "CHALLENGER"].includes(tier)) {
    return `${tier} ${entry.leaguePoints}LP`;
  }
  return `${tier} ${entry.rank}`;
}

async function leagueForPuuid(
  platform: PlatformRegion,
  puuid: string,
): Promise<LeagueEntryDto | null> {
  const cached = await redisGetJson<LeagueEntryDto | null>(cacheKey(puuid));
  if (cached !== null && cached !== undefined) {
    // Distingue miss: usamos sentinel? Se unranked, cacheia { queueType: SOLO, tier: "" ...}
    return cached.tier === "" ? null : cached;
  }

  try {
    const client = getRiotClient();
    const entries = await client.getLeagueEntriesByPuuid(platform, puuid);
    const solo = pickSolo(entries);
    if (solo) {
      await redisSetJson(cacheKey(puuid), solo, CACHE_TTL_SEC);
      return solo;
    }
    await redisSetJson(
      cacheKey(puuid),
      {
        leagueId: "",
        queueType: SOLO,
        tier: "",
        rank: "",
        leaguePoints: 0,
        wins: 0,
        losses: 0,
        hotStreak: false,
        veteran: false,
        freshBlood: false,
        inactive: false,
      } satisfies LeagueEntryDto,
      CACHE_TTL_SEC,
    );
    return null;
  } catch {
    return null;
  }
}

function toPlayerRank(input: {
  puuid: string;
  championId: number;
  isEnemy: boolean;
  entry: LeagueEntryDto | null;
  myScore: number | null;
}): LobbyPlayerRank {
  const { entry } = input;
  const games = (entry?.wins ?? 0) + (entry?.losses ?? 0);
  const my = input.myScore;
  const theirs = eloScore(entry?.tier ?? null, entry?.rank ?? null);
  return {
    puuid: input.puuid,
    championId: input.championId,
    isEnemy: input.isEnemy,
    tier: entry?.tier || null,
    rank: entry?.rank || null,
    lp: entry?.leaguePoints ?? null,
    wins: entry?.wins ?? 0,
    losses: entry?.losses ?? 0,
    wr: games > 0 ? entry!.wins / games : null,
    label: formatLabel(entry),
    tierDeltaVsMe:
      my != null && theirs != null
        ? Math.round((theirs - my) / 4)
        : null,
  };
}

/**
 * Scouting do lobby via League-V4 (máx. 9 lookups + você).
 * Fail-soft: desconhecido não quebra o coach.
 */
export async function scoutLobby(input: {
  platform: PlatformRegion;
  myPuuid: string;
  participants: {
    puuid: string;
    championId: number;
    teamId: number;
  }[];
}): Promise<LobbyScout> {
  const me = input.participants.find((p) => p.puuid === input.myPuuid);
  const others = input.participants
    .filter((p) => p.puuid && p.puuid !== input.myPuuid)
    .slice(0, 9);

  const myEntry = await leagueForPuuid(input.platform, input.myPuuid);
  const myScore = eloScore(myEntry?.tier ?? null, myEntry?.rank ?? null);
  const myLabel = myEntry ? formatLabel(myEntry) : null;

  const ranks: LobbyPlayerRank[] = [];
  for (const p of others) {
    const entry = await leagueForPuuid(input.platform, p.puuid);
    ranks.push(
      toPlayerRank({
        puuid: p.puuid,
        championId: p.championId,
        isEnemy: me ? p.teamId !== me.teamId : true,
        entry,
        myScore,
      }),
    );
  }

  const enemies = ranks.filter((r) => r.isEnemy);
  const allies = ranks.filter((r) => !r.isEnemy);
  const enemiesTwoTiersAbove = enemies.filter(
    (e) => e.tierDeltaVsMe != null && e.tierDeltaVsMe >= 2,
  ).length;

  let threatLevel: LobbyScout["threatLevel"] = "ok";
  let summary = "Lobby sem ameaça clara de elo.";
  if (enemiesTwoTiersAbove >= 2) {
    threatLevel = "danger";
    summary = `${enemiesTwoTiersAbove} inimigos ≥2 elos acima — considere dodge se pick fraco.`;
  } else if (enemiesTwoTiersAbove === 1) {
    threatLevel = "caution";
    summary = "1 inimigo bem acima no elo — jogue a lane com respeito.";
  } else if (
    enemies.filter((e) => e.tierDeltaVsMe != null && e.tierDeltaVsMe >= 1)
      .length >= 3
  ) {
    threatLevel = "caution";
    summary = "Lobby no geral acima do seu elo.";
  }

  return {
    enemies,
    allies,
    myLabel,
    enemiesTwoTiersAbove,
    threatLevel,
    summary,
  };
}

export function toLobbyThreat(scout: LobbyScout): LobbyThreat {
  return {
    enemiesTwoTiersAbove: scout.enemiesTwoTiersAbove,
    threatLevel: scout.threatLevel,
    summary: scout.summary,
  };
}
