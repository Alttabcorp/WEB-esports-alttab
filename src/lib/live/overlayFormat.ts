import type { DayLpSummary } from "@/lib/stats/lpLedger";
import type { OverlayDayQueue, OverlayElo } from "./overlayTypes";

const TIER_PT: Record<string, string> = {
  IRON: "Ferro",
  BRONZE: "Bronze",
  SILVER: "Prata",
  GOLD: "Ouro",
  PLATINUM: "Platina",
  EMERALD: "Esmeralda",
  DIAMOND: "Diamante",
  MASTER: "Mestre",
  GRANDMASTER: "Grão-Mestre",
  CHALLENGER: "Desafiante",
};

const HIGH_ELO = new Set(["MASTER", "GRANDMASTER", "CHALLENGER"]);

/** Cor de acento por elo — legível no stream, sem “glow” exagerado. */
export function tierAccent(tier: string | null | undefined): string {
  switch ((tier ?? "").toUpperCase()) {
    case "IRON":
      return "#6b635c";
    case "BRONZE":
      return "#b87333";
    case "SILVER":
      return "#9aa8b8";
    case "GOLD":
      return "#d4a017";
    case "PLATINUM":
      return "#3eb8b0";
    case "EMERALD":
      return "#2db87a";
    case "DIAMOND":
      return "#5b9cf5";
    case "MASTER":
      return "#c45fd4";
    case "GRANDMASTER":
      return "#e85d4c";
    case "CHALLENGER":
      return "#f0c14a";
    default:
      return "#047a8a";
  }
}

export function formatEloLabel(elo: OverlayElo): string {
  if (!elo) return "Sem elo";
  const tier = elo.tier.toUpperCase();
  const name = TIER_PT[tier] ?? elo.tier;
  if (HIGH_ELO.has(tier)) return name;
  return `${name} ${elo.rank}`;
}

export function eloFromSummary(summary: DayLpSummary): OverlayElo {
  const c = summary.current;
  if (!c) return null;
  return { tier: c.tier, rank: c.rank, lp: c.lp };
}

export function queueFromSummary(summary: DayLpSummary): OverlayDayQueue {
  return {
    wins: summary.winsToday,
    losses: summary.lossesToday,
    games: summary.gamesToday,
    lpDelta: summary.lpDelta,
    snapshotStale: summary.snapshotStale,
    elo: eloFromSummary(summary),
  };
}
