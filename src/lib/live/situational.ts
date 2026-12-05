import type { FlatItemStats } from "@/lib/ddragon";
import {
  ANTIHEAL_ITEM_IDS,
  enemyItemSignals,
  type ItemTagLite,
} from "@/lib/live/itemAdapt";

/**
 * Itens situacionais pela composição inimiga. Só sugere, com motivo — a build
 * ativa continua igual; quem decide trocar é o jogador.
 */

export type PlayStyle = "physical" | "magic" | "tank";

/** Ults que o QSS/Mercurial limpa. */
export const CLEANSE_ULT_CHAMPION_IDS = new Set([90, 19, 72, 6, 82]);

export const BURST_CHAMPION_IDS = new Set([
  238, 105, 7, 134, 45, 1, 28, 121, 107, 91, 246, 950, 84, 38, 131, 245, 55, 555,
]);

const ITEM = {
  executioner: 3123,
  oblivion: 3916,
  bramble: 3076,
  mercurial: 3139,
  zhonya: 3157,
  guardianAngel: 3026,
} as const;

/** Inimigo de burst "alimentado" conta sozinho como ameaça. */
const FED_KILL_LEAD = 3;

export type SituationalEnemy = {
  championId: number;
  itemIds: number[];
  kills: number;
  deaths: number;
};

export type SituationalPick = {
  itemId: number;
  kind: "antiheal" | "cleanse" | "burst";
  reason: string;
};

type CatalogItem = ItemTagLite & { stats?: FlatItemStats };

/** Estilo pelo ouro em atributos dos itens da build. */
export function playStyleFromItems(
  itemIds: number[],
  catalog: Map<number, CatalogItem>,
): PlayStyle | null {
  let physical = 0;
  let magic = 0;
  let tank = 0;
  for (const id of itemIds) {
    const s = catalog.get(id)?.stats;
    if (!s) continue;
    physical += s.ad * 35 + s.attackSpeed * 2500 + s.crit * 4000 + s.lethality * 50;
    magic += s.ap * 21.75 + s.magicPenFlat * 50;
    tank += s.hp * 2.67 + s.armor * 20 + s.mr * 18;
  }
  const total = physical + magic + tank;
  if (total <= 0) return null;
  if (tank / total >= 0.5) return "tank";
  return physical >= magic ? "physical" : "magic";
}

export function situationalItems(input: {
  enemies: SituationalEnemy[];
  catalog: Map<number, CatalogItem>;
  ownedIds: Iterable<number>;
  buildItems: number[];
  style: PlayStyle | null;
  championName: (id: number) => string;
}): SituationalPick[] {
  const { enemies, catalog, style, championName } = input;
  if (!style || enemies.length === 0) return [];
  const taken = new Set([...input.ownedIds, ...input.buildItems]);
  const names = (ids: number[]) => ids.slice(0, 2).map(championName).join(" e ");
  const out: SituationalPick[] = [];
  const push = (itemId: number, kind: SituationalPick["kind"], reason: string) => {
    if (catalog.has(itemId) && !taken.has(itemId)) out.push({ itemId, kind, reason });
  };

  const { healers } = enemyItemSignals(enemies, catalog);
  const hasAntiheal = [...taken].some((id) => ANTIHEAL_ITEM_IDS.has(id));
  if (healers.length && !hasAntiheal) {
    const item =
      style === "tank" ? ITEM.bramble : style === "magic" ? ITEM.oblivion : ITEM.executioner;
    push(item, "antiheal", `${names(healers)} ${healers.length > 1 ? "curam" : "cura"} muito`);
  }

  const cleanse = enemies.filter((e) => CLEANSE_ULT_CHAMPION_IDS.has(e.championId));
  if (cleanse.length && style === "physical") {
    push(
      ITEM.mercurial,
      "cleanse",
      `ult de ${names(cleanse.map((e) => e.championId))} trava você — Mercurial limpa`,
    );
  }

  const burst = enemies.filter((e) => BURST_CHAMPION_IDS.has(e.championId));
  const fed = burst.filter((e) => e.kills - e.deaths >= FED_KILL_LEAD);
  if (style !== "tank" && (burst.length >= 2 || fed.length > 0)) {
    const reason = fed.length
      ? `${championName(fed[0].championId)} está ${fed[0].kills}/${fed[0].deaths} e explode alvo frágil`
      : `${names(burst.map((e) => e.championId))} explodem alvo frágil`;
    push(style === "magic" ? ITEM.zhonya : ITEM.guardianAngel, "burst", reason);
  }
  return out;
}
