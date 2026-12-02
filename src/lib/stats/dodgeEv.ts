import type { DraftRecommendation } from "@/lib/stats/draft";
import type { LobbyThreat } from "@/lib/live/lobbyScout";

export type DodgeAdvice = {
  shouldConsiderDodge: boolean;
  /** EV relativo negativo (quanto pior vs média do top pick). */
  evGap: number;
  verb: string;
  detail: string;
};

/**
 * Conselho leve de dodge: só quando o melhor pick disponível está
 * muito abaixo do baseline (baixa confiança + WR fraco / razões ruins).
 * Lobby hostil (elo) reforça o warn — nunca executa dodge.
 */
export function evaluateDodgeAdvice(
  recommendations: DraftRecommendation[],
  lobbyThreat?: LobbyThreat | null,
): DodgeAdvice | null {
  const top = recommendations[0];
  if (!top) {
    if (lobbyThreat && lobbyThreat.threatLevel === "danger") {
      return {
        shouldConsiderDodge: true,
        evGap: 3,
        verb: "Lobby hostil — considere dodge",
        detail: lobbyThreat.summary,
      };
    }
    return null;
  }

  const second = recommendations[1];
  const gap = second ? top.score - second.score : top.score;
  const weak =
    top.confidence === "low" ||
    (top.gamesInRole < 5 && top.wrInRole < 0.48) ||
    top.wrInRole <= 0.42;

  let evGap = Math.round((0.5 - top.wrInRole) * 18 * 10) / 10;
  if (lobbyThreat?.threatLevel === "danger") evGap += 2;
  else if (lobbyThreat?.threatLevel === "caution") evGap += 0.8;

  const lobbyNote = lobbyThreat?.summary
    ? ` ${lobbyThreat.summary}`
    : "";

  if (
    lobbyThreat?.threatLevel === "danger" &&
    (weak || top.wrInRole < 0.5)
  ) {
    return {
      shouldConsiderDodge: true,
      evGap,
      verb: "Dodge com alto EV",
      detail: `Lobby + pick fraco (~${Math.round(top.wrInRole * 100)}% WR).${lobbyNote}`,
    };
  }

  if (!weak || evGap < 2) {
    return {
      shouldConsiderDodge: false,
      evGap: Math.max(0, evGap),
      verb:
        lobbyThreat?.threatLevel === "caution"
          ? "Board jogável — lobby acima"
          : "Board jogável",
      detail:
        `${top.championId ? "Melhor pick" : "Pick"} com EV aceitável — não dodge.` +
        lobbyNote,
    };
  }

  if (gap < 0.05 && second) {
    return {
      shouldConsiderDodge: true,
      evGap,
      verb: "Considere dodge",
      detail: `Top picks fracos (~${Math.round(top.wrInRole * 100)}% WR na lane). Gap EV ≈ −${evGap} LP vs média.${lobbyNote}`,
    };
  }

  if (top.wrInRole <= 0.4 && top.gamesInRole >= 5) {
    return {
      shouldConsiderDodge: true,
      evGap,
      verb: "Dodge com alto EV",
      detail: `Melhor opção histórica ruim (${Math.round(top.wrInRole * 100)}% WR). Proteger PDL pode valer o LP do dodge.${lobbyNote}`,
    };
  }

  return {
    shouldConsiderDodge: false,
    evGap: Math.max(0, evGap),
    verb: "Board jogável",
    detail: "EV ainda aceitável — foque no melhor pick." + lobbyNote,
  };
}
