"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  championAbilityIconUrl,
  formatItemStatLines,
  itemIconUrl,
  type ChampionAbilityIcons,
  type ChampionStatsEntry,
  type ItemCatalogEntry,
} from "@/lib/ddragon";
import { calculateBuild } from "@/lib/arsenal/buildCalc";
import { calculateSkillDamage } from "@/lib/arsenal/skillDamage";
import type { ChampionAbilities } from "@/lib/arsenal/merakiAbilities";
import type {
  BuildArchetype,
  MetaCacheInfo,
  RecommendedBuild,
} from "@/lib/arsenal/recommendBuild";
import {
  buildItemSetJson,
  itemSetFileName,
  itemSetInstallPath,
} from "@/lib/arsenal/itemSetExport";
import type { MetaBand, MetaChampionResult } from "@/lib/meta/types";
import type { RankedDivision, RankedTier } from "@/lib/riot/types";
import { ChampionIcon } from "./ChampionIcon";
import { Button } from "@/components/ui";

const ARCHETYPES: { id: BuildArchetype; label: string }[] = [
  { id: "general", label: "Geral" },
  { id: "damage", label: "Dano" },
  { id: "bruiser", label: "Bruiser" },
  { id: "tank", label: "Tank" },
];

const SOURCE_LABEL: Record<RecommendedBuild["source"], string> = {
  personal: "Histórico",
  saved: "Arsenal",
  reference: "Ref",
  meta: "Meta",
  empty: "—",
};

const META_TIERS: { id: RankedTier; label: string }[] = [
  { id: "IRON", label: "Ferro" },
  { id: "BRONZE", label: "Bronze" },
  { id: "SILVER", label: "Prata" },
  { id: "GOLD", label: "Ouro" },
  { id: "PLATINUM", label: "Platina" },
  { id: "EMERALD", label: "Esmeralda" },
  { id: "DIAMOND", label: "Diamante" },
  { id: "MASTER", label: "Mestre" },
  { id: "GRANDMASTER", label: "GM" },
  { id: "CHALLENGER", label: "Challenger" },
];

const META_DIVISIONS: RankedDivision[] = ["IV", "III", "II", "I"];

const APEX_TIERS = new Set<RankedTier>([
  "MASTER",
  "GRANDMASTER",
  "CHALLENGER",
]);

