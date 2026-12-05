import { getRedis } from "@/lib/cache/redis";
import type { ItemCatalogEntry } from "@/lib/ddragon";
import { finishedItems } from "@/lib/arsenal/personalItems";
import {
  getMatchTimelineFromDb,
  getStoredMatchesForPlayer,
} from "@/lib/db/persist";
import type { MatchDto } from "@/lib/riot/types";
import { purchaseOrderFromTimeline, type ItemGame } from "./itemPath";

const ORDER_PREFIX = "itemorder:v1";
const ORDER_TTL_SECONDS = 30 * 24 * 60 * 60;
/** Sem timeline ainda: tenta de novo depois (o backfill pode ter buscado). */
const NO_TIMELINE_TTL_SECONDS = 6 * 60 * 60;
const MIN_GAME_SECONDS = 15 * 60;
const MAX_GAMES = 150;

function orderKey(matchId: string, puuid: string) {
  return `${ORDER_PREFIX}:${matchId}:${puuid}`;
}

function enemyLaner(match: MatchDto, puuid: string): number | null {
  const me = match.info.participants.find((p) => p.puuid === puuid);
  if (!me?.teamPosition) return null;
  const opp = match.info.participants.find(
    (p) => p.teamId !== me.teamId && p.teamPosition === me.teamPosition,
  );
  return opp?.championId ?? null;
}

/**
 * Suas partidas ranked com o campeão, com os itens fechados na ordem real de
 * compra (timeline) quando disponível. Ordem fica em cache no Redis.
 */
export async function loadItemGames(input: {
  playerId: string;
  puuid: string;
  championId: number;
  catalog: Map<number, ItemCatalogEntry>;
}): Promise<{ games: ItemGame[]; timed: number }> {
  const matches = (
    await getStoredMatchesForPlayer(input.playerId, { count: 300, queue: "ranked" })
  )
    .filter((m) => m.info.gameDuration >= MIN_GAME_SECONDS)
    .filter((m) =>
      m.info.participants.some(
        (p) => p.puuid === input.puuid && p.championId === input.championId,
      ),
    )
    .slice(0, MAX_GAMES);
  if (matches.length === 0) return { games: [], timed: 0 };

  const redis = getRedis();
  const keys = matches.map((m) => orderKey(m.metadata.matchId, input.puuid));
  const cached = await redis.mget(...keys);

  const games: ItemGame[] = [];
  let timed = 0;
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i]!;
    const me = match.info.participants.find((p) => p.puuid === input.puuid)!;
    const finished = finishedItems(
      [me.item0, me.item1, me.item2, me.item3, me.item4, me.item5],
      input.catalog,
    );
    if (!finished) continue;
    const slotOrder = finished.map((f) => f.id);

    let order: number[] | null = null;
    const hit = cached[i];
    if (hit && hit !== "none") {
      try {
        order = JSON.parse(hit) as number[];
      } catch {
        order = null;
      }
    } else if (hit !== "none") {
      const timeline = await getMatchTimelineFromDb(match.metadata.matchId);
      order = timeline
        ? purchaseOrderFromTimeline(timeline, input.puuid, slotOrder)
        : null;
      if (order) {
        await redis.set(keys[i]!, JSON.stringify(order), "EX", ORDER_TTL_SECONDS);
      } else {
        await redis.set(keys[i]!, "none", "EX", NO_TIMELINE_TTL_SECONDS);
      }
    }

    if (order) timed += 1;
    games.push({
      order: order ?? slotOrder,
      win: me.win,
      enemyLanerId: enemyLaner(match, input.puuid),
      timed: Boolean(order),
    });
  }
  return { games, timed };
}
