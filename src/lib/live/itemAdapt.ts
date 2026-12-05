/**
 * Reordena (nunca inventa) próximos itens da build salva conforme o time
 * inimigo inteiro: penetração só quando alguém realmente empilhou resistência,
 * antiheal só contra cura real (itens de roubo de vida/omnivamp ou campeão
 * curador).
 */

export type ItemTagLite = {
  id: number;
  tags: string[];
  stats?: {
    armor?: number;
    mr?: number;
    lifeSteal?: number;
    omnivamp?: number;
  };
};

export type EnemyLite = {
  championId: number;
  itemIds: number[];
};

/** Grievous Wounds — só promovidos se já estão na build. */
export const ANTIHEAL_ITEM_IDS = new Set([
  3123, // Executioner's Calling
  3033, // Mortal Reminder
  6609, // Chempunk Chainsword
  3165, // Morellonomicon
  3916, // Oblivion Orb
  3076, // Bramble Vest
  3075, // Thornmail
]);

/** Cura forte no kit — antiheal rende mesmo sem item de roubo de vida. */
export const HEALER_CHAMPION_IDS = new Set([
  266, // Aatrox
  8, // Vladimir
  16, // Soraka
  350, // Yuumi
  36, // Dr. Mundo
  50, // Swain
  19, // Warwick
  517, // Sylas
  233, // Briar
  420, // Illaoi
  37, // Sona
  267, // Nami
  9, // Fiddlesticks
  2, // Olaf
  887, // Gwen
  154, // Zac
  902, // Milio
]);

/** Armadura/RM vinda de itens num único inimigo para valer penetração (~2 itens). */
export const ARMOR_STACK_THRESHOLD = 80;
export const MR_STACK_THRESHOLD = 70;
/** Roubo de vida + omnivamp de itens num inimigo para contar como "cura". */
const ITEM_HEAL_THRESHOLD = 0.1;

const ARMOR_PEN_TAGS = new Set(["ArmorPenetration"]);
const MAGIC_PEN_TAGS = new Set(["MagicPenetration"]);

export type EnemyItemSignals = {
  /** Inimigo com mais armadura de itens, se passou do limiar. */
  armorStacker: { championId: number; armor: number } | null;
  mrStacker: { championId: number; mr: number } | null;
  /** Inimigos que curam (itens ou kit). */
  healers: number[];
};

function catalogMap(catalog: Iterable<ItemTagLite>): Map<number, ItemTagLite> {
  const m = new Map<number, ItemTagLite>();
  for (const e of catalog) m.set(e.id, e);
  return m;
}

export function enemyItemSignals(
  enemies: EnemyLite[],
  catalog: Iterable<ItemTagLite> | Map<number, ItemTagLite>,
): EnemyItemSignals {
  const byId = catalog instanceof Map ? catalog : catalogMap(catalog);
  let armorStacker: EnemyItemSignals["armorStacker"] = null;
  let mrStacker: EnemyItemSignals["mrStacker"] = null;
  const healers: number[] = [];
  for (const e of enemies) {
    let armor = 0;
    let mr = 0;
    let heal = 0;
    for (const id of e.itemIds) {
      const s = byId.get(id)?.stats;
      if (!s) continue;
      armor += s.armor ?? 0;
      mr += s.mr ?? 0;
      heal += (s.lifeSteal ?? 0) + (s.omnivamp ?? 0);
    }
    if (armor >= ARMOR_STACK_THRESHOLD && armor > (armorStacker?.armor ?? 0)) {
      armorStacker = { championId: e.championId, armor };
    }
    if (mr >= MR_STACK_THRESHOLD && mr > (mrStacker?.mr ?? 0)) {
      mrStacker = { championId: e.championId, mr };
    }
    if (heal >= ITEM_HEAL_THRESHOLD || HEALER_CHAMPION_IDS.has(e.championId)) {
      healers.push(e.championId);
    }
  }
  return { armorStacker, mrStacker, healers };
}

export type PromoteStatTag = "Armor" | "SpellBlock" | "Health";