type Props = {
  champions: ChampionStatsEntry[];
  items: ItemCatalogEntry[];
  ddragonVersion: string;
  idToKey: Record<number, string>;
  /** Plataforma Riot do perfil (ex.: br1) — necessária para buscar meta. */
  platform?: string;
  /** Elo solo atual do perfil — default do filtro PEER. */
  defaultTier?: RankedTier | null;
  defaultDivision?: RankedDivision | null;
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

function metaResultToCandidates(meta: MetaChampionResult): RecommendedBuild[] {
  const out: RecommendedBuild[] = [];
  for (const b of meta.builds ?? []) {
    if (!b.items?.length) continue;
    const fp = b.fingerprint || b.items.join("-");
    out.push({
      id: `meta:${fp}:general`,
      archetype: "general",
      items: b.items.slice(0, 6),
      source: "meta",
      label: `Meta ${meta.band}${
        meta.band === "PEER" && meta.tier
          ? ` ${meta.tier}${meta.division && meta.division !== "-" ? ` ${meta.division}` : ""}`
          : " HIGH"
      } · ${b.games}j`,
      games: b.games,
      wr: b.wr,
      score: 0,
    });
  }
  for (const m of meta.monos ?? []) {
    if (!m.topBuild?.items?.length) continue;
    const fp = m.topBuild.fingerprint || m.topBuild.items.join("-");
    out.push({
      id: `meta-mono:${fp}:general`,
      archetype: "general",
      items: m.topBuild.items.slice(0, 6),
      source: "meta",
      label: `Mono meta · ${m.label}`,
      games: m.topBuild.games,
      wr: m.topBuild.wr,
      score: 0,
    });
  }
  return out;
}

export function BuildCalculatorPanel({
  champions,
  items,
  ddragonVersion,
  idToKey,
  platform = "br1",
  defaultTier = null,
  defaultDivision = null,
}: Props) {
  const [championId, setChampionId] = useState<number>(
    champions.find((c) => c.key === "Yorick")?.id ?? champions[0]?.id ?? 0,
  );
  const [level, setLevel] = useState(13);
  const [filter, setFilter] = useState<BuildArchetype | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [slots, setSlots] = useState<(number | null)[]>([
    null,
    null,
    null,
    null,
    null,
    null,
  ]);
  const [itemQuery, setItemQuery] = useState("");
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [dummyArmor, setDummyArmor] = useState(100);
  const [dummyMr, setDummyMr] = useState(60);
  const [ranks, setRanks] = useState({ Q: 5, W: 5, E: 5, R: 3 });
  const [recs, setRecs] = useState<Record<
    BuildArchetype,
    RecommendedBuild
  > | null>(null);
  const [candidates, setCandidates] = useState<RecommendedBuild[]>([]);
  const [metaInfo, setMetaInfo] = useState<MetaCacheInfo | null>(null);
  const [abilities, setAbilities] = useState<ChampionAbilities | null>(null);
  const [abilityIcons, setAbilityIcons] = useState<ChampionAbilityIcons>({});
  const [hoverItemId, setHoverItemId] = useState<number | null>(null);
  const [loadingRec, setLoadingRec] = useState(false);
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [metaMsg, setMetaMsg] = useState<string | null>(null);
  const [copyMsg, setCopyMsg] = useState<string | null>(null);

  const initialPeer =
    defaultTier && !APEX_TIERS.has(defaultTier) ? "PEER" : "HIGH";
  const [metaBand, setMetaBand] = useState<MetaBand>(
    initialPeer as MetaBand,
  );
  const [metaTier, setMetaTier] = useState<RankedTier>(
    defaultTier && META_TIERS.some((t) => t.id === defaultTier)
      ? defaultTier
      : "EMERALD",
  );
  const [metaDivision, setMetaDivision] = useState<RankedDivision>(
    defaultDivision && META_DIVISIONS.includes(defaultDivision)
      ? defaultDivision
      : "II",
  );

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

  const applyBuild = useCallback((build: RecommendedBuild) => {
    setSelectedId(build.id);
    setSlots(slotsFromItems(build.items));
    setActiveSlot(null);
    setItemQuery("");
  }, []);

  const loadRecommend = useCallback(
    async (id: number, key: string) => {
      setLoadingRec(true);
      setLoadError(null);
      setSelectedId(null);
      setSlots([null, null, null, null, null, null]);
      try {
        const params = new URLSearchParams({
          championId: String(id),
          championKey: key,
          metaBand,
        });
        if (metaBand === "PEER") {
          params.set("metaTier", metaTier);
          params.set("metaDivision", metaDivision);
        }
        const res = await fetch(`/api/arsenal/recommend?${params}`);
        const data = (await res.json()) as {
          recommendations?: Record<BuildArchetype, RecommendedBuild>;
          candidates?: RecommendedBuild[];
          meta?: MetaCacheInfo;
          abilities?: ChampionAbilities | null;
          abilityIcons?: ChampionAbilityIcons;
          error?: string;
        };
        if (!res.ok) {
          setRecs(null);
          setCandidates([]);
          setMetaInfo(null);
          setAbilities(null);
          setAbilityIcons({});
          setLoadError(data.error ?? "Falha ao carregar builds");
          return;
        }
        setRecs(data.recommendations ?? null);
        const list = data.candidates ?? [];
        setCandidates(list);
        setMetaInfo(data.meta ?? null);
        setAbilities(data.abilities ?? null);
        // Garante QWER mesmo se a API omitir abilityIcons.
        const icons = { ...(data.abilityIcons ?? {}) };
        for (const slot of ["Q", "W", "E", "R"] as const) {
          if (!icons[slot]) {
            icons[slot] = { image: `${key}${slot}.png`, kind: "spell" };
          }
        }
        setAbilityIcons(icons);
        // Não auto-aplica — usuário escolhe na lista.
        if (list.length === 0) {
          setLoadError(
            "Nenhuma build encontrada para este champ (histórico/meta/refs/Arsenal).",
          );
        }
      } catch {
        setRecs(null);
        setCandidates([]);
        setMetaInfo(null);
        setAbilities(null);
        setAbilityIcons({});
        setLoadError("Falha de rede ao carregar builds");
      } finally {
        setLoadingRec(false);
      }
    },
    [metaBand, metaTier, metaDivision],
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

  async function generateMeta() {
    if (!champ || fetchingMeta) return;
    setFetchingMeta(true);
    setMetaMsg(null);
    try {
      const params = new URLSearchParams({
        championId: String(champ.id),
        region: platform,
        band: metaBand,
        force: "1",
      });
      if (metaBand === "PEER") {
        params.set("tier", metaTier);
        params.set("division", APEX_TIERS.has(metaTier) ? "I" : metaDivision);
      }
      const res = await fetch(`/api/meta/champion?${params}`);
      const data = (await res.json()) as {
        error?: string;
        meta?: MetaChampionResult;
      };
      if (!res.ok) {
        setMetaMsg(data.error ?? "Falha ao gerar meta");
        return;
      }
      const meta = data.meta;
      if (!meta) {
        setMetaMsg("Resposta sem meta.");
        return;
      }
      const fromMeta = metaResultToCandidates(meta);
      const games = meta.sampleGames ?? 0;
      if (fromMeta.length === 0) {
        setMetaMsg(
          meta.note ||
            "Amostra vazia neste elo/janela. Troque o filtro (ex.: PEER no seu elo) e gere de novo.",
        );
      } else {
        const eloBit =
          metaBand === "HIGH"
            ? "HIGH"
            : `${metaTier}${APEX_TIERS.has(metaTier) ? "" : ` ${metaDivision}`}`;
        setMetaMsg(
          `Meta ${eloBit}: ${fromMeta.length} build(s) · ${games}j · ${meta.samplePlayers} players`,
        );
        setCandidates((prev) => {
          const withoutMeta = prev.filter((c) => c.source !== "meta");
          return [...fromMeta, ...withoutMeta];
        });
        setMetaInfo({
          present: true,
          band: meta.band,
          sampleGames: meta.sampleGames,
          samplePlayers: meta.samplePlayers,
          updatedAt: new Date().toISOString(),
          weak: games < 3,
        });
        setLoadError(null);
      }
      // Recarrega também histórico/recs com o filtro de meta atual.
      await loadRecommend(champ.id, champ.key);
    } catch {
      setMetaMsg("Falha de rede ao gerar meta (rate limit comum).");
    } finally {
      setFetchingMeta(false);
    }
  }

  useEffect(() => {
    if (!champ) return;
    void loadRecommend(champ.id, champ.key);
  }, [champ?.id, champ?.key, loadRecommend]);

  const needsDivision = metaBand === "PEER" && !APEX_TIERS.has(metaTier);

  const filledIds = slots.filter((id): id is number => id != null && id > 0);

  const calc = useMemo(() => {
    if (!champ) return null;
    return calculateBuild({
      champBase: champ.stats,
      level,
      itemIds: filledIds,
      itemCatalog: items,
      dummyArmor,
      dummyMr,
    });
  }, [champ, level, filledIds, items, dummyArmor, dummyMr]);

  const skillRows = useMemo(() => {
    if (!calc || !abilities) return [];
    return calculateSkillDamage({
      abilities,
      totals: calc.totals,
      baseAd: calc.base.ad,
      ranks,
      dummyArmor,
      dummyMr,
    });
  }, [calc, abilities, ranks, dummyArmor, dummyMr]);

  const filteredItems = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    if (!q) return items.slice(0, 40);
    return items
      .filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          i.tags.some((t) => t.toLowerCase().includes(q)),
      )
      .slice(0, 40);
  }, [items, itemQuery]);

  const visibleCandidates = useMemo(() => {
    if (filter === "all") return candidates;
    const preferred = recs?.[filter];
    if (!preferred?.items.length) return candidates;
    const prefFp = preferred.items.join("-");
    const rest = candidates.filter((c) => c.items.join("-") !== prefFp);
    // Arquétipo: coloca a pick do filtro no topo, sem inventar builds.
    return [
      { ...preferred, id: preferred.id },
      ...rest,
    ];
  }, [candidates, filter, recs]);

  const selectedBuild =
    candidates.find((c) => c.id === selectedId) ??
    (selectedId && recs
      ? Object.values(recs).find((r) => r.id === selectedId)
      : null) ??
    null;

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
    try {
      await navigator.clipboard.writeText(JSON.stringify(json, null, 2));
      setCopyMsg("JSON copiado.");
      window.setTimeout(() => setCopyMsg(null), 2000);
    } catch {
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
      <div className="grid gap-4 xl:grid-cols-[minmax(15rem,20rem)_minmax(0,1fr)]">
        {/* Builds + meta */}
        <aside className="space-y-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-sm)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="data-label">Builds</p>
            {loadingRec ? (
              <span className="text-[11px] text-[var(--muted)]">Carregando…</span>
            ) : (
              <span className="text-[11px] text-[var(--muted)]">
                {visibleCandidates.length} opção
                {visibleCandidates.length === 1 ? "" : "ões"}
              </span>
            )}
          </div>

          <div className="space-y-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-2">
            <p className="data-label">Filtro de meta</p>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setMetaBand("PEER")}
                className={`rounded-[var(--radius)] px-2.5 py-1 text-[11px] font-medium ${
                  metaBand === "PEER"
                    ? "bg-[var(--alttab)] text-white"
                    : "bg-[var(--surface)] text-[var(--muted-strong)]"
                }`}
              >
                Elo específico
              </button>
              <button
                type="button"
                onClick={() => setMetaBand("HIGH")}
                className={`rounded-[var(--radius)] px-2.5 py-1 text-[11px] font-medium ${
                  metaBand === "HIGH"
                    ? "bg-[var(--alttab)] text-white"
                    : "bg-[var(--surface)] text-[var(--muted-strong)]"
                }`}
              >
                Altos elos
              </button>
            </div>
            {metaBand === "PEER" ? (
              <div className="flex flex-wrap gap-2">
                <label className="text-[11px]">
                  <span className="data-label">Tier</span>
                  <select
                    className="mt-1 block rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs"
                    value={metaTier}
                    onChange={(e) => setMetaTier(e.target.value as RankedTier)}
                  >
                    {META_TIERS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                {needsDivision ? (
                  <label className="text-[11px]">
                    <span className="data-label">Divisão</span>
                    <select
                      className="mt-1 block rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs"
                      value={metaDivision}
                      onChange={(e) =>
                        setMetaDivision(e.target.value as RankedDivision)
                      }
                    >
                      {META_DIVISIONS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={fetchingMeta}
              onClick={() => void generateMeta()}
            >
              {fetchingMeta ? "Gerando meta…" : "Gerar meta"}
            </Button>
            {metaMsg ? (
              <p className="text-[11px] text-[var(--muted-strong)]">{metaMsg}</p>
            ) : (
              <p className="text-[10px] text-[var(--muted)]">
                {metaInfo?.present
                  ? `Cache ${metaInfo.band} · ${metaInfo.sampleGames}j`
                  : "Sem cache neste filtro"}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setFilter("all")}
              className={`rounded-[var(--radius)] px-2.5 py-1 text-[11px] font-medium ${
                filter === "all"
                  ? "bg-[var(--alttab)] text-white"
                  : "bg-[var(--surface-2)] text-[var(--muted-strong)]"
              }`}
            >
              Todas
            </button>
            {ARCHETYPES.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setFilter(a.id)}
                className={`rounded-[var(--radius)] px-2.5 py-1 text-[11px] font-medium ${
                  filter === a.id
                    ? "bg-[var(--alttab)] text-white"
                    : "bg-[var(--surface-2)] text-[var(--muted-strong)]"
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>

          {loadError && !visibleCandidates.length ? (
            <p className="text-xs text-[var(--muted-strong)]">{loadError}</p>
          ) : null}

          <ul className="max-h-[32rem] space-y-2 overflow-y-auto pr-0.5">
            {visibleCandidates.map((b) => {
              const active = selectedId === b.id;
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
              <select
                className="mt-1 w-full max-w-xs rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-base font-semibold text-[var(--foreground)]"
                value={championId}
                onChange={(e) => setChampionId(Number(e.target.value))}
              >
                {champions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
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
          {selectedBuild ? (
            <p className="text-[11px] text-[var(--muted-strong)]">
              Base: {selectedBuild.label}
            </p>
          ) : (
            <p className="text-[11px] text-[var(--muted)]">
              Selecione uma build à esquerda para preencher os slots.
            </p>
          )}

          {/* Atributos + itens lado a lado; skills em faixa larga abaixo */}
          <div className="grid gap-4 lg:grid-cols-[minmax(11rem,14rem)_minmax(0,1fr)] lg:items-start">
            {/* Atributos */}
            <div className="rounded-[var(--radius)] bg-[var(--surface-2)] p-3 ring-1 ring-[var(--border)]">
              <p className="data-label mb-2">Atributos</p>
              {calc ? (
                <ul className="space-y-1.5 text-sm tabular text-[var(--muted-strong)]">
                  {(
                    [
                      ["HP", fmt(calc.totals.hp)],
                      ["AD", fmt(calc.totals.ad, 1)],
                      ["AP", fmt(calc.totals.ap, 0)],
                      ["Armor", fmt(calc.totals.armor, 1)],
                      ["MR", fmt(calc.totals.mr, 1)],
                      ["AS", fmt(calc.totals.attackSpeed, 3)],
                      ["Crit", `${fmt(calc.totals.crit * 100, 0)}%`],
                      ["MS", fmt(calc.totals.moveSpeed, 0)],
                      ["AH", fmt(calc.totals.abilityHaste, 0)],
                    ] as const
                  ).map(([label, value]) => (
                    <li key={label} className="flex justify-between gap-2">
                      <span>{label}</span>
                      <span className="font-semibold text-[var(--foreground)]">
                        {value}
                      </span>
                    </li>
                  ))}
                  <li className="mt-2 border-t border-[var(--border)] pt-2">
                    <p className="data-label">AA vs dummy</p>
                    <p className="mt-0.5 text-lg font-semibold text-[var(--foreground)]">
                      {fmt(calc.aaDpsPhysical, 0)}
                      <span className="ml-1 text-xs font-normal text-[var(--muted)]">
                        DPS · {fmt(calc.aaDamagePerHit, 0)}/hit
                      </span>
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
                  Clique troca · direito limpa · hover detalha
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
                    Passe o mouse ou clique em um item da grade para ver ouro,
                    stats e descrição ao lado.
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

          {activeSlot != null ? (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <p className="data-label mb-2">
                Trocar slot {activeSlot + 1}
              </p>
              <input
                value={itemQuery}
                onChange={(e) => setItemQuery(e.target.value)}
                placeholder="Buscar item…"
                className="mb-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
              />
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                <button
                  type="button"
                  className="rounded px-2 py-1 text-xs text-[var(--danger)]"
                  onClick={() => setSlotItem(activeSlot, null)}
                >
                  Remover
                </button>
                {filteredItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => setSlotItem(activeSlot, it.id)}
                    onMouseEnter={() => setHoverItemId(it.id)}
                    onMouseLeave={() => setHoverItemId(null)}
                    className="flex items-center gap-1 rounded bg-[var(--surface)] px-1.5 py-1 text-left text-xs hover:ring-1 hover:ring-[var(--border-strong)]"
                  >
                    <Image
                      src={itemIconUrl(ddragonVersion, it.id)}
                      alt=""
                      width={24}
                      height={24}
                      className="rounded"
                    />
                    {it.name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <p className="text-[10px] text-[var(--muted)]">
            Skills via Meraki (sem passivas de item). Salvar item set em{" "}
            <code className="text-[var(--muted-strong)]">
              {itemSetInstallPath(champ.key)}
            </code>
          </p>
        </div>
      </div>
    </section>
  );
}
