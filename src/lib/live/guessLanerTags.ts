import type { RoleKey } from "@/lib/stats/roles";

/** Pesos de tags DDragon por role (fallback sem histórico). */
const TAG_WEIGHT: Record<Exclude<RoleKey, "UNKNOWN">, Record<string, number>> =
  {
    TOP: { Fighter: 3, Tank: 3, Assassin: 1, Mage: 0, Marksman: -2, Support: -2 },
    JUNGLE: {
      Fighter: 3,
      Tank: 2,
      Assassin: 2,
      Mage: 1,
      Marksman: -1,
      Support: -1,
    },
    MIDDLE: {
      Mage: 3,
      Assassin: 3,
      Fighter: 1,
      Marksman: 0,
      Tank: -1,
      Support: -1,
    },
    BOTTOM: {
      Marksman: 4,
      Mage: 1,
      Assassin: 0,
      Fighter: -1,
      Tank: -2,
      Support: -2,
    },
    UTILITY: {
      Support: 4,
      Mage: 2,
      Tank: 1,
      Assassin: 0,
      Fighter: -1,
      Marksman: -2,
    },
  };

export function scoreChampionTagsForRole(
  tags: string[],
  role: RoleKey,
): number {
  if (role === "UNKNOWN" || tags.length === 0) return 0;
  const weights = TAG_WEIGHT[role];
  let score = 0;
  for (const t of tags) score += weights[t] ?? 0;
  return score;
}

export function guessLanerFromTags(input: {
  preferredRole: RoleKey;
  enemies: { championId: number; tags: string[] }[];
}): number | null {
  if (input.enemies.length === 0) return null;
  let best = input.enemies[0]!;
  let bestScore = scoreChampionTagsForRole(best.tags, input.preferredRole);
  for (const e of input.enemies.slice(1)) {
    const s = scoreChampionTagsForRole(e.tags, input.preferredRole);
    if (s > bestScore) {
      best = e;
      bestScore = s;
    }
  }
  // Se todos empatam em 0, não inventa — deixa caller cair no fallback.
  if (bestScore <= 0) return null;
  return best.championId;
}
