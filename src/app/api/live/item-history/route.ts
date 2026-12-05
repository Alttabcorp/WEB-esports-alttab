import { NextRequest, NextResponse } from "next/server";
import { getDdragonVersion, getItemCatalog } from "@/lib/ddragon";
import { getAppProfile } from "@/lib/db/persist";
import { loadItemGames } from "@/lib/live/itemHistory";

export async function GET(request: NextRequest) {
  try {
    const championId = Number(request.nextUrl.searchParams.get("championId"));
    if (!(championId > 0)) {
      return NextResponse.json({ error: "championId inválido" }, { status: 400 });
    }
    const profile = await getAppProfile();
    if (!profile?.playerId) {
      return NextResponse.json({ games: [], timed: 0 });
    }
    const version = await getDdragonVersion();
    const items = await getItemCatalog(version);
    const result = await loadItemGames({
      playerId: profile.playerId,
      puuid: profile.puuid,
      championId,
      catalog: new Map(items.map((i) => [i.id, i])),
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Falha ao ler histórico de itens" }, { status: 500 });
  }
}
