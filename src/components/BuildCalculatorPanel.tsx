"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  championAbilityIconUrl,
  formatItemStatLines,
  itemIconUrl,
  type ChampionAbilityIcons,
  type ChampionStatsEntry,
  type ItemCatalogEntry,
} from "@/lib/ddragon";
import { calculateBuild, type BuildCalcResult } from "@/lib/arsenal/buildCalc";
import { calculateSkillDamage } from "@/lib/arsenal/skillDamage";
import type { ChampionAbilities } from "@/lib/arsenal/merakiAbilities";
import type {
  CommunityPack,
  RecommendedBuild,
} from "@/lib/arsenal/recommendBuild";
import type { CommunityItemsSummary } from "@/lib/meta/community";
import { bandLabel } from "@/lib/meta/bandLabel";
import {
  GEN_ARCHETYPE_LABEL,
  type ChampionBuildProfile,
  type GenArchetype,
  type GeneratedBuild,
} from "@/lib/arsenal/generateBuild";
import type { PersonalItemsSummary } from "@/lib/arsenal/personalItems";
import {
  buildItemSetJson,
  itemSetFileName,
  itemSetInstallPath,
} from "@/lib/arsenal/itemSetExport";
import { ChampionIcon } from "./ChampionIcon";
import { ChampionPicker } from "./ChampionPicker";
import { MatchupCommunity } from "./MatchupCommunity";
import { Button } from "@/components/ui";
import { copyText } from "@/lib/clipboard";

const GEN_ARCHETYPES: GenArchetype[] = ["damage", "bruiser", "tank"];

const GEN_ARCHETYPE_HINT: Record<GenArchetype, string> = {
  damage: "Máximo de dano, quase sem defesa",
  bruiser: "Dano com HP e resistências",
  tank: "Resistência máxima, pouco dano",
};

const SOURCE_LABEL: Record<RecommendedBuild["source"], string> = {
  personal: "Histórico",
  saved: "Arsenal",
  reference: "Ref",
  community: "Comunidade",
  generated: "Gerada",
};

type SelectedBuild = { id: string; label: string; items: number[] };

function fmtDelta(n: number, digits = 0): string {
  const rounded = Number(n.toFixed(digits));
  if (!rounded) return "";
  return `${rounded > 0 ? "+" : ""}${fmt(rounded, digits)}`;
}

type ShopKind = "all" | "legendary" | "boots" | "component";

const SHOP_KINDS: { id: ShopKind; label: string }[] = [
  { id: "legendary", label: "Lendários" },
  { id: "boots", label: "Botas" },
  { id: "component", label: "Componentes" },
  { id: "all", label: "Todos" },
];

const SHOP_RANK_ORDER: Record<ItemCatalogEntry["rank"], number> = {
  legendary: 0,
  boots: 1,
  component: 2,
  other: 3,
};

const SHOP_STATS: {
  id: string;
  label: string;
  has: (s: ItemCatalogEntry["stats"]) => boolean;
}[] = [
  { id: "ad", label: "AD", has: (s) => s.ad > 0 },
  { id: "ap", label: "AP", has: (s) => s.ap > 0 },
  { id: "hp", label: "Vida", has: (s) => s.hp > 0 },
  { id: "armor", label: "Armadura", has: (s) => s.armor > 0 },
  { id: "mr", label: "RM", has: (s) => s.mr > 0 },
  { id: "as", label: "Vel. ataque", has: (s) => s.attackSpeed > 0 },
  { id: "crit", label: "Crítico", has: (s) => s.crit > 0 },
  { id: "ah", label: "Aceleração", has: (s) => s.abilityHaste > 0 },
  {
    id: "pen",
    label: "Penetração",
    has: (s) =>
      s.lethality > 0 ||
      s.armorPenPercent > 0 ||
      s.magicPenFlat > 0 ||
      s.magicPenPercent > 0,
  },
];

/** Diferença de pick rate que vale apontar entre você e a comunidade. */
const GAP_HIGH = 0.3;
const GAP_LOW = 0.1;
const MIN_PERSONAL_FOR_GAP = 10;

type Props = {
  champions: ChampionStatsEntry[];
  items: ItemCatalogEntry[];
  ddragonVersion: string;
  idToKey: Record<number, string>;
  /** Campeão mais jogado do perfil — abre a calculadora nele. */
  defaultChampionId?: number | null;
  /** Seus mais jogados — topo do seletor de campeão. */
  pinnedChampionIds?: number[];
};

