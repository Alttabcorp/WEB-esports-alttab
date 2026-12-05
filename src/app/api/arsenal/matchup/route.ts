import { NextRequest, NextResponse } from "next/server";
import { getDdragonVersion, getItemCatalog } from "@/lib/ddragon";
import { getAppProfile } from "@/lib/db/persist";
import { patchOf, readCommunityMatchup } from "@/lib/meta/community";
import { noteChampionInterest } from "@/lib/meta/crawler";

const ROLES = new Set(["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"]);

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const championId = Number(searchParams.get("championId"));
    const enemyId = Number(searchParams.get("enemyId"));
    if (!(championId > 0) || !(enemyId > 0)) {
      return NextResponse.json({ error: "championId/enemyId inválidos" }, { status: 400 });
    }
    const roleParam = searchParams.get("role")?.toUpperCase() ?? null;
    const role = roleParam && ROLES.has(roleParam) ? roleParam : null;

    const profile = await getAppProfile();
    const version = await getDdragonVersion();
    const patch = patchOf(version);
    if (!patch) {
      return NextResponse.json({ error: "Patch indisponível" }, { status: 503 });
    }
    const items = await getItemCatalog(version);

    // Campeão consultado vira prioridade: o coletor passa a gravar confrontos dele.
    noteChampionInterest(championId);
    const matchup = await readCommunityMatchup({
      platform: profile?.platform ?? "br1",
      championId,
      enemyId,
      role,
      currentPatch: patch,
      catalog: new Map(items.map((i) => [i.id, i])),
    });
    return NextResponse.json({ matchup });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Falha ao ler confronto" }, { status: 500 });
  }
}
