import { NextRequest, NextResponse } from "next/server";
import {
  getChampionAbilityIcons,
  getDdragonVersion,
  getItemCatalog,
} from "@/lib/ddragon";
import { getAppProfile } from "@/lib/db/persist";
import { resolveRecommendedBuilds } from "@/lib/arsenal/recommendBuild";
import { fetchMerakiAbilities } from "@/lib/arsenal/merakiAbilities";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const championId = Number(searchParams.get("championId"));
    const championKey = searchParams.get("championKey") ?? "";
    const metaBand = searchParams.get("metaBand");
    const metaTier = searchParams.get("metaTier");
    const metaDivision = searchParams.get("metaDivision");
    if (!Number.isFinite(championId) || championId <= 0) {
      return NextResponse.json({ error: "championId inválido" }, { status: 400 });
    }

    const profile = await getAppProfile();
    const platform = profile?.platform ?? "br1";
    const version = await getDdragonVersion();
    const items = await getItemCatalog(version);

    const { recommendations, candidates, meta } =
      await resolveRecommendedBuilds({
        championId,
        platform,
        itemCatalog: items,
        metaBand,
        metaTier,
        metaDivision,
      });

    const [abilities, abilityIcons] = championKey
      ? await Promise.all([
          fetchMerakiAbilities(championKey),
          getChampionAbilityIcons(version, championKey),
        ])
      : [null, {}];

    return NextResponse.json({
      recommendations,
      candidates,
      meta,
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
