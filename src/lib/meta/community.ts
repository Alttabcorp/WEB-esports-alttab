import { getRedis } from "@/lib/cache/redis";
import type { ItemCatalogEntry } from "@/lib/ddragon";
import {
  finishedItems,
  summarizeItemCounts,
  type ItemAccumulator,
  type PersonalItemStat,
} from "@/lib/arsenal/personalItems";
import type { MatchDto } from "@/lib/riot/types";

/**
 * Referência da comunidade: só contagens agregadas no Redis (campeão × rota ×
 * faixa de elo × patch). Partidas de terceiros não vão para o Postgres.
 */

const PREFIX = "comm:v1";
const TTL_SECONDS = 30 * 24 * 60 * 60;
const RANKED_QUEUES = new Set([420, 440]);
const ROLES = new Set(["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"]);

/** Abaixo disso não mostramos nada — pick rate de 8 jogos mente. */
export const MIN_COMMUNITY_GAMES = 20;
export const MIN_COMMUNITY_WR_GAMES = 50;

/** "HIGH" (Mestre+) ou o tier do jogador ("GOLD", "PLATINUM"…). */
export type CommunityBand = string;

export function bandForTier(tier: string | null | undefined): CommunityBand {
  const t = (tier ?? "").toUpperCase();
  if (["MASTER", "GRANDMASTER", "CHALLENGER"].includes(t)) return "HIGH";
  return t || "UNKNOWN";
}

export function patchOf(version: string | null | undefined): string | null {
  const m = /^(\d+)\.(\d+)/.exec(version ?? "");
  return m ? `${m[1]}.${m[2]}` : null;
}

export function previousPatch(patch: string): string | null {
  const [major, minor] = patch.split(".").map(Number);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || minor <= 1) {
    return null;
  }
  return `${major}.${minor - 1}`;
}

function champKey(
  platform: string,
  patch: string,
  band: CommunityBand,
  championId: number,
  role: string,
) {
  return `${PREFIX}:${platform}:${patch}:${band}:${championId}:${role}`;
}

function rolesKey(
  platform: string,
  patch: string,
  band: CommunityBand,
  championId: number,
) {
  return `${PREFIX}:${platform}:${patch}:${band}:${championId}:roles`;
}

/** Confronto (campeão × rota × laner inimigo) — sem faixa: amostra já é curta. */
function matchupKey(
  platform: string,
  patch: string,
  championId: number,
  role: string,
  enemyId: number,
) {
  return `${PREFIX}:mu:${platform}:${patch}:${championId}:${role}:${enemyId}`;
}

function matchupRolesKey(
  platform: string,
  patch: string,
  championId: number,
  enemyId: number,
) {
  return `${PREFIX}:mu:${platform}:${patch}:${championId}:roles:${enemyId}`;
}

export type IngestedParticipant = {
  puuid: string;
  championId: number;
};

/**
 * Soma uma partida ao agregado (idempotente por matchId).
 * Retorna os participantes contados — o coletor usa para achar mains.
 */
