import type { LiveClientEvent, LiveClientSnapshot } from "@/lib/live/clientData";

/** Reação temporária do mascote a um evento da partida. */
export type MascotReaction = {
  kind: "win" | "lose" | "multikill" | "ace" | "kill" | "assist" | "death";
  anim: string;
  ms: number;
  priority: number;
};

const REACTIONS: Record<MascotReaction["kind"], Omit<MascotReaction, "kind">> = {
  win: { anim: "DanceLoop", ms: 30_000, priority: 6 },
  multikill: { anim: "DanceLoop", ms: 9_000, priority: 5 },
  ace: { anim: "Taunt", ms: 6_000, priority: 4 },
  kill: { anim: "Taunt", ms: 5_000, priority: 3 },
  lose: { anim: "Idle2_Base", ms: 15_000, priority: 2 },
  // Ornn volta para a forja enquanto você renasce.
  death: { anim: "Forge", ms: 8_000, priority: 2 },
  assist: { anim: "Laugh", ms: 4_000, priority: 1 },
};

/** Nomes com que o jogador ativo pode aparecer nos eventos. */
export function myEventNames(snapshot: LiveClientSnapshot | null): Set<string> {
  const out = new Set<string>();
  const add = (n: string | undefined) => {
    const v = n?.trim();
    if (!v) return;
    out.add(v);
    out.add(v.split("#")[0]);
  };
  add(snapshot?.me?.riotId);
  for (const p of snapshot?.players ?? []) {
    if (!p.isMe) continue;
    add(p.riotId);
    add(p.summonerName);
  }
  return out;
}

/** Chave estável: o EventID recomeça a cada partida, o tempo não. */
export function eventKey(e: LiveClientEvent): string {
  return `${e.EventID ?? "?"}:${e.EventName}:${Math.round(e.EventTime ?? 0)}`;
}

function classify(
  e: LiveClientEvent,
  me: Set<string>,
  myTeam: string | null,
): MascotReaction["kind"] | null {
  switch (e.EventName) {
    case "GameEnd":
      return e.Result === "Win" ? "win" : e.Result === "Lose" ? "lose" : null;
    case "Multikill":
      return e.KillerName && me.has(e.KillerName) && (e.KillStreak ?? 0) >= 2
        ? "multikill"
        : null;
    case "Ace":
      return myTeam && e.AcingTeam === myTeam ? "ace" : null;
    case "ChampionKill":
      if (e.KillerName && me.has(e.KillerName)) return "kill";
      if (e.VictimName && me.has(e.VictimName)) return "death";
      if (e.Assisters?.some((a) => me.has(a))) return "assist";
      return null;
    default:
      return null;
  }
}

/** A reação de maior prioridade entre os eventos novos (ou nenhuma). */
export function reactionFor(
  events: LiveClientEvent[],
  me: Set<string>,
  myTeam: string | null,
): MascotReaction | null {
  let best: MascotReaction | null = null;
  for (const e of events) {
    const kind = classify(e, me, myTeam);
    if (!kind) continue;
    const r = { kind, ...REACTIONS[kind] };
    if (!best || r.priority > best.priority) best = r;
  }
  return best;
}
