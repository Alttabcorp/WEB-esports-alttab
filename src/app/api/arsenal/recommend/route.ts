import { NextRequest, NextResponse } from "next/server";
import {
  getChampionAbilityIcons,
  getChampionStatsCatalog,
  getDdragonVersion,
  getItemCatalog,
} from "@/lib/ddragon";
import { getAppProfile } from "@/lib/db/persist";
import { resolveRecommendedBuilds } from "@/lib/arsenal/recommendBuild";
import { fetchMerakiAbilities } from "@/lib/arsenal/merakiAbilities";
import { patchOf } from "@/lib/meta/community";
import { noteChampionInterest } from "@/lib/meta/crawler";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const championId = Number(searchParams.get("championId"));
    if (!Number.isFinite(championId) || championId <= 0) {
      return NextResponse.json({ error: "championId inválido" }, { status: 400 });
    }

    const profile = await getAppProfile();
    const platform = profile?.platform ?? "br1";
    const version = await getDdragonVersion();
    const [items, champions] = await Promise.all([
      getItemCatalog(version),
      getChampionStatsCatalog(version),
    ]);
    const champion = champions.find((c) => c.id === championId);
    if (!champion) {
      return NextResponse.json({ error: "Campeão não encontrado" }, { status: 404 });
    }

    const [abilities, abilityIcons] = await Promise.all([
      fetchMerakiAbilities(champion.key),
      getChampionAbilityIcons(version, champion.key),
    ]);

    noteChampionInterest(championId);
    const result = await resolveRecommendedBuilds({
      championId,
      champion,
      abilities,
      platform,
      itemCatalog: items,
      currentPatch: patchOf(version),
    });

    return NextResponse.json({
      ...result,
      abilities,
      abilityIcons,
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: "Falha ao resolver builds do arsenal" },
      { status: 500 },
    );
  }
}
