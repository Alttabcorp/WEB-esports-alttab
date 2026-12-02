import {
  getMatchFromDb,
  getMatchTimelineFromDb,
  listRecentLossesMissingTimeline,
  saveMatchTimeline,
} from "@/lib/db/persist";
import { getRiotClient, resolveRouting } from "@/lib/riot/client";
import type { PlatformRegion } from "@/lib/riot/regions";
import type { MatchTimelineDto } from "@/lib/riot/types";
import {
  extractTimelineSignals,
  timelineSignalsToReasons,
  type TimelineSignals,
} from "@/lib/stats/timelineSignals";

/**
 * Busca timeline se ainda não estiver no PG. Idempotente.
 */
export async function ensureMatchTimeline(
  platform: PlatformRegion,
  matchId: string,
): Promise<MatchTimelineDto | null> {
  const cached = await getMatchTimelineFromDb(matchId);
  if (cached) return cached;

  const matchRow = await getMatchFromDb(matchId);
  if (!matchRow) return null;

  try {
    const client = getRiotClient();
    const routing = resolveRouting(platform);
    const timeline = await client.getMatchTimeline(routing, matchId);
    await saveMatchTimeline(matchId, timeline);
    return timeline;
  } catch {
    return null;
  }
}

export async function signalsForMatch(
  platform: PlatformRegion,
  matchId: string,
  puuid: string,
  options?: { fetchIfMissing?: boolean },
): Promise<TimelineSignals | null> {
  const match = await getMatchFromDb(matchId);
  if (!match) return null;

  let timeline = await getMatchTimelineFromDb(matchId);
  if (!timeline && options?.fetchIfMissing !== false) {
    timeline = await ensureMatchTimeline(platform, matchId);
  }
  if (!timeline) return null;
  return extractTimelineSignals(match, timeline, puuid);
}

/**
 * Lazy: até 10 derrotas ranked sem timeline (nunca no sync de 500).
 */
export async function backfillRecentLossTimelines(
  platform: PlatformRegion,
  playerId: string,
  puuid: string,
  limit = 10,
): Promise<{ fetched: number; reasonsByMatch: Record<string, string[]> }> {
  const missing = await listRecentLossesMissingTimeline(playerId, { limit });
  const reasonsByMatch: Record<string, string[]> = {};
  let fetched = 0;

  for (const row of missing) {
    const timeline = await ensureMatchTimeline(platform, row.matchId);
    if (!timeline) continue;
    fetched += 1;
    const match = await getMatchFromDb(row.matchId);
    if (!match) continue;
    const signals = extractTimelineSignals(match, timeline, puuid);
    if (signals) {
      reasonsByMatch[row.matchId] = timelineSignalsToReasons(signals);
    }
  }

  return { fetched, reasonsByMatch };
}
