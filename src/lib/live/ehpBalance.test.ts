import { describe, expect, it } from "vitest";
import {
  evaluateEhpBalance,
  inferDamageAxisFromItemTags,
  magicThreshold,
  physicalThreshold,
} from "./ehpBalance";

describe("ehpBalance thresholds", () => {
  it("physical: HP above line prefers armor", () => {
    const armor = 50;
    const threshold = physicalThreshold(armor);
    expect(threshold).toBe(7.5 * 150);
    const r = evaluateEhpBalance({
      maxHealth: threshold + 10,
      armor,
      magicResist: 40,
      axis: "physical",
    });
    expect(r?.prefer).toBe("armor");
    expect(r?.promoteTag).toBe("Armor");
  });

  it("physical: HP below line prefers health", () => {
    const armor = 80;
    const threshold = physicalThreshold(armor);
    const r = evaluateEhpBalance({
      maxHealth: threshold - 50,
      armor,
      magicResist: 40,
      axis: "physical",
    });
    expect(r?.prefer).toBe("health");
    expect(r?.promoteTag).toBe("Health");
  });

  it("magic uses 6.75 slope", () => {
    expect(magicThreshold(40)).toBe(6.75 * 140);
    const r = evaluateEhpBalance({
      maxHealth: magicThreshold(40) + 1,
      armor: 50,
      magicResist: 40,
      axis: "magic",
    });
    expect(r?.prefer).toBe("mr");
  });

  it("mixed prefers health", () => {
    const r = evaluateEhpBalance({
      maxHealth: 2000,
      armor: 100,
      magicResist: 80,
      axis: "mixed",
    });
    expect(r?.prefer).toBe("health");
  });
});

describe("inferDamageAxisFromItemTags", () => {
  it("detects AD / AP / mixed", () => {
    expect(inferDamageAxisFromItemTags(["Damage", "CriticalStrike"])).toBe(
      "physical",
    );
    expect(inferDamageAxisFromItemTags(["SpellDamage"])).toBe("magic");
    expect(
      inferDamageAxisFromItemTags(["Damage", "SpellDamage"]),
    ).toBe("mixed");
    expect(inferDamageAxisFromItemTags([])).toBe("mixed");
  });
});
