import type { MatchTimelineDto } from "@/lib/riot/types";

/** Uma partida sua: itens fechados na ordem de compra. */
export type ItemGame = {
  /** Lendários + bota tier 2, na ordem da 1ª compra (ou dos slots, sem timeline). */
  order: number[];
  win: boolean;
  /** Laner inimigo da mesma rota, se identificado. */
  enemyLanerId: number | null;
  /** Ordem veio da timeline (true) ou dos slots finais (false). */
  timed: boolean;
};

export type PathStep = {
  itemId: number;
  /** Fração das partidas em que o item foi fechado. */
  pickRate: number;
  /** Posição média (0 = 1º item fechado). */
  avgPosition: number;
  games: number;
};

export type NextItemPick = {
  itemId: number;
  /** Partidas que sustentam a escolha (mesmos itens já fechados). */
  support: number;
  /** Partidas comparáveis consideradas. */
  pool: number;
  /** "history" = condicional ao que você já tem; "path" = ordem típica. */
  basis: "history" | "path";
};

/** Mínimo de partidas para o histórico virar candidato de build no Coach. */
export const MIN_HISTORY_GAMES = 3;

/**
 * Candidato de build a partir do histórico: itens do caminho típico, com o
 * próximo condicional encaixado logo após o que você já tem.
 */
export function historyBuild(
  games: ItemGame[],
  ownedIds: Iterable<number>,
): { items: number[]; games: number; wins: number; next: NextItemPick | null } | null {
  if (games.length < MIN_HISTORY_GAMES) return null;
  const owned = new Set(ownedIds);
  const path = typicalPath(games).map((s) => s.itemId);
  if (path.length === 0) return null;
  const next = nextItemFromHistory(games, owned);
  const have = path.filter((id) => owned.has(id));
  const rest = path.filter((id) => !owned.has(id) && id !== next?.itemId);
  const items = [...have, ...(next ? [next.itemId] : []), ...rest].slice(0, MAX_PATH_ITEMS + 1);
  return {
    items,
    games: games.length,
    wins: games.filter((g) => g.win).length,
    next,
  };
}

/** Abaixo disso a escolha condicional é ruído — cai na ordem típica. */
export const MIN_CONDITIONAL_POOL = 5;
const MIN_PATH_PICK_RATE = 0.25;
const MAX_PATH_ITEMS = 6;

/**
 * Ordem da 1ª compra de cada item final. Itens sem evento de compra (ex.:
 * upgrade automático) entram no fim, na ordem dos slots.
 */
export function purchaseOrderFromTimeline(
  timeline: MatchTimelineDto,
  puuid: string,
  finalItems: number[],
): number[] | null {
  const participantId =
    timeline.info.participants?.find((p) => p.puuid === puuid)?.participantId ??
    (() => {
      const idx = timeline.metadata.participants?.indexOf(puuid) ?? -1;
      return idx >= 0 ? idx + 1 : null;
    })();
  if (participantId == null) return null;

  const wanted = new Set(finalItems);
  const firstAt = new Map<number, number>();
  for (const frame of timeline.info.frames) {
    for (const e of frame.events ?? []) {
      if (e.type !== "ITEM_PURCHASED" || e.participantId !== participantId) continue;
      const id = e.itemId ?? 0;
      if (wanted.has(id) && !firstAt.has(id)) firstAt.set(id, e.timestamp);
    }
  }
  const timed = finalItems
    .filter((id) => firstAt.has(id))
    .sort((a, b) => firstAt.get(a)! - firstAt.get(b)!);
  const untimed = finalItems.filter((id) => !firstAt.has(id));
  return [...timed, ...untimed];
}

/** Itens que você costuma fechar, na posição média em que fecha. */
export function typicalPath(games: ItemGame[]): PathStep[] {
  if (games.length === 0) return [];
  const acc = new Map<number, { games: number; posSum: number }>();
  for (const g of games) {
    g.order.forEach((id, pos) => {
      const a = acc.get(id) ?? { games: 0, posSum: 0 };
      a.games += 1;
      a.posSum += pos;
      acc.set(id, a);
    });
  }
  return [...acc.entries()]
    .map(([itemId, a]) => ({
      itemId,
      games: a.games,
      pickRate: a.games / games.length,
      avgPosition: a.posSum / a.games,
    }))
    .filter((s) => s.pickRate >= MIN_PATH_PICK_RATE)
    .sort((a, b) => a.avgPosition - b.avgPosition)
    .slice(0, MAX_PATH_ITEMS);
}

/**
 * Próximo item dado o que você já fechou: entre as suas partidas que passaram
 * pelos mesmos itens, qual foi o seguinte mais comum. Sem amostra, segue a
 * ordem típica.
 */
export function nextItemFromHistory(
  games: ItemGame[],
  ownedIds: Iterable<number>,
): NextItemPick | null {
  const owned = new Set(ownedIds);
  const path = typicalPath(games);

  // Partidas comparáveis: contêm todos os itens já fechados que são da sua
  // rotina (itens fora do caminho típico não restringem).
  const relevantOwned = [...owned].filter((id) =>
    games.some((g) => g.order.includes(id)),
  );
  const pool = games.filter((g) => relevantOwned.every((id) => g.order.includes(id)));

  if (pool.length >= MIN_CONDITIONAL_POOL) {
    const counts = new Map<number, number>();
    for (const g of pool) {
      const next = g.order.find((id) => !owned.has(id));
      if (next != null) counts.set(next, (counts.get(next) ?? 0) + 1);
    }
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best) {
      return { itemId: best[0], support: best[1], pool: pool.length, basis: "history" };
    }
  }

  const step = path.find((s) => !owned.has(s.itemId));
  if (!step) return null;
  return { itemId: step.itemId, support: step.games, pool: games.length, basis: "path" };
}
