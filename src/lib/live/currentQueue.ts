import { redisGetJson, redisSetJson } from "@/lib/cache/redis";
import { getRiotClient, RiotApiError } from "@/lib/riot/client";
import type { PlatformRegion } from "@/lib/riot/regions";
import { FLEX_QUEUE, SOLO_QUEUE } from "@/lib/stats/lpLedger";

/** Overlay faz poll a cada ~20s; spectator conta no rate limit (100/2min). */
const TTL_SECONDS = 45;

const QUEUE_TYPE_BY_ID: Record<number, string> = {
  420: SOLO_QUEUE,
  440: FLEX_QUEUE,
};

/**
 * Fila ranked da partida em andamento (spectator), ou `null` se fora de jogo,
 * em fila não ranqueada ou se a Riot falhar — nunca lança.
 */
export async function getLiveRankedQueueType(
  platform: PlatformRegion,
  puuid: string,
): Promise<string | null> {
  const key = `live:queue:${puuid}`;
  try {
    const cached = await redisGetJson<{ q: string | null }>(key);
    if (cached) return cached.q;
  } catch {
    // Redis fora: segue direto na Riot.
  }

  let q: string | null = null;
  try {
    const game = await getRiotClient().getActiveGameByPuuid(platform, puuid);
    q = QUEUE_TYPE_BY_ID[game.gameQueueConfigId ?? -1] ?? null;
  } catch (error) {
    if (!(error instanceof RiotApiError && error.status === 404)) return null;
  }

  try {
    await redisSetJson(key, { q }, TTL_SECONDS);
  } catch {
    // sem cache
  }
  return q;
}
