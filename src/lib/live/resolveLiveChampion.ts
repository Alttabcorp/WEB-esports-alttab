import { getLiveClientSnapshot } from "@/lib/live/clientData";
import {
  getChampionCatalog,
  getChampionIdToKey,
  getDdragonVersion,
  resolveChampionKey,
} from "@/lib/ddragon";

export type LiveChampionResolve = {
  championId: number | null;
  phase: string | null;
  bridgeOnline: boolean;
  /** draft | inGame | name */
  via: "draft" | "inGame" | null;
};

/**
 * Champ atual via bridge LCD (draft.myChampionId ou nome in-game).
 * Sem Spectator — evita rate limit no poll do overlay.
 */
export async function resolveLiveChampionId(
  puuid: string,
): Promise<LiveChampionResolve> {
  const snapshot = await getLiveClientSnapshot(puuid);
  if (!snapshot) {
    return {
      championId: null,
      phase: null,
      bridgeOnline: false,
      via: null,
    };
  }

  const draftId = snapshot.draft?.myChampionId;
  if (draftId != null && draftId > 0) {
    return {
      championId: draftId,
      phase: snapshot.phase,
      bridgeOnline: true,
      via: "draft",
    };
  }

  const name = snapshot.me?.championName?.trim();
  if (name) {
    const version = await getDdragonVersion();
    const [idToKey, catalog] = await Promise.all([
      getChampionIdToKey(version),
      getChampionCatalog(version),
    ]);
    const keyToId: Record<string, number> = {};
    for (const [id, key] of Object.entries(idToKey)) {
      keyToId[key] = Number(id);
    }
    for (const c of catalog) {
      keyToId[c.key] = c.id;
      keyToId[c.name] = c.id;
    }
    const key = resolveChampionKey({ nameOrKey: name }, { idToKey, keyToId });
    const id =
      (key && keyToId[key] != null ? keyToId[key] : null) ??
      catalog.find(
        (c) => c.name.toLowerCase() === name.toLowerCase() || c.key === name,
      )?.id ??
      null;
    if (id != null && id > 0) {
      return {
        championId: id,
        phase: snapshot.phase,
        bridgeOnline: true,
        via: "inGame",
      };
    }
  }

  return {
    championId: null,
    phase: snapshot.phase,
    bridgeOnline: true,
    via: null,
  };
}
