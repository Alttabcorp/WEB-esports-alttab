/**
 * O que comprar agora rumo ao próximo item: percorre a receita (DDragon
 * `from`), desconta componentes do inventário e encaixa o que cabe no ouro.
 */

export type RecipeItem = { id: number; gold: number; from: number[] };

export type BuyPlan = {
  targetId: number;
  /** Ouro que falta para fechar o alvo, já descontando seus componentes. */
  remaining: number;
  closeNow: boolean;
  /** Componentes que cabem no ouro atual (vazio se fecha agora ou nada cabe). */
  buys: { itemId: number; cost: number }[];
};

type Node = { id: number; owned: boolean; cost: number; children: Node[] };

function buildTree(
  id: number,
  catalog: Map<number, RecipeItem>,
  pool: Map<number, number>,
  isRoot: boolean,
  depth: number,
): Node | null {
  const item = catalog.get(id);
  if (!item) return null;
  const have = pool.get(id) ?? 0;
  if (!isRoot && have > 0) {
    pool.set(id, have - 1);
    return { id, owned: true, cost: 0, children: [] };
  }
  const children =
    depth < 4
      ? item.from
          .map((c) => buildTree(c, catalog, pool, false, depth + 1))
          .filter((n): n is Node => n != null)
      : [];
  const childGold = children.reduce((s, n) => s + (catalog.get(n.id)?.gold ?? 0), 0);
  const combine = Math.max(0, item.gold - childGold);
  return {
    id,
    owned: false,
    cost: combine + children.reduce((s, n) => s + n.cost, 0),
    children,
  };
}

/** Componentes inteiros que cabem vêm antes de descer na receita dos outros. */
function fill(nodes: Node[], budget: number, out: BuyPlan["buys"]): number {
  const open = nodes.filter((n) => !n.owned && n.cost > 0).sort((a, b) => b.cost - a.cost);
  let left = budget;
  const pending: Node[] = [];
  for (const n of open) {
    if (n.cost <= left) {
      out.push({ itemId: n.id, cost: n.cost });
      left -= n.cost;
    } else {
      pending.push(n);
    }
  }
  for (const n of pending) left = fill(n.children, left, out);
  return left;
}

export function planPurchase(input: {
  targetId: number;
  catalog: Map<number, RecipeItem>;
  /** Itens do inventário, com repetição (dois Rubis contam duas vezes). */
  inventory: number[];
  gold: number;
}): BuyPlan | null {
  const pool = new Map<number, number>();
  for (const id of input.inventory) pool.set(id, (pool.get(id) ?? 0) + 1);
  const root = buildTree(input.targetId, input.catalog, pool, true, 0);
  if (!root) return null;
  const gold = Math.max(0, Math.floor(input.gold));
  if (root.cost <= gold) {
    return { targetId: input.targetId, remaining: root.cost, closeNow: true, buys: [] };
  }
  const buys: BuyPlan["buys"] = [];
  fill(root.children, gold, buys);
  return { targetId: input.targetId, remaining: root.cost, closeNow: false, buys };
}
