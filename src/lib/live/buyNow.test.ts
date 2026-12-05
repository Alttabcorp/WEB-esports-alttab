import { describe, expect, it } from "vitest";
import { planPurchase, type RecipeItem } from "./buyNow";

const RUBY = 1028; // 400
const GIANTS = 3044; // 1000 = Ruby + Long sword + 250... simplificado: Ruby + 600
const CLOTH = 1029; // 300
const BRAMBLE = 3076; // 800 = Cloth + 500
const LEGEND = 9000; // 3000 = Giants + Bramble + 1200

const catalog = new Map<number, RecipeItem>(
  [
    { id: RUBY, gold: 400, from: [] },
    { id: CLOTH, gold: 300, from: [] },
    { id: GIANTS, gold: 1000, from: [RUBY] },
    { id: BRAMBLE, gold: 800, from: [CLOTH] },
    { id: LEGEND, gold: 3000, from: [GIANTS, BRAMBLE] },
  ].map((i) => [i.id, i]),
);

describe("planPurchase", () => {
  it("desconta componentes do inventário no que falta", () => {
    const plan = planPurchase({ targetId: LEGEND, catalog, inventory: [GIANTS], gold: 0 });
    expect(plan?.remaining).toBe(2000);
    expect(plan?.closeNow).toBe(false);
  });

  it("fecha agora quando o ouro cobre o restante", () => {
    const plan = planPurchase({
      targetId: LEGEND,
      catalog,
      inventory: [GIANTS, BRAMBLE],
      gold: 1250,
    });
    expect(plan).toMatchObject({ remaining: 1200, closeNow: true, buys: [] });
  });

  it("compra o maior componente que cabe e desce na receita do resto", () => {
    const plan = planPurchase({ targetId: LEGEND, catalog, inventory: [], gold: 1400 });
    // Giants inteiro (1000) e, com 400, só o Cloth do Bramble.
    expect(plan?.buys).toEqual([
      { itemId: GIANTS, cost: 1000 },
      { itemId: CLOTH, cost: 300 },
    ]);
  });

  it("subcomponente já possuído barateia o componente", () => {
    const plan = planPurchase({ targetId: LEGEND, catalog, inventory: [RUBY], gold: 700 });
    expect(plan?.buys).toEqual([{ itemId: GIANTS, cost: 600 }]);
  });

  it("item repetido no inventário só cobre uma vez cada", () => {
    const twoRubies = new Map(catalog);
    twoRubies.set(LEGEND, { id: LEGEND, gold: 3000, from: [RUBY, RUBY] });
    const plan = planPurchase({
      targetId: LEGEND,
      catalog: twoRubies,
      inventory: [RUBY],
      gold: 0,
    });
    expect(plan?.remaining).toBe(2600);
  });
});
