import { db } from "@/lib/db";
import type { RoleKey } from "@/lib/stats/roles";

export {
  guessLanerFromTags,
  scoreChampionTagsForRole,
} from "@/lib/live/guessLanerTags";

/**
 * Escolhe o laner inimigo pelo histórico: campões que mais enfrentamos
 * na nossa role preferida.
 */
export async function guessLanerFromHistory(input: {
  playerId: string;
  preferredRole: RoleKey;
  enemyChampionIds: number[];
}): Promise<number | null> {
  const ids = [...new Set(input.enemyChampionIds.filter((id) => id > 0))];
  if (ids.length === 0 || input.preferredRole === "UNKNOWN") return null;

  try {
    const rows = await db.playerMatch.groupBy({
      by: ["enemyChampionId"],
      where: {
        playerId: input.playerId,
        role: input.preferredRole,
        enemyChampionId: { in: ids },
      },
      _count: { enemyChampionId: true },
      orderBy: { _count: { enemyChampionId: "desc" } },
      take: 1,
    });
    const top = rows[0]?.enemyChampionId;
    return top != null && top > 0 ? top : null;
  } catch {
    return null;
  }
}