function fmt(n: number, digits = 0): string {
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("pt-BR", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

function slotsFromItems(items: number[]): (number | null)[] {
  const next: (number | null)[] = [...items];
  while (next.length < 6) next.push(null);
  return next.slice(0, 6);
}

type ItemGap = { itemId: number; them: number; you: number };

/** Itens com pick rate muito diferente entre você e a comunidade. */
function itemGaps(
  community: CommunityItemsSummary | null,
  personal: PersonalItemsSummary | null,
  personalRate: Map<number, number>,
): { theyBuild: ItemGap[]; youBuild: ItemGap[] } {
  const out = { theyBuild: [] as ItemGap[], youBuild: [] as ItemGap[] };
  if (
    !community?.items.length ||
    !personal ||
    personal.formedGames < MIN_PERSONAL_FOR_GAP
  ) {
    return out;
  }
  const theirs = new Map(community.items.map((s) => [s.itemId, s.pickRate]));
  const pct = (n: number) => Math.round(n * 100);
  for (const s of community.items) {
    const mine = personalRate.get(s.itemId) ?? 0;
    if (s.pickRate >= GAP_HIGH && mine < GAP_LOW) {
      out.theyBuild.push({ itemId: s.itemId, them: pct(s.pickRate), you: pct(mine) });
    }
  }
  for (const s of personal.items) {
    const them = theirs.get(s.itemId) ?? 0;
    if (s.pickRate >= GAP_HIGH && them < GAP_LOW) {
      out.youBuild.push({ itemId: s.itemId, them: pct(them), you: pct(s.pickRate) });
    }
  }
  return out;
}

export function BuildCalculatorPanel({
  champions,
  items,
  ddragonVersion,
  idToKey,
  defaultChampionId = null,
  pinnedChampionIds = [],
}: Props) {
  const [championId, setChampionId] = useState<number>(
    (defaultChampionId != null &&
    champions.some((c) => c.id === defaultChampionId)
      ? defaultChampionId
      : null) ??
      champions[0]?.id ??
      0,
  );
  const [level, setLevel] = useState(13);
  const [selected, setSelected] = useState<SelectedBuild | null>(null);
  const [baseline, setBaseline] = useState<SelectedBuild | null>(null);
  const [slots, setSlots] = useState<(number | null)[]>([
    null,
    null,
    null,
    null,
    null,
    null,
  ]);
  const [itemQuery, setItemQuery] = useState("");
  const [shopKind, setShopKind] = useState<ShopKind>("legendary");
  const [shopStat, setShopStat] = useState<string | null>(null);
  const [shopMsg, setShopMsg] = useState<string | null>(null);
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [dummyArmor, setDummyArmor] = useState(100);
  const [dummyMr, setDummyMr] = useState(60);
  const [ranks, setRanks] = useState({ Q: 5, W: 5, E: 5, R: 3 });
  const [generated, setGenerated] = useState<Record<
    GenArchetype,
    GeneratedBuild
  > | null>(null);
  const [profile, setProfile] = useState<ChampionBuildProfile | null>(null);
  const [personal, setPersonal] = useState<PersonalItemsSummary | null>(null);
  const [candidates, setCandidates] = useState<RecommendedBuild[]>([]);
  const [community, setCommunity] = useState<CommunityPack | null>(null);
  const [communityBand, setCommunityBand] = useState<"peer" | "high">("peer");
  const [matchupEnemyId, setMatchupEnemyId] = useState<number | null>(null);
  const [abilities, setAbilities] = useState<ChampionAbilities | null>(null);
  const [abilityIcons, setAbilityIcons] = useState<ChampionAbilityIcons>({});
  const [hoverItemId, setHoverItemId] = useState<number | null>(null);
  const [loadingRec, setLoadingRec] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copyMsg, setCopyMsg] = useState<string | null>(null);

  const champ = champions.find((c) => c.id === championId) ?? null;
  const keyToId = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of champions) m[c.key] = c.id;
    return m;
  }, [champions]);
  const itemById = useMemo(
    () => new Map(items.map((i) => [i.id, i])),
    [items],
  );

  const applyBuild = useCallback((build: SelectedBuild) => {
    setSelected(build);
    setSlots(slotsFromItems(build.items));
    setActiveSlot(null);
    setItemQuery("");
  }, []);

  const requestSeq = useRef(0);

  const loadRecommend = useCallback(
    async (id: number, key: string) => {
      const seq = ++requestSeq.current;
      const stale = () => seq !== requestSeq.current;
      setLoadingRec(true);
      setLoadError(null);
      setSelected(null);
      setBaseline(null);
      setSlots([null, null, null, null, null, null]);
      try {
        const params = new URLSearchParams({ championId: String(id) });
        const res = await fetch(`/api/arsenal/recommend?${params}`);
        const data = (await res.json()) as {
          candidates?: RecommendedBuild[];
          community?: CommunityPack;
          personal?: PersonalItemsSummary | null;
          profile?: ChampionBuildProfile;
          generated?: Record<GenArchetype, GeneratedBuild>;
          abilities?: ChampionAbilities | null;
          abilityIcons?: ChampionAbilityIcons;
          error?: string;
        };
        // Troca rápida de campeão: resposta antiga não pode sobrescrever a nova.
        if (stale()) return;
        if (!res.ok) {
          setGenerated(null);
          setProfile(null);
          setPersonal(null);
          setCandidates([]);
          setCommunity(null);
          setAbilities(null);
          setAbilityIcons({});
          setLoadError(data.error ?? "Falha ao carregar builds");
          return;
        }
        setGenerated(data.generated ?? null);
        setProfile(data.profile ?? null);
        setPersonal(data.personal ?? null);
        const list = data.candidates ?? [];
        setCandidates(list);
        setCommunity(data.community ?? null);
        setAbilities(data.abilities ?? null);
        // Garante QWER mesmo se a API omitir abilityIcons.
        const icons = { ...(data.abilityIcons ?? {}) };
        for (const slot of ["Q", "W", "E", "R"] as const) {
          if (!icons[slot]) {
            icons[slot] = { image: `${key}${slot}.png`, kind: "spell" };
          }
        }
        setAbilityIcons(icons);
      } catch {
        if (stale()) return;
        setGenerated(null);
        setProfile(null);
        setPersonal(null);
        setCandidates([]);
        setCommunity(null);
        setAbilities(null);
        setAbilityIcons({});
        setLoadError("Falha de rede ao carregar builds");
      } finally {
        if (!stale()) setLoadingRec(false);
      }
    },
    [],
  );

  const hoverItem =
    hoverItemId != null ? itemById.get(hoverItemId) ?? null : null;
  const activeSlotItemId =
    activeSlot != null ? slots[activeSlot] : null;
  const detailItem =
    hoverItem ??
    (activeSlotItemId != null
      ? itemById.get(activeSlotItemId) ?? null
      : null);

  useEffect(() => {
    if (!champ) return;
    void loadRecommend(champ.id, champ.key);
  }, [champ?.id, champ?.key, loadRecommend]);

  const filledIds = useMemo(
    () => slots.filter((id): id is number => id != null && id > 0),
    [slots],
  );

  const calcFor = useCallback(
    (itemIds: number[]): BuildCalcResult | null => {
      if (!champ) return null;
      return calculateBuild({
        champBase: champ.stats,
        level,
        itemIds,
        itemCatalog: items,
        dummyArmor,
        dummyMr,
      });
    },
    [champ, level, items, dummyArmor, dummyMr],
  );

  const skillsFor = useCallback(
    (c: BuildCalcResult | null) => {
      if (!c || !abilities) return [];
      return calculateSkillDamage({
        abilities,
        totals: c.totals,
        baseAd: c.base.ad,
        ranks,
        dummyArmor,
        dummyMr,
      });
    },
    [abilities, ranks, dummyArmor, dummyMr],
  );

  const calc = useMemo(() => calcFor(filledIds), [calcFor, filledIds]);
  const skillRows = useMemo(() => skillsFor(calc), [skillsFor, calc]);

  const baseCalc = useMemo(
    () => (baseline ? calcFor(baseline.items) : null),
    [baseline, calcFor],
  );
  const baseSkillBySlot = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of skillsFor(baseCalc)) {
      if (s.totalMitigated != null) m.set(s.slot, s.totalMitigated);
    }
    return m;
  }, [skillsFor, baseCalc]);

  const goldTotal = filledIds.reduce(
    (s, id) => s + (itemById.get(id)?.gold ?? 0),
    0,
  );
  const baseGoldTotal = (baseline?.items ?? []).reduce(
    (s, id) => s + (itemById.get(id)?.gold ?? 0),
    0,
  );

  const filteredItems = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    const stat = SHOP_STATS.find((s) => s.id === shopStat) ?? null;
    return items
      .filter((i) =>
        shopKind === "all"
          ? i.rank !== "other"
          : shopKind === "component"
            ? i.rank === "component"
            : i.rank === shopKind,
      )
      .filter((i) => !stat || stat.has(i.stats))
      .filter(
        (i) =>
          !q ||
          i.name.toLowerCase().includes(q) ||
          i.tags.some((t) => t.toLowerCase().includes(q)),
      )
      .sort(
        (a, b) =>
          SHOP_RANK_ORDER[a.rank] - SHOP_RANK_ORDER[b.rank] ||
          b.gold - a.gold ||
          a.name.localeCompare(b.name),
      );
  }, [items, itemQuery, shopKind, shopStat]);

  /** Loja: entra no slot selecionado; sem seleção, no primeiro vazio. */
  function placeFromShop(itemId: number) {
    const target =
      activeSlot ?? slots.findIndex((s) => s == null);
    if (target == null || target < 0) {
      setShopMsg("Build cheia — clique num slot para escolher qual trocar.");
      return;
    }
    setShopMsg(null);
    setSlotItem(target, itemId);
  }

  const otherCandidates = candidates.filter(
    (c) => c.source !== "personal" && c.source !== "community",
  );
  const typicalCandidate = candidates.find((c) => c.source === "personal");

  const communityBands = useMemo(() => {
    const out: { key: "peer" | "high"; label: string; summary: CommunityItemsSummary }[] = [];
    if (community?.peer) {
      out.push({ key: "peer", label: bandLabel(community.peer.band), summary: community.peer });
    }
    if (community?.high) {
      out.push({ key: "high", label: "Alto elo", summary: community.high });
    }
    return out;
  }, [community]);
  const activeCommunityBand =
    communityBands.find((b) => b.key === communityBand && b.summary.formedGames > 0)
      ?.key ??
    communityBands.find((b) => b.summary.items.length > 0)?.key ??
    communityBands[0]?.key ??
    null;
  const communitySummary =
    communityBands.find((b) => b.key === activeCommunityBand)?.summary ?? null;
  const communityCandidate = communitySummary
    ? candidates.find(
        (c) =>
          c.source === "community" &&
          c.items.join("-") === communitySummary.typical.join("-"),
      ) ?? null
    : null;

  const personalRate = useMemo(() => {
    const m = new Map<number, number>();
    if (!personal || personal.formedGames === 0) return m;
    for (const s of personal.items) m.set(s.itemId, s.pickRate);
    return m;
  }, [personal]);

  const gaps = itemGaps(communitySummary, personal, personalRate);
  const selectedBuild = selected;
  const selectedGenerated =
    selected?.id.startsWith("gen:") && generated
      ? generated[selected.id.slice(4) as GenArchetype]
      : null;

  function pinBaseline() {
    setBaseline({
      id: `base:${filledIds.join("-")}`,
      label: selected?.label ?? "Build atual",
      items: [...filledIds],
    });
  }

  const nextSpikeId = useMemo(() => {
    const target = selectedBuild?.items ?? [];
    if (!target.length) return null;
    const owned = new Set(filledIds);
    for (const id of target) {
      if (!owned.has(id)) return id;
    }
    return null;
  }, [selectedBuild?.items, filledIds]);

  const nextSpikeItem = nextSpikeId != null ? itemById.get(nextSpikeId) : null;

  function setSlotItem(index: number, itemId: number | null) {
    setSlots((prev) => {
      const next = [...prev];
      next[index] = itemId;
      return next;
    });
    setActiveSlot(null);
    setItemQuery("");
  }

  function downloadItemSet() {
    if (!champ) return;
    const json = buildItemSetJson({
      title: `Persua ${champ.name}`,
      championId: champ.id,
      items: filledIds,
      archetypeLabel: selectedBuild?.label,
    });
    const blob = new Blob([JSON.stringify(json, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = itemSetFileName(json.title);
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyItemSet() {
    if (!champ) return;
    const json = buildItemSetJson({
      title: `Persua ${champ.name}`,
      championId: champ.id,
      items: filledIds,
      archetypeLabel: selectedBuild?.label,
    });
    if (await copyText(JSON.stringify(json, null, 2))) {
      setCopyMsg("JSON copiado.");
      window.setTimeout(() => setCopyMsg(null), 2000);
    } else {
      setCopyMsg("Falha ao copiar.");
    }
  }

  if (!champ) {
    return (
      <p className="text-sm text-[var(--muted)]">Sem catálogo de campeões.</p>
    );
  }

  return (
    <section className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(15rem,19rem)_minmax(0,1fr)] xl:grid-cols-[minmax(14rem,18rem)_minmax(0,1fr)_minmax(16rem,20rem)]">
        {/* Builds + meta */}
        <aside className="space-y-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-sm)]">
          {loadingRec ? (
            <p className="text-[11px] text-[var(--muted)]">Carregando builds…</p>
          ) : null}
          {loadError ? (
            <p className="text-xs text-[var(--danger)]">{loadError}</p>
          ) : null}

          {profile ? (
            <div className="space-y-1">
              <p className="data-label">Como {champ.name} escala</p>
              <ul className="space-y-0.5 text-[12px] leading-snug text-[var(--muted-strong)]">
                {profile.summary.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <p className="data-label">Gerar build</p>
            <div className="grid grid-cols-3 gap-1.5">
              {GEN_ARCHETYPES.map((a) => {
                const g = generated?.[a];
                const id = `gen:${a}`;
                const active = selected?.id === id;
                return (
                  <button
                    key={a}
                    type="button"
                    disabled={!g?.items.length}
                    title={GEN_ARCHETYPE_HINT[a]}
                    onClick={() =>
                      g &&
                      applyBuild({
                        id,
                        label: `Gerada: ${GEN_ARCHETYPE_LABEL[a]}`,
                        items: g.items,
                      })
                    }
                    className={`rounded-[var(--radius)] px-2 py-2 text-sm font-semibold transition disabled:opacity-40 ${
                      active
                        ? "bg-[var(--alttab)] text-white"
                        : "bg-[var(--surface-2)] text-[var(--foreground)] ring-1 ring-[var(--border)] hover:ring-[var(--border-strong)]"
                    }`}
                  >
                    {GEN_ARCHETYPE_LABEL[a]}
                  </button>
                );
              })}
            </div>
            {selectedGenerated ? (
              <div className="space-y-1.5">
                <ol className="space-y-1">
                  {selectedGenerated.picks.map((p) => {
                    const it = itemById.get(p.itemId);
                    if (!it) return null;
                    return (
                      <li key={p.itemId} className="flex items-center gap-2">
                        <Image
                          src={itemIconUrl(ddragonVersion, it.id)}
                          alt=""
                          width={24}
                          height={24}
                          className="rounded ring-1 ring-[var(--border)]"
                        />
                        <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--foreground)]">
                          {it.name}
                        </span>
                        <span className="shrink-0 text-[11px] text-[var(--muted)]">
                          {p.reasons.join(", ")}
                        </span>
                      </li>
                    );
                  })}
                </ol>
                {selectedGenerated.notes.map((n) => (
                  <p key={n} className="text-[11px] leading-snug text-[var(--muted)]">
                    {n}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-[var(--muted)]">
                Monta 5 lendários + bota pelos stats que o campeão aproveita.
              </p>
            )}
          </div>

          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="data-label">Seu histórico</p>
              {personal ? (
                <span className="text-[11px] tabular text-[var(--muted)]">
                  {personal.formedGames} de {personal.totalGames} jogos com build
                </span>
              ) : null}
            </div>
            {loadingRec ? null : !personal || personal.totalGames === 0 ? (
              <p className="text-[11px] text-[var(--muted)]">
                Nenhuma partida sua com {champ.name} na fila do perfil.
              </p>
            ) : (
              <>
                {typicalCandidate ? (
                  <button
                    type="button"
                    onClick={() => applyBuild(typicalCandidate)}
                    className={`w-full rounded-[var(--radius)] border px-2.5 py-2 text-left transition ${
                      selected?.id === typicalCandidate.id
                        ? "border-[var(--alttab)] bg-[var(--alttab)]/10"
                        : "border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <p className="text-sm font-medium text-[var(--foreground)]">
                      Sua build típica
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {typicalCandidate.items.map((id) => (
                        <Image
                          key={id}
                          src={itemIconUrl(ddragonVersion, id)}
                          alt={itemById.get(id)?.name ?? ""}
                          width={26}
                          height={26}
                          className="rounded ring-1 ring-[var(--border)]"
                        />
                      ))}
                    </div>
                  </button>
                ) : null}
                {personal.items.length ? (
                  <ul className="space-y-1">
                    {personal.items.slice(0, 8).map((s) => {
                      const it = itemById.get(s.itemId);
                      if (!it) return null;
                      return (
                        <li
                          key={s.itemId}
                          className="flex items-center gap-2 text-[12px]"
                        >
                          <Image
                            src={itemIconUrl(ddragonVersion, s.itemId)}
                            alt=""
                            width={22}
                            height={22}
                            className="rounded ring-1 ring-[var(--border)]"
                          />
                          <span className="min-w-0 flex-1 truncate text-[var(--foreground)]">
                            {it.name}
                          </span>
                          <span className="shrink-0 tabular text-[var(--muted-strong)]">
                            {Math.round(s.pickRate * 100)}%
                          </span>
                          <span className="w-16 shrink-0 text-right tabular text-[var(--muted)]">
                            {s.wr != null
                              ? `${Math.round(s.wr * 100)}% WR`
                              : `${s.games}j`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                <p className="text-[11px] leading-snug text-[var(--muted)]">
                  % = em quantas partidas você fechou o item. WR só com 8+ jogos.
                </p>
                {personal.notes.map((n) => (
                  <p key={n} className="text-[11px] leading-snug text-[var(--muted)]">
                    {n}
                  </p>
                ))}
              </>
            )}
          </div>

          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="data-label">Comunidade</p>
              {communitySummary && communitySummary.formedGames > 0 ? (
                <span className="text-[11px] tabular text-[var(--muted)]">
                  {communitySummary.formedGames} jogos
                  {communitySummary.patches.length
                    ? ` · patch ${communitySummary.patches.join("+")}`
                    : ""}
                </span>
              ) : null}
            </div>
            {communityBands.length > 1 ? (
              <div className="flex flex-wrap gap-1">
                {communityBands.map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => setCommunityBand(b.key)}
                    className={`rounded-[var(--radius)] px-2.5 py-1 text-[11px] font-medium ${
                      activeCommunityBand === b.key
                        ? "bg-[var(--alttab)] text-white"
                        : "bg-[var(--surface-2)] text-[var(--muted-strong)]"
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            ) : null}
            {loadingRec ? null : !communitySummary ||
              communitySummary.items.length === 0 ? (
              <>
                {(communitySummary?.notes.length
                  ? communitySummary.notes
                  : ["Ainda sem jogos de outros jogadores com este campeão."]
                ).map((n) => (
                  <p key={n} className="text-[11px] leading-snug text-[var(--muted)]">
                    {n}
                  </p>
                ))}
                {community?.crawler ? (
                  <p className="text-[10px] leading-snug text-[var(--muted)]">
                    {community.crawler.running
                      ? `Coletor ativo: ${community.crawler.matchesIngested} partidas da Riot + ${community.crawler.localMatchesIngested} suas nesta sessão${
                          community.crawler.paused
                            ? ` · pausado (${community.crawler.paused})`
                            : ""
                        }.`
                      : "Coletor desligado (COMMUNITY_CRAWLER=off)."}
                  </p>
                ) : null}
              </>
            ) : (
              <>
                {communityCandidate ? (
                  <button
                    type="button"
                    onClick={() => applyBuild(communityCandidate)}
                    className={`w-full rounded-[var(--radius)] border px-2.5 py-2 text-left transition ${
                      selected?.id === communityCandidate.id
                        ? "border-[var(--alttab)] bg-[var(--alttab)]/10"
                        : "border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <p className="text-sm font-medium text-[var(--foreground)]">
                      Build típica · {bandLabel(communitySummary.band)}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {communityCandidate.items.map((id) => (
                        <Image
                          key={id}
                          src={itemIconUrl(ddragonVersion, id)}
                          alt={itemById.get(id)?.name ?? ""}
                          width={26}
                          height={26}
                          className="rounded ring-1 ring-[var(--border)]"
                        />
                      ))}
                    </div>
                  </button>
                ) : null}
                <div className="flex justify-end gap-2 text-[10px] uppercase tracking-wide text-[var(--muted)]">
                  <span>Comun.</span>
                  <span className="w-12 text-right">Você</span>
                </div>
                <ul className="space-y-1">
                  {communitySummary.items.slice(0, 8).map((s) => {
                    const it = itemById.get(s.itemId);
                    if (!it) return null;
                    const mine = personalRate.get(s.itemId);
                    return (
                      <li key={s.itemId} className="flex items-center gap-2 text-[12px]">
                        <Image
                          src={itemIconUrl(ddragonVersion, s.itemId)}
                          alt=""
                          width={22}
                          height={22}
                          className="rounded ring-1 ring-[var(--border)]"
                        />
                        <span className="min-w-0 flex-1 truncate text-[var(--foreground)]">
                          {it.name}
                        </span>
                        <span className="shrink-0 tabular text-[var(--muted-strong)]">
                          {Math.round(s.pickRate * 100)}%
                        </span>
                        <span className="w-12 shrink-0 text-right tabular text-[var(--muted)]">
                          {mine != null ? `${Math.round(mine * 100)}%` : "—"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {gaps.theyBuild.length || gaps.youBuild.length ? (
                  <div className="space-y-1 rounded-[var(--radius)] bg-[var(--surface-2)] p-2 text-[11px] leading-snug">
                    {gaps.theyBuild.length ? (
                      <p className="text-[var(--foreground)]">
                        <span className="font-semibold">Eles fecham, você quase não:</span>{" "}
                        {gaps.theyBuild
                          .map((g) => `${itemById.get(g.itemId)?.name} (${g.them}% vs ${g.you}%)`)
                          .join(", ")}
                      </p>
                    ) : null}
                    {gaps.youBuild.length ? (
                      <p className="text-[var(--foreground)]">
                        <span className="font-semibold">Você fecha, eles quase não:</span>{" "}
                        {gaps.youBuild
                          .map((g) => `${itemById.get(g.itemId)?.name} (${g.you}% vs ${g.them}%)`)
                          .join(", ")}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <p className="text-[11px] leading-snug text-[var(--muted)]">
                  % = em quantas partidas com build formada o item foi fechado
                  {communitySummary.role ? ` (${communitySummary.role.toLowerCase()})` : ""}.
                </p>
                {communitySummary.notes.map((n) => (
                  <p key={n} className="text-[11px] leading-snug text-[var(--muted)]">
                    {n}
                  </p>
                ))}
              </>
            )}
          </div>

          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <p className="data-label">Contra um laner</p>
            <ChampionPicker
              champions={champions.filter((c) => c.id !== championId)}
              value={matchupEnemyId}
              onChange={setMatchupEnemyId}
              ddragonVersion={ddragonVersion}
              idToKey={idToKey}
              allowClear
              placeholder="Escolher inimigo"
              label="Contra um laner"
            />
            {matchupEnemyId != null ? (
              <MatchupCommunity
                championId={championId}
                enemyId={matchupEnemyId}
                enemyName={
                  champions.find((c) => c.id === matchupEnemyId)?.name ?? "inimigo"
                }
                role={personal?.role ?? communitySummary?.role ?? null}
                ddragonVersion={ddragonVersion}
                itemById={itemById}
                generalPickRate={
                  communitySummary?.items.length
                    ? new Map(communitySummary.items.map((s) => [s.itemId, s.pickRate]))
                    : undefined
                }
                useLabel="Aplicar"
                onUse={(ids) =>
                  applyBuild({
                    id: `vs:${matchupEnemyId}`,
                    label: `Comunidade vs ${
                      champions.find((c) => c.id === matchupEnemyId)?.name ?? "inimigo"
                    }`,
                    items: ids,
                  })
                }
              />
            ) : (
              <p className="text-[11px] leading-snug text-[var(--muted)]">
                Mostra o que outros jogadores fecham com este campeão contra o
                laner escolhido.
              </p>
            )}
          </div>

          {otherCandidates.length ? (
            <p className="border-t border-[var(--border)] pt-3 data-label">
              Referências e Arsenal
            </p>
          ) : null}
          <ul className="max-h-[28rem] space-y-2 overflow-y-auto pr-0.5">
            {otherCandidates.map((b) => {
              const active = selected?.id === b.id;
              return (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => applyBuild(b)}
                    className={`w-full rounded-[var(--radius)] border px-2.5 py-2 text-left transition ${
                      active
                        ? "border-[var(--alttab)] bg-[var(--alttab)]/10 ring-1 ring-[var(--alttab)]/35"
                        : "border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        {SOURCE_LABEL[b.source]}
                      </span>
                      <span className="text-[11px] tabular text-[var(--muted-strong)]">
                        {b.games > 0 ? `${b.games}j` : "—"}
                        {b.wr != null ? ` · ${Math.round(b.wr * 100)}%` : ""}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-sm font-medium text-[var(--foreground)]">
                      {b.label}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {b.items.map((id, idx) => {
                        const it = itemById.get(id);
                        return it ? (
                          <Image
                            key={`${b.id}-${id}-${idx}`}
                            src={itemIconUrl(ddragonVersion, id)}
                            alt={it.name}
                            width={26}
                            height={26}
                            className="rounded ring-1 ring-[var(--border)]"
                          />
                        ) : null;
                      })}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Board estilo client */}
        <div className="space-y-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] sm:p-5">
          {/* Topo: campeão */}
          <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] pb-4">
            <ChampionIcon
              ddragonVersion={ddragonVersion}
              championId={champ.id}
              nameOrKey={champ.key}
              idToKey={idToKey}
              keyToId={keyToId}
              width={72}
              height={72}
              className="rounded-[var(--radius)] ring-2 ring-[var(--border-strong)]"
            />
            <div className="min-w-0 flex-1">
              <p className="data-label">Campeão</p>
              <div className="mt-1">
                <ChampionPicker
                  champions={champions}
                  value={championId}
                  onChange={(id) => id != null && setChampionId(id)}
                  ddragonVersion={ddragonVersion}
                  idToKey={idToKey}
                  pinnedIds={pinnedChampionIds}
                  size="lg"
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <label className="text-xs text-[var(--muted-strong)]">
                  Nível{" "}
                  <span className="tabular font-semibold text-[var(--foreground)]">
                    {level}
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={18}
                    value={level}
                    onChange={(e) => setLevel(Number(e.target.value))}
                    className="ml-2 align-middle"
                  />
                </label>
                <label className="text-xs text-[var(--muted-strong)]">
                  Dummy armor
                  <input
                    type="number"
                    className="ml-1 w-16 rounded border border-[var(--border)] bg-[var(--surface-2)] px-1.5 py-0.5 tabular"
                    value={dummyArmor}
                    onChange={(e) => setDummyArmor(Number(e.target.value) || 0)}
                  />
                </label>
                <label className="text-xs text-[var(--muted-strong)]">
                  MR
                  <input
                    type="number"
                    className="ml-1 w-16 rounded border border-[var(--border)] bg-[var(--surface-2)] px-1.5 py-0.5 tabular"
                    value={dummyMr}
                    onChange={(e) => setDummyMr(Number(e.target.value) || 0)}
                  />
                </label>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={downloadItemSet}
                disabled={!filledIds.length}
              >
                Item set
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void copyItemSet()}
                disabled={!filledIds.length}
              >
                Copiar
              </Button>
            </div>
          </div>
          {copyMsg ? (
            <p className="text-xs text-[var(--success)]">{copyMsg}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius)] bg-[var(--surface-2)] px-3 py-2 ring-1 ring-[var(--border)]">
            <div className="min-w-0 flex-1 text-[12px]">
              <p className="text-[var(--foreground)]">
                {selectedBuild ? selectedBuild.label : "Build manual"}
                <span className="ml-2 tabular text-[var(--warn)]">
                  {goldTotal.toLocaleString("pt-BR")} ouro
                </span>
              </p>
              {baseline ? (
                <p className="text-[var(--muted-strong)]">
                  Comparando com: {baseline.label}
                  <span className="ml-2 tabular">
                    ({fmtDelta(goldTotal - baseGoldTotal) || "mesmo"} ouro)
                  </span>
                </p>
              ) : (
                <p className="text-[var(--muted)]">
                  Fixe uma base e troque itens para ver o que muda em cada atributo.
                </p>
              )}
            </div>
            {baseline ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setBaseline(null)}
              >
                Parar comparação
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={pinBaseline}
              disabled={!filledIds.length}
            >
              {baseline ? "Usar atual como base" : "Fixar como base"}
            </Button>
          </div>
          {baseline ? (
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-[11px] text-[var(--muted)]">Base:</span>
              {baseline.items.map((id, idx) => (
                <Image
                  key={`base-${id}-${idx}`}
                  src={itemIconUrl(ddragonVersion, id)}
                  alt={itemById.get(id)?.name ?? ""}
                  width={22}
                  height={22}
                  className={`rounded ring-1 ${
                    filledIds.includes(id)
                      ? "ring-[var(--border)] opacity-60"
                      : "ring-[var(--danger)]"
                  }`}
                />
              ))}
            </div>
          ) : null}

          {/* Atributos + itens lado a lado; skills em faixa larga abaixo */}
          <div className="grid gap-4 lg:grid-cols-[minmax(11rem,14rem)_minmax(0,1fr)] lg:items-start">
            {/* Atributos */}
            <div className="rounded-[var(--radius)] bg-[var(--surface-2)] p-3 ring-1 ring-[var(--border)]">
              <p className="data-label mb-2">Atributos</p>
              {calc ? (
                <ul className="space-y-1.5 text-sm tabular text-[var(--muted-strong)]">
                  {(
                    [
                      ["HP", calc.totals.hp, baseCalc?.totals.hp, 0],
                      ["AD", calc.totals.ad, baseCalc?.totals.ad, 0],
                      ["AP", calc.totals.ap, baseCalc?.totals.ap, 0],
                      ["Armadura", calc.totals.armor, baseCalc?.totals.armor, 0],
                      ["RM", calc.totals.mr, baseCalc?.totals.mr, 0],
                      ["Vel. ataque", calc.totals.attackSpeed, baseCalc?.totals.attackSpeed, 2],
                      ["Crítico %", calc.totals.crit * 100, baseCalc ? baseCalc.totals.crit * 100 : undefined, 0],
                      ["Aceleração", calc.totals.abilityHaste, baseCalc?.totals.abilityHaste, 0],
                      ["Letalidade", calc.totals.lethality, baseCalc?.totals.lethality, 0],
                      ["Pen. mágica", calc.totals.magicPenFlat, baseCalc?.totals.magicPenFlat, 0],
                      ["Vel. mov.", calc.totals.moveSpeed, baseCalc?.totals.moveSpeed, 0],
                    ] as const
                  ).map(([label, value, base, digits]) => {
                    const delta = base != null ? fmtDelta(value - base, digits) : "";
                    return (
                      <li key={label} className="flex items-baseline gap-2">
                        <span className="flex-1">{label}</span>
                        {delta ? (
                          <span
                            className={`text-[11px] ${
                              value > (base ?? 0)
                                ? "text-[var(--success)]"
                                : "text-[var(--danger)]"
                            }`}
                          >
                            {delta}
                          </span>
                        ) : null}
                        <span className="font-semibold text-[var(--foreground)]">
                          {fmt(value, digits)}
                        </span>
                      </li>
                    );
                  })}
                  <li className="mt-2 border-t border-[var(--border)] pt-2">
                    <p className="data-label">Ataque básico vs dummy</p>
                    <p className="mt-0.5 text-lg font-semibold text-[var(--foreground)]">
                      {fmt(calc.aaDpsPhysical, 0)}
                      <span className="ml-1 text-xs font-normal text-[var(--muted)]">
                        DPS
                      </span>
                      {baseCalc ? (
                        <span
                          className={`ml-2 text-xs font-normal ${
                            calc.aaDpsPhysical >= baseCalc.aaDpsPhysical
                              ? "text-[var(--success)]"
                              : "text-[var(--danger)]"
                          }`}
                        >
                          {fmtDelta(calc.aaDpsPhysical - baseCalc.aaDpsPhysical)}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-[11px] text-[var(--muted)]">
                      {fmt(calc.aaDamagePerHit, 0)} por acerto
                    </p>
                  </li>
                </ul>
              ) : (
                <p className="text-xs text-[var(--muted)]">—</p>
              )}
            </div>

            {/* Itens 3x2 + detalhe colado */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <div className="shrink-0">
                <p className="data-label mb-2">Itens</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {slots.map((id, idx) => {
                    const it = id != null ? itemById.get(id) : null;
                    const firstEmpty =
                      nextSpikeId != null &&
                      id == null &&
                      slots.findIndex((s) => s == null) === idx;
                    return (
                      <button
                        key={`slot-${idx}`}
                        type="button"
                        onClick={() => {
                          setActiveSlot(activeSlot === idx ? null : idx);
                          if (id != null) setHoverItemId(id);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setSlotItem(idx, null);
                        }}
                        onMouseEnter={() => {
                          if (id != null) setHoverItemId(id);
                        }}
                        className={`flex h-[4.25rem] w-[4.25rem] items-center justify-center rounded-sm border bg-[var(--surface-2)] ${
                          activeSlot === idx
                            ? "border-[var(--alttab)] ring-2 ring-[var(--alttab)]/40"
                            : firstEmpty
                              ? "border-dashed border-[var(--alttab)]"
                              : "border-[var(--border-strong)]"
                        }`}
                        aria-label={it?.name ?? `Slot ${idx + 1}`}
                      >
                        {it ? (
                          <Image
                            src={itemIconUrl(ddragonVersion, it.id)}
                            alt={it.name}
                            width={58}
                            height={58}
                            className="rounded-sm"
                          />
                        ) : (
                          <span className="text-lg text-[var(--muted)]">+</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[10px] text-[var(--muted)]">
                  Clique escolhe o slot · direito limpa · itens na Loja
                </p>
              </div>

              <div className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] p-3">
                {detailItem ? (
                  <>
                    <div className="flex items-start gap-2">
                      <Image
                        src={itemIconUrl(ddragonVersion, detailItem.id)}
                        alt=""
                        width={40}
                        height={40}
                        className="rounded-sm ring-1 ring-[var(--border)]"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--foreground)]">
                          {detailItem.name}
                        </p>
                        <p className="text-[11px] text-[var(--warn)]">
                          {detailItem.gold.toLocaleString("pt-BR")} ouro
                        </p>
                      </div>
                    </div>
                    {formatItemStatLines(detailItem.stats).length ? (
                      <ul className="mt-2 space-y-0.5 text-[12px] text-[var(--success)]">
                        {formatItemStatLines(detailItem.stats).map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    ) : null}
                    {detailItem.description ? (
                      <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-line text-[12px] leading-snug text-[var(--muted-strong)]">
                        {detailItem.description}
                      </p>
                    ) : (
                      <p className="mt-2 text-[11px] text-[var(--muted)]">
                        Sem texto longo no catálogo — stats acima.
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-[var(--muted)]">
                    Passe o mouse num item (slot ou Loja) para ver ouro, stats
                    e descrição aqui.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Skills — faixa completa, dano legível */}
          <div className="rounded-[var(--radius)] bg-[var(--surface-2)] p-3 ring-1 ring-[var(--border)]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="data-label">Habilidades</p>
              <div className="flex flex-wrap gap-2">
                {(["Q", "W", "E", "R"] as const).map((slot) => (
                  <label
                    key={slot}
                    className="text-[11px] text-[var(--muted-strong)]"
                  >
                    {slot}
                    <input
                      type="number"
                      min={1}
                      max={slot === "R" ? 3 : 5}
                      value={ranks[slot]}
                      onChange={(e) =>
                        setRanks((r) => ({
                          ...r,
                          [slot]: Number(e.target.value) || 1,
                        }))
                      }
                      className="ml-1 w-10 rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5"
                    />
                  </label>
                ))}
              </div>
            </div>
            {!abilities ? (
              <p className="text-xs text-[var(--muted)]">
                Coeficientes indisponíveis.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {skillRows.map((s) => {
                  if (s.slot === "P") return null;
                  const fromApi = abilityIcons[s.slot];
                  const iconSrc = fromApi
                    ? championAbilityIconUrl(
                        ddragonVersion,
                        fromApi.image,
                        fromApi.kind,
                      )
                    : championAbilityIconUrl(
                        ddragonVersion,
                        `${champ.key}${s.slot}.png`,
                        "spell",
                      );
                  return (
                    <div
                      key={s.slot}
                      className="rounded-[var(--radius)] bg-[var(--surface)] p-3 ring-1 ring-[var(--border)]"
                    >
                      <div className="flex items-start gap-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={iconSrc}
                          alt={s.name}
                          width={52}
                          height={52}
                          className="h-[52px] w-[52px] shrink-0 rounded-sm ring-1 ring-[var(--border-strong)]"
                          onError={(e) => {
                            const el = e.currentTarget;
                            el.style.display = "none";
                            const fallback = el.nextElementSibling;
                            if (fallback instanceof HTMLElement) {
                              fallback.style.display = "flex";
                            }
                          }}
                        />
                        <span
                          className="hidden h-[52px] w-[52px] shrink-0 items-center justify-center rounded-sm bg-[var(--surface-2)] text-sm font-bold text-[var(--muted)] ring-1 ring-[var(--border)]"
                          aria-hidden
                        >
                          {s.slot}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                            {s.slot}
                          </p>
                          <p className="text-sm font-semibold leading-snug text-[var(--foreground)]">
                            {s.name}
                          </p>
                          {s.damaging ? (
                            <p className="mt-1 tabular text-xl font-semibold text-[var(--alttab)]">
                              ~{fmt(s.totalMitigated ?? 0, 0)}
                              <span className="ml-1 text-xs font-normal text-[var(--muted)]">
                                vs dummy
                              </span>
                              {baseSkillBySlot.has(s.slot) ? (
                                <span
                                  className={`ml-2 text-xs font-medium ${
                                    (s.totalMitigated ?? 0) >=
                                    (baseSkillBySlot.get(s.slot) ?? 0)
                                      ? "text-[var(--success)]"
                                      : "text-[var(--danger)]"
                                  }`}
                                >
                                  {fmtDelta(
                                    (s.totalMitigated ?? 0) -
                                      (baseSkillBySlot.get(s.slot) ?? 0),
                                  )}
                                </span>
                              ) : null}
                            </p>
                          ) : (
                            <p className="mt-1 text-[11px] text-[var(--muted)]">
                              sem dano numérico
                            </p>
                          )}
                        </div>
                      </div>
                      {s.lines.length ? (
                        <ul className="mt-3 space-y-1.5 border-t border-[var(--border)] pt-2">
                          {s.lines.slice(0, 3).map((line) => (
                            <li
                              key={`${s.slot}-${line.attribute}`}
                              className="text-[12px] leading-snug text-[var(--muted-strong)]"
                            >
                              <span className="font-medium text-[var(--foreground)]">
                                {line.attribute}
                              </span>
                              <span className="tabular">
                                {" "}
                                · raw {fmt(line.raw, 0)}
                                {line.mitigated != null
                                  ? ` → ${fmt(line.mitigated, 0)}`
                                  : ""}
                              </span>
                              {line.damageType !== "unknown" ? (
                                <span className="text-[var(--muted)]">
                                  {" "}
                                  · {line.damageType}
                                </span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {nextSpikeItem ? (
            <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-[var(--alttab)]/30 bg-[var(--alttab)]/8 px-3 py-2">
              <Image
                src={itemIconUrl(ddragonVersion, nextSpikeItem.id)}
                alt=""
                width={32}
                height={32}
                className="rounded ring-1 ring-[var(--alttab)]/40"
              />
              <div className="min-w-0">
                <p className="data-label">Próximo spike</p>
                <p className="text-sm font-medium text-[var(--foreground)]">
                  {nextSpikeItem.name}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="ml-auto"
                onClick={() => {
                  const empty = slots.findIndex((s) => s == null);
                  if (empty >= 0) setSlotItem(empty, nextSpikeItem.id);
                }}
              >
                Colocar no slot
              </Button>
            </div>
          ) : null}

          <p className="text-[10px] text-[var(--muted)]">
            Skills via Meraki (sem passivas de item). Salvar item set em{" "}
            <code className="text-[var(--muted-strong)]">
              {itemSetInstallPath(champ.key)}
            </code>
          </p>
        </div>

        {/* Loja — sempre visível; 3ª coluna em telas largas */}
        <aside className="space-y-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-sm)] lg:col-span-2 xl:sticky xl:top-4 xl:col-span-1 xl:max-h-[calc(100vh-2rem)] xl:self-start xl:overflow-hidden">
          <div className="flex items-baseline justify-between gap-2">
            <p className="data-label">Loja</p>
            <span className="text-[11px] text-[var(--muted-strong)]">
              {activeSlot != null
                ? `Trocando slot ${activeSlot + 1}`
                : slots.some((s) => s == null)
                  ? `Entra no slot ${slots.findIndex((s) => s == null) + 1}`
                  : "Clique num slot para trocar"}
            </span>
          </div>
          <input
            value={itemQuery}
            onChange={(e) => setItemQuery(e.target.value)}
            placeholder="Buscar item…"
            aria-label="Buscar item"
            className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm outline-none focus:border-[var(--alttab)]"
          />
          <div className="flex flex-wrap gap-1">
            {SHOP_KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => setShopKind(k.id)}
                className={`rounded-[var(--radius)] px-2 py-1 text-[11px] font-medium ${
                  shopKind === k.id
                    ? "bg-[var(--alttab)] text-white"
                    : "bg-[var(--surface-2)] text-[var(--muted-strong)] ring-1 ring-[var(--border)]"
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            {SHOP_STATS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setShopStat(shopStat === s.id ? null : s.id)}
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  shopStat === s.id
                    ? "bg-[var(--foreground)] text-[var(--surface)]"
                    : "text-[var(--muted-strong)] ring-1 ring-[var(--border)] hover:ring-[var(--border-strong)]"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          {shopMsg ? (
            <p className="text-[11px] text-[var(--warn)]">{shopMsg}</p>
          ) : null}
          {activeSlot != null && slots[activeSlot] != null ? (
            <button
              type="button"
              onClick={() => setSlotItem(activeSlot, null)}
              className="text-[11px] text-[var(--danger)] hover:underline"
            >
              Esvaziar slot {activeSlot + 1}
            </button>
          ) : null}
          <ul
            className="grid max-h-[26rem] grid-cols-5 gap-1 overflow-y-auto pr-0.5 sm:grid-cols-8 lg:grid-cols-10 xl:max-h-[calc(100vh-17rem)] xl:grid-cols-5"
            onMouseLeave={() => setHoverItemId(null)}
          >
            {filteredItems.map((it) => {
              const owned = filledIds.includes(it.id);
              return (
                <li key={it.id}>
                  <button
                    type="button"
                    title={`${it.name} · ${it.gold.toLocaleString("pt-BR")} ouro`}
                    aria-label={`${it.name}, ${it.gold} ouro${owned ? ", já na build" : ""}`}
                    onClick={() => placeFromShop(it.id)}
                    onMouseEnter={() => setHoverItemId(it.id)}
                    className={`group flex w-full flex-col items-center rounded p-0.5 transition hover:bg-[var(--surface-2)] ${
                      owned ? "opacity-40" : ""
                    }`}
                  >
                    <Image
                      src={itemIconUrl(ddragonVersion, it.id)}
                      alt={it.name}
                      width={44}
                      height={44}
                      className="rounded-sm ring-1 ring-[var(--border)] group-hover:ring-[var(--alttab)]"
                    />
                    <span className="mt-0.5 text-[10px] tabular text-[var(--warn)]">
                      {it.gold}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {filteredItems.length === 0 ? (
            <p className="text-[11px] text-[var(--muted)]">Nenhum item com esse filtro.</p>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