export async function ingestMatch(
  match: MatchDto,
  opts: {
    platform: string;
    band: CommunityBand;
    catalog: Map<number, ItemCatalogEntry>;
    excludePuuid?: string | null;
    /**
     * Só estes campeões ganham agregado por confronto — gravar todos os pares
     * de toda partida multiplicaria as chaves no Redis por ~10.
     */
    matchupChampionIds?: ReadonlySet<number>;
  },
): Promise<IngestedParticipant[] | null> {
  const info = match.info;
  if (!RANKED_QUEUES.has(info.queueId)) return null;
  const patch = patchOf(info.gameVersion);
  if (!patch) return null;

  const redis = getRedis();
  const fresh = await redis.set(
    `${PREFIX}:seen:${match.metadata.matchId}`,
    "1",
    "EX",
    TTL_SECONDS,
    "NX",
  );
  if (fresh !== "OK") return null;

  const pipe = redis.pipeline();
  const counted: IngestedParticipant[] = [];
  for (const p of info.participants) {
    if (opts.excludePuuid && p.puuid === opts.excludePuuid) continue;
    const role = p.teamPosition;
    if (!role || !ROLES.has(role)) continue;
    const finished = finishedItems(
      [p.item0, p.item1, p.item2, p.item3, p.item4, p.item5],
      opts.catalog,
    );
    if (!finished) continue;

    const key = champKey(opts.platform, patch, opts.band, p.championId, role);
    const rKey = rolesKey(opts.platform, patch, opts.band, p.championId);
    pipe.hincrby(key, "g", 1);
    if (p.win) pipe.hincrby(key, "w", 1);
    for (const f of finished) {
      pipe.hincrby(key, `i:${f.id}`, 1);
      pipe.hincrby(key, `s:${f.id}`, f.slot);
      if (p.win) pipe.hincrby(key, `iw:${f.id}`, 1);
    }
    pipe.expire(key, TTL_SECONDS);
    pipe.hincrby(rKey, role, 1);
    pipe.expire(rKey, TTL_SECONDS);

    const enemy = opts.matchupChampionIds?.has(p.championId)
      ? info.participants.find(
          (o) => o.teamPosition === role && o.teamId !== p.teamId,
        )
      : undefined;
    if (enemy) {
      const mKey = matchupKey(opts.platform, patch, p.championId, role, enemy.championId);
      const mrKey = matchupRolesKey(opts.platform, patch, p.championId, enemy.championId);
      pipe.hincrby(mKey, "g", 1);
      if (p.win) pipe.hincrby(mKey, "w", 1);
      for (const f of finished) {
        pipe.hincrby(mKey, `i:${f.id}`, 1);
        pipe.hincrby(mKey, `s:${f.id}`, f.slot);
        if (p.win) pipe.hincrby(mKey, `iw:${f.id}`, 1);
      }
      pipe.expire(mKey, TTL_SECONDS);
      pipe.hincrby(mrKey, role, 1);
      pipe.expire(mrKey, TTL_SECONDS);
    }
    counted.push({ puuid: p.puuid, championId: p.championId });
  }
  await pipe.exec();
  return counted;
}

export type CommunityItemsSummary = {
  band: CommunityBand;
  role: string | null;
  patches: string[];
  /** Partidas com build formada de outros jogadores neste campeão/rota. */
  formedGames: number;
  items: PersonalItemStat[];
  typical: number[];
  notes: string[];
};

function parseHash(
  raw: Record<string, string>,
  acc: ItemAccumulator,
): { games: number; wins: number } {
  let games = 0;
  let wins = 0;
  for (const [field, value] of Object.entries(raw)) {
    const n = Number(value) || 0;
    if (field === "g") games += n;
    else if (field === "w") wins += n;
    else {
      const [kind, idRaw] = field.split(":");
      const id = Number(idRaw);
      if (!Number.isFinite(id)) continue;
      const a = acc.get(id) ?? { games: 0, wins: 0, slotSum: 0 };
      if (kind === "i") a.games += n;
      else if (kind === "iw") a.wins += n;
      else if (kind === "s") a.slotSum += n;
      acc.set(id, a);
    }
  }
  return { games, wins };
}

