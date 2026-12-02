import { describe, expect, it } from "vitest";
import { parseMerakiChampion } from "./merakiAbilities";

describe("parseMerakiChampion", () => {
  it("extrai Q Yorick: base + 50% AD", () => {
    const parsed = parseMerakiChampion({
      id: 83,
      key: "Yorick",
      abilities: {
        Q: [
          {
            name: "Last Rites",
            maxrank: 5,
            effects: [
              {
                description: "bonus physical damage",
                leveling: [
                  {
                    attribute: "Bonus Physical Damage",
                    modifiers: [
                      {
                        values: [30, 55, 80, 105, 130],
                        units: ["", "", "", "", ""],
                      },
                      {
                        values: [50, 50, 50, 50, 50],
                        units: ["% AD", "% AD", "% AD", "% AD", "% AD"],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
        W: [{ name: "Dark Procession", maxrank: 5, effects: [] }],
      },
    });
    expect(parsed).not.toBeNull();
    const q = parsed!.skills.find((s) => s.slot === "Q");
    expect(q?.damaging).toBe(true);
    expect(q?.effects[0]?.baseByRank[0]).toBe(30);
    expect(q?.effects[0]?.ratioAd).toBeCloseTo(0.5);
    const w = parsed!.skills.find((s) => s.slot === "W");
    expect(w?.damaging).toBe(false);
  });
});
