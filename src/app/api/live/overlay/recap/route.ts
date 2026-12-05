import { NextRequest, NextResponse } from "next/server";
import { getRedis } from "@/lib/cache/redis";
import { getChampionCatalog, getDdragonVersion } from "@/lib/ddragon";
import { findPlayerByPuuid, getAppProfile, listMatchHistory } from "@/lib/db/persist";
import { getLastSeenGame, getLiveClientSnapshot } from "@/lib/live/clientData";
import { buildRecap, matchesSeenGame, type OverlayRecap } from "@/lib/live/recap";
import { syncAfterGame } from "@/lib/live/sessionAdvice";
import { isPlatformRegion } from "@/lib/riot/regions";

/** Quanto tempo o resumo fica na tela depois do fim da partida. */
const HOLD_MS = 15 * 60_000;
/** Riot leva alguns minutos para indexar a partida: tenta de novo nesse ritmo. */
const SYNC_THROTTLE_S = 45;

export type OverlayRecapResponse = {
  recap: OverlayRecap | null;
  /** Partida acabou mas ainda não chegou da Riot. */
  pending: boolean;
};

const json = (body: OverlayRecapResponse) =>
  NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });

export async function GET(request: NextRequest) {
  try {
    const preview = request.nextUrl.searchParams.get("preview") === "1";
    const profile = await getAppProfile();
    if (!profile) return json({ recap: null, pending: false });
    const player = await findPlayerByPuuid(profile.puuid);
    if (!player) return json({ recap: null, pending: false });

    const last = preview ? null : await getLastSeenGame(profile.puuid);
    if (!preview) {
      if (!last || Date.now() - last.lastSeenAt > HOLD_MS) {
        return json({ recap: null, pending: false });
      }
      const snap = await getLiveClientSnapshot(profile.puuid);
      // Próxima partida (ou a mesma) em andamento: some da tela.
      if (snap && snap.phase !== "idle") return json({ recap: null, pending: false });
    }

    const rows = await listMatchHistory(player.id, profile.puuid, { count: 80, queue: "all" });
    const target = preview
      ? rows[0]
      : rows.find((r) => matchesSeenGame(r.gameCreation, last!.startedAt));

    if (!target) {
      if (!preview && isPlatformRegion(profile.platform)) {
        const lock = await getRedis().set(
          `lol:recapsync:${profile.puuid}`,
          "1",
          "EX",
          SYNC_THROTTLE_S,
          "NX",
        );
        if (lock) void syncAfterGame(profile.platform, profile.puuid, player.id).catch(() => {});
      }
      return json({ recap: null, pending: !preview });
    }

    const version = await getDdragonVersion();
    const champ = (await getChampionCatalog(version)).find((c) => c.id === target.championId);
    return json({
      recap: buildRecap(target, rows, {
        championKey: champ?.key ?? target.championName,
        championName: champ?.name ?? target.championName,
      }),
      pending: false,
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Falha ao montar resumo" }, { status: 500 });
  }
}
