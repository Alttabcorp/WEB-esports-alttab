import type { MatchDto, MatchParticipant } from "@/lib/riot/types";

export type MatchChallengeMetrics = {
  matchId: string;
  championName: string;
  win: boolean;
  /** KP 0–100 (calculado por K+A / team kills, fallback challenges). */
  killParticipationPct: number | null;
  visionScore: number;
  visionScorePerMinute: number | null;
  damageToChamps: number;
  damagePerMinute: number | null;
  /** 0–100: sua fatia do dano do time a champs. */
  teamDamageSharePct: number | null;
  /** Ranking 1 = melhor visão no time (por visionScore). */
  visionRankOnTeam: number | null;
  teamSize: number;
  turretPlatesTaken: number | null;
  soloKills: number | null;
  controlWardsPlaced: number | null;
  /** true se challenges estava no payload. */
  hasChallenges: boolean;
};

export type MatchChallengeSignal = {
  id: string;
  severity: "warn" | "info" | "good";
  text: string;
};

function challengeNum(
  ch: MatchParticipant["challenges"],
  key: string,
): number | null {
  if (!ch) return null;
  const v = ch[key];
  if (v == null || !Number.isFinite(Number(v))) return null;
  return Number(v);
}

/** KP da Riot às vezes vem 0–1; normaliza para 0–100. */
function normalizePctFraction(v: number | null): number | null {
  if (v == null) return null;
  if (v >= 0 && v <= 1.0001) return Math.round(v * 100);
  return Math.round(v);
}

function teamOf(match: MatchDto, teamId: number): MatchParticipant[] {
  return match.info.participants.filter((p) => p.teamId === teamId);
}

/**
 * Extrai métricas factuais do Match-V5 já persistido (payload).
 * Sem novo request Riot.
 */
export function extractMatchChallengeMetrics(
  match: MatchDto,
  puuid: string,
): MatchChallengeMetrics | null {
  const me = match.info.participants.find((p) => p.puuid === puuid);
  if (!me) return null;

  const teammates = teamOf(match, me.teamId);
  const teamKills = teammates.reduce((s, p) => s + p.kills, 0);
  const kpFromKda =
    teamKills > 0
      ? Math.round(((me.kills + me.assists) / teamKills) * 100)
      : null;
  const kpFromCh = normalizePctFraction(
    challengeNum(me.challenges, "killParticipation"),
  );

  const teamDmg = teammates.reduce(
    (s, p) => s + (p.totalDamageDealtToChampions ?? 0),
    0,
  );
  const dmgShareFromTotal =
    teamDmg > 0
      ? Math.round((me.totalDamageDealtToChampions / teamDmg) * 100)
      : null;
  const dmgShareFromCh = normalizePctFraction(
    challengeNum(me.challenges, "teamDamagePercentage"),
  );

  const visionSorted = [...teammates].sort(
    (a, b) => (b.visionScore ?? 0) - (a.visionScore ?? 0),
  );
  const visionRank =
    visionSorted.length > 0
      ? visionSorted.findIndex((p) => p.puuid === puuid) + 1
      : null;

  const mins = Math.max(1, match.info.gameDuration / 60);
  const vspmCh = challengeNum(me.challenges, "visionScorePerMinute");
  const dpmCh = challengeNum(me.challenges, "damagePerMinute");

  return {
    matchId: match.metadata.matchId,
    championName: me.championName,
    win: me.win,
    killParticipationPct: kpFromKda ?? kpFromCh,
    visionScore: me.visionScore ?? 0,
    visionScorePerMinute:
      vspmCh ??
      (me.visionScore != null
        ? Math.round((me.visionScore / mins) * 10) / 10
        : null),
    damageToChamps: me.totalDamageDealtToChampions ?? 0,
    damagePerMinute:
      dpmCh ??
      Math.round((me.totalDamageDealtToChampions ?? 0) / mins),
    teamDamageSharePct: dmgShareFromTotal ?? dmgShareFromCh,
    visionRankOnTeam: visionRank,
    teamSize: teammates.length,
    turretPlatesTaken: challengeNum(me.challenges, "turretPlatesTaken"),
    soloKills: challengeNum(me.challenges, "soloKills"),
    controlWardsPlaced: challengeNum(me.challenges, "controlWardsPlaced"),
    hasChallenges: Boolean(me.challenges && Object.keys(me.challenges).length),
  };
}

/**
 * Sinais acionáveis para pós-jogo / SessionAdvice.
 * Silencia se amostra do time for incompleta.
 */
export function buildMatchChallengeSignals(
  metrics: MatchChallengeMetrics,
): MatchChallengeSignal[] {
  const out: MatchChallengeSignal[] = [];

  if (
    metrics.killParticipationPct != null &&
    metrics.killParticipationPct < 40 &&
    !metrics.win
  ) {
    out.push({
      id: "low-kp",
      severity: "warn",
      text: `KP baixo (${metrics.killParticipationPct}%) — pouca presença em fights.`,
    });
  } else if (
    metrics.killParticipationPct != null &&
    metrics.killParticipationPct >= 70 &&
    metrics.win
  ) {
    out.push({
      id: "high-kp",
      severity: "good",
      text: `KP alto (${metrics.killParticipationPct}%) — boa conversão em kills do time.`,
    });
  }

  if (
    metrics.visionRankOnTeam != null &&
    metrics.teamSize >= 4 &&
    metrics.visionRankOnTeam === metrics.teamSize &&
    !metrics.win
  ) {
    out.push({
      id: "worst-vision",
      severity: "warn",
      text: `Pior visão do time (${metrics.visionScore} score) — wards antes de force.`,
    });
  } else if (
    metrics.visionRankOnTeam === 1 &&
    metrics.visionScore >= 20
  ) {
    out.push({
      id: "best-vision",
      severity: "good",
      text: `Melhor visão do time (${metrics.visionScore}).`,
    });
  }

  if (
    metrics.teamDamageSharePct != null &&
    metrics.teamDamageSharePct < 15 &&
    !metrics.win
  ) {
    out.push({
      id: "low-dmg",
      severity: "warn",
      text: `Só ${metrics.teamDamageSharePct}% do dano do time — itemização/posicionamento.`,
    });
  }

  if (
    metrics.controlWardsPlaced != null &&
    metrics.controlWardsPlaced === 0 &&
    metrics.visionScore < 15 &&
    !metrics.win
  ) {
    out.push({
      id: "no-control-wards",
      severity: "info",
      text: "0 control wards — compre rosa no back.",
    });
  }

  if (
    metrics.turretPlatesTaken != null &&
    metrics.turretPlatesTaken >= 3 &&
    metrics.win
  ) {
    out.push({
      id: "plates",
      severity: "good",
      text: `${metrics.turretPlatesTaken} plates — boa pressão de torre.`,
    });
  }

  return out;
}

/** Uma linha curta para reasons[] do SessionAdvice. */
export function primaryChallengeReason(
  match: MatchDto,
  puuid: string,
): string | null {
  const metrics = extractMatchChallengeMetrics(match, puuid);
  if (!metrics) return null;
  const signals = buildMatchChallengeSignals(metrics);
  return signals[0]?.text ?? null;
}
