import { describe, expect, it } from "vitest";
import type { LiveClientEvent, LiveClientSnapshot } from "./clientData";
import { eventKey, myEventNames, reactionFor } from "./mascotReact";

const me = new Set(["Persua", "Persua#BR1"]);
const kill = (KillerName: string, VictimName: string, Assisters: string[] = []): LiveClientEvent => ({
  EventName: "ChampionKill",
  KillerName,
  VictimName,
  Assisters,
});

describe("reactionFor", () => {
  it("abate, morte e assistência", () => {
    expect(reactionFor([kill("Persua", "X")], me, "ORDER")?.kind).toBe("kill");
    expect(reactionFor([kill("X", "Persua")], me, "ORDER")?.kind).toBe("death");
    expect(reactionFor([kill("X", "Y", ["Persua"])], me, "ORDER")?.kind).toBe("assist");
    expect(reactionFor([kill("X", "Y")], me, "ORDER")).toBeNull();
  });

  it("multikill vence o abate no mesmo lote", () => {
    const r = reactionFor(
      [kill("Persua", "X"), { EventName: "Multikill", KillerName: "Persua", KillStreak: 3 }],
      me,
      "ORDER",
    );
    expect(r).toMatchObject({ kind: "multikill", anim: "DanceLoop" });
  });

  it("ace só do seu time; vitória e derrota", () => {
    expect(reactionFor([{ EventName: "Ace", AcingTeam: "CHAOS" }], me, "ORDER")).toBeNull();
    expect(reactionFor([{ EventName: "Ace", AcingTeam: "ORDER" }], me, "ORDER")?.kind).toBe("ace");
    expect(reactionFor([{ EventName: "GameEnd", Result: "Win" }], me, null)?.kind).toBe("win");
    expect(reactionFor([{ EventName: "GameEnd", Result: "Lose" }], me, null)?.kind).toBe("lose");
  });
});

describe("myEventNames", () => {
  it("inclui o nome sem a tag", () => {
    const snap = {
      me: { riotId: "Persua#BR1" },
      players: [{ isMe: true, riotId: "Persua#BR1", summonerName: "Persua" }],
    } as unknown as LiveClientSnapshot;
    expect(myEventNames(snap)).toEqual(new Set(["Persua#BR1", "Persua"]));
  });
});

describe("eventKey", () => {
  it("mesmo ID em outra partida é outro evento", () => {
    const a = eventKey({ EventID: 3, EventName: "ChampionKill", EventTime: 300 });
    const b = eventKey({ EventID: 3, EventName: "ChampionKill", EventTime: 812 });
    expect(a).not.toBe(b);
  });
});
