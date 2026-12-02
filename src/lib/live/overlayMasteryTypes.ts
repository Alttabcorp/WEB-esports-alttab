export type OverlayMasteryPayload = {
  championId: number;
  championName: string;
  championKey: string;
  level: number;
  points: number;
  pointsSinceLastLevel: number;
  pointsUntilNextLevel: number;
  tokensEarned: number;
  chestGranted: boolean;
  /** Nunca jogou / sem entry na Riot. */
  empty: boolean;
  /** Como o champ foi escolhido. */
  mode: "live" | "manual";
  phase?: string | null;
  bridgeOnline?: boolean;
};

/** Resposta quando modo live ainda não tem pick. */
export type OverlayMasteryWaiting = {
  waiting: true;
  phase: string | null;
  bridgeOnline: boolean;
  error?: undefined;
};
