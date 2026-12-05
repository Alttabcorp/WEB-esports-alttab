import { getRedis } from "@/lib/cache/redis";
import type { AdviceGame } from "@/lib/live/itemAdviceStats";

const KEY_TTL_S = 365 * 24 * 60 * 60;
/** Tolerância para reconhecer a mesma partida entre registros. */
const SAME_GAME_MS = 3 * 60_000;

function key(puuid: string) {
  return `itemadvice:v1:${puuid}`;
}

export async function recordAdviceEvent(input: {
  puuid: string;
  championId: number;
  gameTime: number;
  rec: number | null;
  bought: number;
  now?: number;
}): Promise<void> {
  const redis = getRedis();
  const now = input.now ?? Date.now();
  const startedAt = now - Math.max(0, input.gameTime) * 1000;
  const all = await redis.hgetall(key(input.puuid));
  let field: string | null = null;
  let game: AdviceGame | null = null;
  for (const [f, raw] of Object.entries(all)) {
    const g = JSON.parse(raw) as AdviceGame;
    if (g.championId === input.championId && Math.abs(g.startedAt - startedAt) < SAME_GAME_MS) {
      field = f;
      game = g;
      break;
    }
  }
  if (!game) {
    game = { championId: input.championId, startedAt, events: [] };
    field = `${input.championId}:${startedAt}`;
  }
  if (game.events.some((e) => e.bought === input.bought)) return;
  game.events.push({ rec: input.rec, bought: input.bought, t: Math.round(input.gameTime) });
  await redis.hset(key(input.puuid), field!, JSON.stringify(game));
  await redis.expire(key(input.puuid), KEY_TTL_S);
}

export async function readAdviceGames(puuid: string): Promise<AdviceGame[]> {
  const all = await getRedis().hgetall(key(puuid));
  return Object.values(all).map((raw) => JSON.parse(raw) as AdviceGame);
}