export async function readCommunityItems(input: {
  platform: string;
  championId: number;
  band: CommunityBand;
  /** Rota do jogador neste campeão; cai na rota mais jogada se faltar amostra. */
  role: string | null;
  currentPatch: string;
  catalog: Map<number, ItemCatalogEntry>;
}): Promise<CommunityItemsSummary> {
  const redis = getRedis();
  const prev = previousPatch(input.currentPatch);
  const candidatePatches = [input.currentPatch, ...(prev ? [prev] : [])];

  const roleCounts = new Map<string, number>();
  for (const patch of candidatePatches) {
    const raw = await redis.hgetall(
      rolesKey(input.platform, patch, input.band, input.championId),
    );
    for (const [r, v] of Object.entries(raw)) {
      roleCounts.set(r, (roleCounts.get(r) ?? 0) + (Number(v) || 0));
    }
  }
  const topRole =
    [...roleCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const role =
    input.role && (roleCounts.get(input.role) ?? 0) >= MIN_COMMUNITY_GAMES
      ? input.role
      : topRole;

  const notes: string[] = [];
  const empty: CommunityItemsSummary = {
    band: input.band,
    role,
    patches: [],
    formedGames: 0,
    items: [],
    typical: [],
    notes,
  };
  if (!role) return empty;
  if (input.role && role !== input.role) {
    notes.push(
      `Pouca amostra de ${input.role.toLowerCase()}; mostrando ${role.toLowerCase()}.`,
    );
  }

  // Patch atual primeiro; só soma o anterior se faltar amostra.
  const acc: ItemAccumulator = new Map();
  let formedGames = 0;
  const patches: string[] = [];
  for (const patch of candidatePatches) {
    if (patches.length > 0 && formedGames >= MIN_COMMUNITY_GAMES) break;
    const raw = await redis.hgetall(
      champKey(input.platform, patch, input.band, input.championId, role),
    );
    const { games } = parseHash(raw, acc);
    if (games > 0) patches.push(patch);
    formedGames += games;
  }
  if (patches.length > 1) {
    notes.push(`Inclui o patch ${patches[1]} — amostra do atual ainda curta.`);
  }

  if (formedGames < MIN_COMMUNITY_GAMES) {
    notes.push(
      `${formedGames} jogo(s) coletado(s) — precisa de ${MIN_COMMUNITY_GAMES} para mostrar. O coletor continua juntando.`,
    );
    return { ...empty, patches, formedGames, notes };
  }

  const { items, typical } = summarizeItemCounts(acc, formedGames, input.catalog, {
    minFormedGames: MIN_COMMUNITY_GAMES,
    minWrGames: MIN_COMMUNITY_WR_GAMES,
  });
  return { band: input.band, role, patches, formedGames, items, typical, notes };
}

/**
 * Build da comunidade contra um laner específico. Soma todas as faixas e os
 * dois últimos patches — confronto é amostra curta por natureza.
 */
export async function readCommunityMatchup(input: {
  platform: string;
  championId: number;
  enemyId: number;
  role: string | null;
  currentPatch: string;
  catalog: Map<number, ItemCatalogEntry>;
}): Promise<CommunityItemsSummary> {
  const redis = getRedis();
  const prev = previousPatch(input.currentPatch);
  const patchesToRead = [input.currentPatch, ...(prev ? [prev] : [])];

  const roleCounts = new Map<string, number>();
  for (const patch of patchesToRead) {
    const raw = await redis.hgetall(
      matchupRolesKey(input.platform, patch, input.championId, input.enemyId),
    );
    for (const [r, v] of Object.entries(raw)) {
      roleCounts.set(r, (roleCounts.get(r) ?? 0) + (Number(v) || 0));
    }
  }
  const topRole =
    [...roleCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const role =
    input.role && (roleCounts.get(input.role) ?? 0) > 0 ? input.role : topRole;

  const notes: string[] = [];
  const base: CommunityItemsSummary = {
    band: "ALL",
    role,
    patches: [],
    formedGames: 0,
    items: [],
    typical: [],
    notes,
  };
  if (!role) {
    notes.push(
      "Nenhum jogo deste confronto coletado ainda. O coletor grava confrontos dos seus campeões daqui para frente.",
    );
    return base;
  }

  const acc: ItemAccumulator = new Map();
  let formedGames = 0;
  const patches: string[] = [];
  for (const patch of patchesToRead) {
    const raw = await redis.hgetall(
      matchupKey(input.platform, patch, input.championId, role, input.enemyId),
    );
    const { games } = parseHash(raw, acc);
    if (games > 0) patches.push(patch);
    formedGames += games;
  }

  if (formedGames < MIN_COMMUNITY_GAMES) {
    notes.push(
      `${formedGames} jogo(s) deste confronto — precisa de ${MIN_COMMUNITY_GAMES} para mostrar.`,
    );
    return { ...base, patches, formedGames, notes };
  }

  const { items, typical } = summarizeItemCounts(acc, formedGames, input.catalog, {
    minFormedGames: MIN_COMMUNITY_GAMES,
    minWrGames: MIN_COMMUNITY_WR_GAMES,
  });
  return { ...base, patches, formedGames, items, typical, notes };
}
