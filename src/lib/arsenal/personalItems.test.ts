import { describe, expect, it } from "vitest";
import { emptyFlatItemStats, type ItemCatalogEntry, type ItemRank } from "@/lib/ddragon";
import { summarizePersonalItems, type PersonalItemRow } from "./personalItems";

function entry(id: number, rank: ItemRank): ItemCatalogEntry {
  return {
    id,
    name: `item-${id}`,
    tags: [],
    gold: 3000,
    into: [],
    from: [],
    stats: emptyFlatItemStats(),
    description: "",
    rank,
    uniquePassives: [],
  };
}

const catalog = new Map(
  [
    entry(3006, "boots"),
    entry(3047, "boots"),
    entry(6610, "legendary"),
    entry(3071, "legendary"),
    entry(3053, "legendary"),
    entry(6333, "legendary"),
    entry(1036, "component"),
  ].map((e) => [e.id, e]),
);

function row(items: number[], win: boolean, role = "JUNGLE"): PersonalItemRow {
  return { items, win, role };
}

describe("summarizePersonalItems", () => {
  it("agrega por item (não por inventário exato) e ignora componentes", () => {
    const rows = [
      row([6610, 3006, 3071, 1036, 0, 0], true),
      row([6610, 3006, 3071, 3053, 0, 0], false),
      row([6610, 3047, 3053, 3071, 0, 0], true),
      row([6610, 3006, 6333, 0, 0, 0], true),
    ];
    const s = summarizePersonalItems(rows, catalog);
    expect(s.formedGames).toBe(4);
    const sundered = s.items.find((i) => i.itemId === 6610)!;
    expect(sundered.games).toBe(4);
    expect(sundered.pickRate).toBe(1);
    expect(s.items.some((i) => i.itemId === 1036)).toBe(false);
  });

  it("build típica ordena por slot médio (ordem de compra)", () => {
    const rows = Array.from({ length: 5 }, (_, i) =>
      row([6610, 3006, 3071, 3053, 0, 0], i % 2 === 0),
    );
    const s = summarizePersonalItems(rows, catalog);
    expect(s.typical).toEqual([6610, 3006, 3071, 3053]);
  });

  it("descarta partidas sem build formada e esconde WR com amostra pequena", () => {
    const rows = [
      row([6610, 0, 0, 0, 0, 0], false),
      row([6610, 3071, 0, 0, 0, 0], true),
    ];
    const s = summarizePersonalItems(rows, catalog);
    expect(s.formedGames).toBe(1);
    expect(s.typical).toEqual([]);
    expect(s.items[0]!.wr).toBeNull();
  });

  it("filtra pela rota dominante", () => {
    const rows = [
      ...Array.from({ length: 4 }, () => row([6610, 3006, 3071, 0, 0, 0], true)),
      row([6333, 3047, 3053, 0, 0, 0], false, "TOP"),
    ];
    const s = summarizePersonalItems(rows, catalog);
    expect(s.role).toBe("JUNGLE");
    expect(s.items.some((i) => i.itemId === 6333)).toBe(false);
  });
});
