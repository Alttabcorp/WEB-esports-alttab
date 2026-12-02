export type LolItemSetJson = {
  title: string;
  type: "custom";
  map: string;
  mode: string;
  priority: boolean;
  sortrank: number;
  startedFrom: string;
  associatedChampions: number[];
  associatedMaps: number[];
  preferredItemSlots: [];
  blocks: {
    type: string;
    items: { id: string; count: number }[];
  }[];
};

export function buildItemSetJson(input: {
  title: string;
  championId: number;
  items: number[];
  archetypeLabel?: string;
}): LolItemSetJson {
  const core = input.items
    .filter((id) => id > 0)
    .map((id) => ({ id: String(id), count: 1 }));

  return {
    title: input.title.slice(0, 50) || "League Persua",
    type: "custom",
    map: "any",
    mode: "any",
    priority: false,
    sortrank: 1,
    startedFrom: "blank",
    associatedChampions: [input.championId],
    associatedMaps: [11],
    preferredItemSlots: [],
    blocks: [
      {
        type: input.archetypeLabel
          ? `Core · ${input.archetypeLabel}`
          : "Core items",
        items: core,
      },
    ],
  };
}

export function itemSetInstallPath(championKey: string): string {
  return `League of Legends/Config/Champions/${championKey}/Recommended/`;
}

export function itemSetFileName(title: string): string {
  const safe = title.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40);
  return `${safe || "LeaguePersua"}.json`;
}
