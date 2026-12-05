import type { ItemCatalogEntry } from "@/lib/ddragon";
import { winRate } from "@/lib/stats/wilson";

export type PersonalItemRow = {
  /** item0..item5 com 0 nos slots vazios (posição preservada). */
  items: number[];
  win: boolean;
  role: string;
};

export type PersonalItemStat = {
  itemId: number;
  games: number;
  wins: number;
  /** Fração das partidas com build formada em que o item foi fechado. */
  pickRate: number;
  /** null quando a amostra é pequena demais para WR significar algo. */
  wr: number | null;
  /** Slot médio (0–5) — proxy de ordem de compra: item novo cai no 1º slot livre. */
  avgSlot: number;
  kind: "legendary" | "boots";
};

export type PersonalItemsSummary = {
  totalGames: number;
  /** Partidas com ≥2 lendários fechados (descarta remake/surrender cedo). */
  formedGames: number;
  role: string | null;
  items: PersonalItemStat[];
  /** Bota + lendários mais frequentes, na ordem média de compra. */
  typical: number[];
  notes: string[];
};

export const MIN_ITEM_GAMES_FOR_WR = 8;
const MIN_PICK_RATE_TYPICAL = 0.2;
const MIN_BOOTS_RATE = 0.3;
const MIN_FORMED_GAMES = 3;

export type ItemAccumulator = Map<
  number,
  { games: number; wins: number; slotSum: number }
>;

/**
 * Lendários + botas fechados (únicos, com slot), ou `null` se a partida não
 * tem build formada (<2 lendários — remake/surrender cedo).
 */
export function finishedItems(
  items: number[],
  catalog: Map<number, ItemCatalogEntry>,
): { id: number; slot: number }[] | null {
  const out: { id: number; slot: number }[] = [];
  const seen = new Set<number>();
  let legendaries = 0;
  items.forEach((id, slot) => {
    if (!id || seen.has(id)) return;
    const rank = catalog.get(id)?.rank;
    if (rank !== "legendary" && rank !== "boots") return;
    seen.add(id);
    if (rank === "legendary") legendaries += 1;
    out.push({ id, slot });
  });
  return legendaries >= 2 ? out : null;
}

export function summarizeItemCounts(
  acc: ItemAccumulator,
  formedGames: number,
  catalog: Map<number, ItemCatalogEntry>,
  opts: { minFormedGames: number; minWrGames: number },
): { items: PersonalItemStat[]; typical: number[] } {
  const items: PersonalItemStat[] = [...acc.entries()]
    .filter(([id, a]) => a.games > 0 && catalog.has(id))
    .map(([itemId, a]) => ({
      itemId,
      games: a.games,
      wins: a.wins,
      pickRate: formedGames > 0 ? a.games / formedGames : 0,
      wr: a.games >= opts.minWrGames ? winRate(a.wins, a.games) : null,
      avgSlot: a.slotSum / a.games,
      kind: (catalog.get(itemId)?.rank === "boots"
        ? "boots"
        : "legendary") as PersonalItemStat["kind"],
    }))
    .sort((a, b) => b.games - a.games || a.avgSlot - b.avgSlot);

  let typical: number[] = [];
  if (formedGames >= opts.minFormedGames) {
    const boots = items.find(
      (i) => i.kind === "boots" && i.pickRate >= MIN_BOOTS_RATE,
    );
    const legendaries = items
      .filter((i) => i.kind === "legendary" && i.pickRate >= MIN_PICK_RATE_TYPICAL)
      .slice(0, 5);
    typical = [...(boots ? [boots] : []), ...legendaries]
      .sort((a, b) => a.avgSlot - b.avgSlot)
      .map((i) => i.itemId);
  }
  return { items, typical };
}

export function summarizePersonalItems(
  rows: PersonalItemRow[],
  catalog: Map<number, ItemCatalogEntry>,
): PersonalItemsSummary {
  const notes: string[] = [];
  const roleCount = new Map<string, number>();
  for (const r of rows) roleCount.set(r.role, (roleCount.get(r.role) ?? 0) + 1);
  const [topRole, topRoleGames] =
    [...roleCount.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];

  // Build muda com a rota; com role dominante, filtra para não misturar jungle e top.
  let scoped = rows;
  let role: string | null = null;
  if (topRole && topRole !== "UNKNOWN" && topRoleGames >= rows.length * 0.6) {
    role = topRole;
    if (topRoleGames < rows.length) {
      scoped = rows.filter((r) => r.role === topRole);
      notes.push(
        `Só partidas de ${topRole.toLowerCase()} (${topRoleGames}/${rows.length}).`,
      );
    }
  }

  const acc: ItemAccumulator = new Map();
  let formedGames = 0;

  for (const row of scoped) {
    const finished = finishedItems(row.items, catalog);
    if (!finished) continue;
    formedGames += 1;
    for (const f of finished) {
      const a = acc.get(f.id) ?? { games: 0, wins: 0, slotSum: 0 };
      a.games += 1;
      if (row.win) a.wins += 1;
      a.slotSum += f.slot;
      acc.set(f.id, a);
    }
  }

  const { items, typical } = summarizeItemCounts(acc, formedGames, catalog, {
    minFormedGames: MIN_FORMED_GAMES,
    minWrGames: MIN_ITEM_GAMES_FOR_WR,
  });
  if (formedGames < MIN_FORMED_GAMES) {
    notes.push(
      `Só ${formedGames} partida(s) com build formada — pouco para dizer qual é a sua build.`,
    );
  }

  if (formedGames >= MIN_FORMED_GAMES) {
    notes.push(
      "WR por item é viesada: itens de fim de build só aparecem em jogos longos.",
    );
  }

  return {
    totalGames: rows.length,
    formedGames,
    role,
    items,
    typical,
    notes,
  };
}
