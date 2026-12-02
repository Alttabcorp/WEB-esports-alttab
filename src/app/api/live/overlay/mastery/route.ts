import { NextResponse } from "next/server";
import { getAppProfile } from "@/lib/db/persist";
import {
  getChampionCatalog,
  getChampionIdToKey,
  getDdragonVersion,
} from "@/lib/ddragon";
import type {
  OverlayMasteryPayload,
  OverlayMasteryWaiting,
} from "@/lib/live/overlayMasteryTypes";
import { resolveLiveChampionId } from "@/lib/live/resolveLiveChampion";
import { getRiotClient, RiotApiError } from "@/lib/riot/client";
import {
  isPlatformRegion,
  type PlatformRegion,
} from "@/lib/riot/regions";
import { redisGetJson, redisSetJson } from "@/lib/cache/redis";

const CACHE_TTL = 120;

function masteryCacheKey(puuid: string, championId: number) {
  return `overlay:mastery:${puuid}:${championId}`;
}

async function buildMasteryPayload(input: {
  platform: PlatformRegion;
  puuid: string;
  championId: number;
  mode: "live" | "manual";
  phase?: string | null;
  bridgeOnline?: boolean;
}): Promise<OverlayMasteryPayload> {
  const { platform, puuid, championId, mode, phase, bridgeOnline } = input;

  const cacheKey = masteryCacheKey(puuid, championId);
  const cached = await redisGetJson<OverlayMasteryPayload>(cacheKey);
  if (cached) {
    return {
      ...cached,
      mode,
      phase: phase ?? null,
      bridgeOnline: bridgeOnline ?? cached.bridgeOnline,
    };
  }

  const ddragonVersion = await getDdragonVersion();
  const [idToKey, catalog] = await Promise.all([
    getChampionIdToKey(ddragonVersion),
    getChampionCatalog(ddragonVersion),
  ]);
  const championKey = idToKey[championId] ?? String(championId);
  const championName =
    catalog.find((c) => c.id === championId)?.name ?? championKey;

  let payload: OverlayMasteryPayload;

  try {
    const client = getRiotClient();
    const mastery = await client.getChampionMasteryByPuuid(
      platform,
      puuid,
      championId,
    );
    payload = {
      championId,
      championName,
      championKey,
      level: mastery.championLevel,
      points: mastery.championPoints,
      pointsSinceLastLevel: mastery.championPointsSinceLastLevel,
      pointsUntilNextLevel: mastery.championPointsUntilNextLevel,
      tokensEarned: mastery.tokensEarned ?? 0,
      chestGranted: Boolean(mastery.chestGranted),
      empty: false,
      mode,
      phase: phase ?? null,
      bridgeOnline,
    };
  } catch (error) {
    if (
      error instanceof RiotApiError &&
      (error.status === 404 || error.status === 204)
    ) {
      payload = {
        championId,
        championName,
        championKey,
        level: 0,
        points: 0,
        pointsSinceLastLevel: 0,
        pointsUntilNextLevel: 0,
        tokensEarned: 0,
        chestGranted: false,
        empty: true,
        mode,
        phase: phase ?? null,
        bridgeOnline,
      };
    } else {
      throw error;
    }
  }

  await redisSetJson(cacheKey, payload, CACHE_TTL);
  return payload;
}

/**
 * Maestria para OBS.
 * - Sem championId (default): champ da partida/draft via bridge.
 * - ?championId=: fixo (manual).
 * - ?mode=live: força live mesmo com championId na URL (ignorado).
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const modeParam = url.searchParams.get("mode");
    const rawId = url.searchParams.get("championId");
    const hasManualId =
      rawId != null &&
      rawId !== "" &&
      Number.isFinite(Number(rawId)) &&
      Number(rawId) > 0;
    const wantLive = modeParam === "live" || !hasManualId || modeParam === "auto";

    const profile = await getAppProfile();
    if (!profile) {
      return NextResponse.json(
        { error: "Nenhum perfil configurado" },
        { status: 404 },
      );
    }
    if (!isPlatformRegion(profile.platform)) {
      return NextResponse.json({ error: "Região inválida" }, { status: 400 });
    }

    if (wantLive && modeParam !== "manual") {
      const live = await resolveLiveChampionId(profile.puuid);
      if (live.championId == null || live.championId <= 0) {
        const waiting: OverlayMasteryWaiting = {
          waiting: true,
          phase: live.phase,
          bridgeOnline: live.bridgeOnline,
        };
        return NextResponse.json(waiting, {
          headers: { "Cache-Control": "no-store" },
        });
      }
      const payload = await buildMasteryPayload({
        platform: profile.platform,
        puuid: profile.puuid,
        championId: live.championId,
        mode: "live",
        phase: live.phase,
        bridgeOnline: live.bridgeOnline,
      });
      return NextResponse.json(payload, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const championId = Number(rawId);
    if (!Number.isFinite(championId) || championId <= 0) {
      return NextResponse.json(
        { error: "championId inválido" },
        { status: 400 },
      );
    }

    const payload = await buildMasteryPayload({
      platform: profile.platform,
      puuid: profile.puuid,
      championId,
      mode: "manual",
    });
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof RiotApiError) {
      const status = error.status === 429 ? 429 : 502;
      return NextResponse.json(
        {
          error:
            error.status === 429
              ? "Rate limit Riot — aguarde"
              : error.message,
        },
        { status },
      );
    }
    console.error(error);
    return NextResponse.json(
      { error: "Falha ao carregar maestria" },
      { status: 500 },
    );
  }
}
