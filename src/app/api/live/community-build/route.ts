import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getDdragonVersion, getItemCatalog } from "@/lib/ddragon";
import { getAppProfile } from "@/lib/db/persist";
import { eloFromRanked } from "@/lib/meta/collect";
import {
  bandForTier,
  patchOf,
  readCommunityItems,
  readCommunityMatchup,
  type CommunityItemsSummary,
} from "@/lib/meta/community";
import type { LeagueEntryDto } from "@/lib/riot/types";

const ROLES = new Set(["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"]);

export type CommunityBuildResponse = {
  build: {
    items: number[];
    games: number;
    scope: "matchup" | "peer" | "high";
    band: string;
  } | null;
};

const usable = (s: CommunityItemsSummary | null) =>
  s && s.typical.length >= 3 ? s : null;

/** Reserva do Coach: confronto > sua faixa > alto elo, só com amostra mínima. */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const championId = Number(searchParams.get("championId"));
    if (!(championId > 0)) {
      return NextResponse.json({ error: "championId inválido" }, { status: 400 });
    }
    const enemyId = Number(searchParams.get("enemyId")) || 0;
    const roleParam = searchParams.get("role")?.toUpperCase() ?? null;
    const role = roleParam && ROLES.has(roleParam) ? roleParam : null;

    const version = await getDdragonVersion();
    const patch = patchOf(version);
    if (!patch) return NextResponse.json({ build: null } satisfies CommunityBuildResponse);
    const catalog = new Map((await getItemCatalog(version)).map((i) => [i.id, i]));
    const profile = await getAppProfile();
    const platform = profile?.platform ?? "br1";

    const pack = (s: CommunityItemsSummary, scope: "matchup" | "peer" | "high") => ({
      build: { items: s.typical, games: s.formedGames, scope, band: s.band },
    });

    if (enemyId > 0) {
      const mu = usable(
        await readCommunityMatchup({ platform, championId, enemyId, role, currentPatch: patch, catalog }),
      );
      if (mu) return NextResponse.json(pack(mu, "matchup") satisfies CommunityBuildResponse);
    }

    const player = profile?.playerId
      ? await db.player.findUnique({
          where: { id: profile.playerId },
          select: { rankedJson: true },
        })
      : null;
    const elo = eloFromRanked(
      (player?.rankedJson as unknown as LeagueEntryDto[] | null) ?? [],
    );
    const peerBand = bandForTier(elo?.tier ?? null);
    const read = (band: string) =>
      readCommunityItems({ platform, championId, band, role, currentPatch: patch, catalog });

    if (peerBand !== "HIGH" && peerBand !== "UNKNOWN") {
      const peer = usable(await read(peerBand));
      if (peer) return NextResponse.json(pack(peer, "peer") satisfies CommunityBuildResponse);
    }
    const high = usable(await read("HIGH"));
    if (high) return NextResponse.json(pack(high, "high") satisfies CommunityBuildResponse);
    return NextResponse.json({ build: null } satisfies CommunityBuildResponse);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Falha ao ler comunidade" }, { status: 500 });
  }
}
