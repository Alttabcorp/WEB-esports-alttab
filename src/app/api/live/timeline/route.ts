import { NextRequest, NextResponse } from "next/server";
import { findPlayerByPuuid } from "@/lib/db/persist";
import {
  backfillRecentLossTimelines,
  ensureMatchTimeline,
  signalsForMatch,
} from "@/lib/live/matchTimeline";
import { RiotApiError } from "@/lib/riot/client";
import { isPlatformRegion } from "@/lib/riot/regions";
import { timelineSignalsToReasons } from "@/lib/stats/timelineSignals";

/**
 * Lazy timeline:
 * - ?matchId= → garante 1 partida
 * - ?backfill=1 → até 10 derrotas ranked sem timeline
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      region?: string;
      puuid?: string;
      matchId?: string;
      backfill?: boolean;
    };
    const region = body.region ?? "br1";
    const puuid = body.puuid ?? "";
    if (!isPlatformRegion(region)) {
      return NextResponse.json({ error: "Região inválida" }, { status: 400 });
    }
    if (!puuid) {
      return NextResponse.json({ error: "puuid obrigatório" }, { status: 400 });
    }

    if (body.backfill) {
      const player = await findPlayerByPuuid(puuid);
      if (!player) {
        return NextResponse.json({ error: "Player não encontrado" }, { status: 404 });
      }
      const result = await backfillRecentLossTimelines(
        region,
        player.id,
        puuid,
        10,
      );
      return NextResponse.json(result);
    }

    if (!body.matchId) {
      return NextResponse.json(
        { error: "matchId ou backfill obrigatório" },
        { status: 400 },
      );
    }

    const timeline = await ensureMatchTimeline(region, body.matchId);
    const signals = await signalsForMatch(region, body.matchId, puuid, {
      fetchIfMissing: false,
    });
    return NextResponse.json({
      ok: Boolean(timeline),
      signals,
      reasons: signals ? timelineSignalsToReasons(signals) : [],
    });
  } catch (error) {
    if (error instanceof RiotApiError) {
      const status = error.status === 429 ? 429 : 502;
      return NextResponse.json({ error: error.message }, { status });
    }
    console.error(error);
    return NextResponse.json(
      { error: "Falha ao buscar timeline" },
      { status: 500 },
    );
  }
}
