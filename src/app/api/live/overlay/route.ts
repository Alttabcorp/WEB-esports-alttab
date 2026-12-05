import { NextResponse } from "next/server";
import {
  findPlayerByPuuid,
  getAppProfile,
  getDayLpByQueue,
} from "@/lib/db/persist";
import { queueFromSummary } from "@/lib/live/overlayFormat";
import type { OverlayDayPayload } from "@/lib/live/overlayTypes";
import { QUEUE_LABEL } from "@/lib/stats/lpLedger";
import { isPlatformRegion } from "@/lib/riot/regions";
import type { QueueFilter } from "@/lib/riot/types";

/** Dados magros para Browser Source no OBS (poll). */
export async function GET() {
  try {
    const profile = await getAppProfile();
    if (!profile) {
      return NextResponse.json(
        { error: "Nenhum perfil configurado" },
        { status: 404 },
      );
    }

    const queue = profile.queue as QueueFilter;
    const player = await findPlayerByPuuid(profile.puuid);
    if (!player) {
      return NextResponse.json(
        { error: "Jogador não encontrado no banco — sync em Config" },
        { status: 404 },
      );
    }

    const day = await getDayLpByQueue(player.id, profile.puuid, {
      prefer: queue,
      livePlatform: isPlatformRegion(profile.platform)
        ? profile.platform
        : undefined,
    });

    const payload: OverlayDayPayload = {
      gameName: profile.gameName,
      tagLine: profile.tagLine,
      queue,
      active: {
        ...queueFromSummary(day.active),
        queueLabel: QUEUE_LABEL[day.active.queueType] ?? day.active.queueType,
      },
      solo: queueFromSummary(day.solo),
      flex: queueFromSummary(day.flex),
    };

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: "Falha ao carregar overlay" },
      { status: 500 },
    );
  }
}
