import type {
  MatchDto,
  MatchTimelineDto,
  TimelineFrame,
} from "@/lib/riot/types";

export type TimelineSignals = {
  matchId: string;
  goldDiffAt10: number | null;
  goldDiffAt15: number | null;
  csAt10: number | null;
  deathsBefore10: number;
  firstTowerTeamId: number | null;
  /** true se nosso time pegou a 1ª torre. */
  firstTowerOurs: boolean | null;
  /** early_hole | late_throw | contested — só se derrota. */
  lossShape: "early_hole" | "late_throw" | "contested" | null;
};

function participantIdForPuuid(
  match: MatchDto,
  timeline: MatchTimelineDto,
  puuid: string,
): number | null {
  const fromInfo = timeline.info.participants?.find((p) => p.puuid === puuid);
  if (fromInfo?.participantId) return fromInfo.participantId;

  const idx = match.metadata.participants?.indexOf(puuid);
  if (idx != null && idx >= 0) return idx + 1;

  const order = match.info.participants.findIndex((p) => p.puuid === puuid);
  return order >= 0 ? order + 1 : null;
}

function frameNear(
  frames: TimelineFrame[],
  minute: number,
): TimelineFrame | null {
  const target = minute * 60_000;
  let best: TimelineFrame | null = null;
  let bestDist = Infinity;
  for (const f of frames) {
    const d = Math.abs(f.timestamp - target);
    if (d < bestDist) {
      bestDist = d;
      best = f;
    }
  }
  // Aceita até ±90s
  if (!best || bestDist > 90_000) return null;
  return best;
}

function teamGold(
  frame: TimelineFrame,
  participantIds: number[],
): number {
  let sum = 0;
  for (const id of participantIds) {
    const pf = frame.participantFrames?.[String(id)];
    sum += pf?.totalGold ?? 0;
  }
  return sum;
}

function teamParticipantIds(
  match: MatchDto,
  teamId: number,
): number[] {
  return match.info.participants
    .map((p, i) => (p.teamId === teamId ? i + 1 : -1))
    .filter((id) => id > 0);
}

/**
 * Sinais factuais da timeline. Sem inventar se frames faltarem.
 */
export function extractTimelineSignals(
  match: MatchDto,
  timeline: MatchTimelineDto,
  puuid: string,
): TimelineSignals | null {
  const me = match.info.participants.find((p) => p.puuid === puuid);
  if (!me) return null;

  const myId = participantIdForPuuid(match, timeline, puuid);
  if (myId == null) return null;

  const frames = timeline.info.frames ?? [];
  const allyIds = teamParticipantIds(match, me.teamId);
  const enemyIds = teamParticipantIds(
    match,
    me.teamId === 100 ? 200 : 100,
  );

  const at = (minute: number): number | null => {
    const f = frameNear(frames, minute);
    if (!f?.participantFrames) return null;
    return teamGold(f, allyIds) - teamGold(f, enemyIds);
  };

  const f10 = frameNear(frames, 10);
  const myFrame10 = f10?.participantFrames?.[String(myId)];
  const csAt10 =
    myFrame10 != null
      ? (myFrame10.minionsKilled ?? 0) +
        (myFrame10.jungleMinionsKilled ?? 0)
      : null;

  let deathsBefore10 = 0;
  let firstTowerTeamId: number | null = null;
  for (const frame of frames) {
    for (const ev of frame.events ?? []) {
      if (
        ev.type === "CHAMPION_KILL" &&
        ev.victimId === myId &&
        ev.timestamp < 600_000
      ) {
        deathsBefore10 += 1;
      }
      if (
        ev.type === "BUILDING_KILL" &&
        (ev.buildingType === "TOWER_BUILDING" ||
          ev.towerType != null) &&
        firstTowerTeamId == null &&
        ev.teamId != null
      ) {
        // teamId no BUILDING_KILL = time que PERDEU a torre
        firstTowerTeamId = ev.teamId === 100 ? 200 : 100;
      }
    }
  }

  const goldDiffAt10 = at(10);
  const goldDiffAt15 = at(15);

  let lossShape: TimelineSignals["lossShape"] = null;
  if (!me.win) {
    if (
      (goldDiffAt10 != null && goldDiffAt10 <= -2000) ||
      deathsBefore10 >= 3
    ) {
      lossShape = "early_hole";
    } else if (goldDiffAt15 != null && goldDiffAt15 >= 0) {
      lossShape = "late_throw";
    } else {
      lossShape = "contested";
    }
  }

  return {
    matchId: match.metadata.matchId,
    goldDiffAt10,
    goldDiffAt15,
    csAt10,
    deathsBefore10,
    firstTowerTeamId,
    firstTowerOurs:
      firstTowerTeamId != null ? firstTowerTeamId === me.teamId : null,
    lossShape,
  };
}

export function timelineSignalsToReasons(
  signals: TimelineSignals,
): string[] {
  const out: string[] = [];
  if (signals.goldDiffAt10 != null) {
    const g = Math.round(signals.goldDiffAt10);
    out.push(
      `Gold@10 (time): ${g >= 0 ? "+" : ""}${g}`,
    );
  }
  if (signals.csAt10 != null) {
    out.push(`CS@10: ${signals.csAt10}`);
  }
  if (signals.deathsBefore10 >= 2) {
    out.push(`${signals.deathsBefore10} mortes antes dos 10 min`);
  }
  if (signals.lossShape === "early_hole") {
    out.push("Derrota com buraco cedo — reset mental, não force revenge.");
  } else if (signals.lossShape === "late_throw") {
    out.push("Estava ok aos 15 — revise o late (objetivo/vision).");
  }
  if (signals.firstTowerOurs === true) {
    out.push("Primeira torre do seu time.");
  } else if (signals.firstTowerOurs === false) {
    out.push("Inimigos pegaram a primeira torre.");
  }
  return out;
}
