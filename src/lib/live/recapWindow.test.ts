import { beforeEach, describe, expect, it, vi } from "vitest";
import { recapRemainingMs, recapSecsFromParam } from "./recapWindow";

describe("recapSecsFromParam", () => {
  it("usa 60 s sem parâmetro válido e limita os extremos", () => {
    expect(recapSecsFromParam(null)).toBe(60);
    expect(recapSecsFromParam("abc")).toBe(60);
    expect(recapSecsFromParam("2")).toBe(10);
    expect(recapSecsFromParam("5000")).toBe(900);
    expect(recapSecsFromParam("120")).toBe(120);
  });
});

describe("recapRemainingMs", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    });
  });

  it("conta a partir da primeira vez que o resumo apareceu", () => {
    expect(recapRemainingMs("BR1_1", 60, 1_000)).toBe(60_000);
    expect(recapRemainingMs("BR1_1", 60, 31_000)).toBe(30_000);
    expect(recapRemainingMs("BR1_1", 60, 61_000)).toBe(0);
    expect(recapRemainingMs("BR1_1", 60, 500_000)).toBe(0);
  });

  it("partida nova tem janela própria", () => {
    recapRemainingMs("BR1_1", 60, 1_000);
    expect(recapRemainingMs("BR1_2", 60, 200_000)).toBe(60_000);
  });
});
