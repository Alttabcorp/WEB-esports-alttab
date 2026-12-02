import type { QueueFilter } from "@/lib/riot/types";

export type OverlayElo = {
  tier: string;
  rank: string;
  lp: number;
} | null;

export type OverlayDayQueue = {
  wins: number;
  losses: number;
  games: number;
  lpDelta: number | null;
  snapshotStale: boolean;
  elo: OverlayElo;
};

export type OverlayDayPayload = {
  gameName: string;
  tagLine: string;
  queue: QueueFilter | string;
  active: OverlayDayQueue & { queueLabel: string };
  solo: OverlayDayQueue;
  flex: OverlayDayQueue;
};