function boostFor(
  itemId: number,
  signals: EnemyItemSignals,
  promoteTag: PromoteStatTag | null,
  byId: Map<number, ItemTagLite>,
): number {
  const tags = byId.get(itemId)?.tags ?? [];
  let boost = 0;
  if (signals.armorStacker && tags.some((t) => ARMOR_PEN_TAGS.has(t))) boost += 3;
  if (signals.mrStacker && tags.some((t) => MAGIC_PEN_TAGS.has(t))) boost += 3;
  if (signals.healers.length && ANTIHEAL_ITEM_IDS.has(itemId)) boost += 4;
  if (promoteTag && tags.includes(promoteTag)) boost += 2;
  return boost;
}

/**
 * Mantém itens já comprados na posição relativa; reordena só o sufixo ainda
 * não adquirido — sem adicionar IDs novos.
 *
 * `preferPromoteTag` (eHP): promove levemente item da build com a tag
 * Armor / SpellBlock / Health.
 */
export function adaptBuildOrder(input: {
  buildItems: number[];
  ownedIds: Iterable<number>;
  enemies: EnemyLite[];
  catalog: Iterable<ItemTagLite>;
  preferPromoteTag?: PromoteStatTag | null;
  /** Nome por campeão para o motivo ("pen vs armadura do Malphite"). */
  championName?: (id: number) => string;
}): { items: number[]; adapted: boolean; reason: string | null } {
  const items = input.buildItems.filter((id) => id > 0);
  const unchanged = { items: [...items], adapted: false, reason: null };
  if (items.length === 0) return unchanged;

  const owned = new Set([...input.ownedIds].filter((id) => id > 0));
  const byId = catalogMap(input.catalog);
  const signals = enemyItemSignals(input.enemies, byId);
  const promoteTag = input.preferPromoteTag ?? null;

  const kept: number[] = [];
  const remaining: number[] = [];
  for (const id of items) {
    if (owned.has(id)) kept.push(id);
    else remaining.push(id);
  }
  if (remaining.length <= 1) return unchanged;

  const scored = remaining.map((id, idx) => ({
    id,
    idx,
    boost: boostFor(id, signals, promoteTag, byId),
  }));
  if (!scored.some((s) => s.boost > 0)) return unchanged;

  scored.sort((a, b) => b.boost - a.boost || a.idx - b.idx);
  const next = [...kept, ...scored.map((s) => s.id)];
  if (next.every((id, i) => id === items[i])) return unchanged;

  // Motivo só do que de fato subiu na ordem.
  const promoted = new Set(
    scored.filter((s, i) => s.boost > 0 && i < s.idx).map((s) => s.id),
  );
  const tagsOf = (id: number) => byId.get(id)?.tags ?? [];
  const name = input.championName ?? (() => "inimigo");
  const reasons: string[] = [];
  if (
    signals.armorStacker &&
    [...promoted].some((id) => tagsOf(id).some((t) => ARMOR_PEN_TAGS.has(t)))
  ) {
    reasons.push(
      `pen: ${name(signals.armorStacker.championId)} tem ${Math.round(signals.armorStacker.armor)} de armadura em itens`,
    );
  }
  if (
    signals.mrStacker &&
    [...promoted].some((id) => tagsOf(id).some((t) => MAGIC_PEN_TAGS.has(t)))
  ) {
    reasons.push(
      `pen: ${name(signals.mrStacker.championId)} tem ${Math.round(signals.mrStacker.mr)} de RM em itens`,
    );
  }
  if (signals.healers.length && [...promoted].some((id) => ANTIHEAL_ITEM_IDS.has(id))) {
    reasons.push(
      `antiheal: ${signals.healers.slice(0, 2).map(name).join(", ")} cura`,
    );
  }
  if (promoteTag && [...promoted].some((id) => tagsOf(id).includes(promoteTag))) {
    reasons.push(
      promoteTag === "Armor"
        ? "armadura rende mais (vida efetiva)"
        : promoteTag === "SpellBlock"
          ? "RM rende mais (vida efetiva)"
          : "vida rende mais (vida efetiva)",
    );
  }

  return {
    items: next,
    adapted: true,
    reason: reasons.length ? reasons.join(" · ") : "reordenado pelo time inimigo",
  };
}
