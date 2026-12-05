"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { itemIconUrl, type ItemCatalogEntry } from "@/lib/ddragon";
import type { CommunityItemsSummary } from "@/lib/meta/community";

type Props = {
  championId: number;
  enemyId: number;
  enemyName: string;
  role: string | null;
  ddragonVersion: string;
  itemById: Map<number, ItemCatalogEntry>;
  /** Pick rate da comunidade geral (mesmo campeão) para mostrar o que muda no confronto. */
  generalPickRate?: Map<number, number>;
  onUse?: (items: number[]) => void;
  useLabel?: string;
};

type Loaded = { key: string; matchup: CommunityItemsSummary | null; error: string | null };

/** Diferença de pick rate que vale destacar (confronto vs geral). */
const SHIFT = 0.15;

export function MatchupCommunity({
  championId,
  enemyId,
  enemyName,
  role,
  ddragonVersion,
  itemById,
  generalPickRate,
  onUse,
  useLabel = "Usar estes itens",
}: Props) {
  const key = `${championId}:${enemyId}:${role ?? ""}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({
      championId: String(championId),
      enemyId: String(enemyId),
    });
    if (role) params.set("role", role);
    fetch(`/api/arsenal/matchup?${params}`)
      .then(async (res) => {
        const data = (await res.json()) as {
          matchup?: CommunityItemsSummary;
          error?: string;
        };
        if (cancelled) return;
        setLoaded({
          key,
          matchup: data.matchup ?? null,
          error: res.ok ? null : (data.error ?? "Falha ao carregar"),
        });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key, matchup: null, error: "Falha ao carregar" });
      });
    return () => {
      cancelled = true;
    };
  }, [championId, enemyId, role, key]);

  const current = loaded?.key === key ? loaded : null;
  if (!current) {
    return <p className="text-[11px] text-[var(--muted)]">Carregando confronto…</p>;
  }
  if (current.error) {
    return <p className="text-[11px] text-[var(--danger)]">{current.error}</p>;
  }
  const m = current.matchup;
  if (!m || m.items.length === 0) {
    return (
      <div className="space-y-1">
        {(m?.notes.length ? m.notes : ["Sem dados deste confronto."]).map((n) => (
          <p key={n} className="text-[11px] leading-snug text-[var(--muted)]">
            {n}
          </p>
        ))}
      </div>
    );
  }

  const shifts = generalPickRate
    ? m.items
        .map((s) => ({
          itemId: s.itemId,
          vs: s.pickRate,
          general: generalPickRate.get(s.itemId) ?? 0,
        }))
        .filter((s) => s.vs - s.general >= SHIFT)
        .slice(0, 3)
    : [];

  return (
    <div className="space-y-2">
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-2">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-sm font-medium text-[var(--foreground)]">
            Build típica vs {enemyName}
          </p>
          <span className="text-[11px] tabular text-[var(--muted)]">
            {m.formedGames} jogos
            {m.role ? ` · ${m.role.toLowerCase()}` : ""}
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {m.typical.map((id) => (
            <Image
              key={id}
              src={itemIconUrl(ddragonVersion, id)}
              alt={itemById.get(id)?.name ?? ""}
              title={itemById.get(id)?.name}
              width={26}
              height={26}
              className="rounded ring-1 ring-[var(--border)]"
            />
          ))}
          {onUse ? (
            <button
              type="button"
              onClick={() => onUse(m.typical)}
              className="ml-auto rounded-[var(--radius)] bg-[var(--alttab)] px-2 py-1 text-[11px] font-medium text-white"
            >
              {useLabel}
            </button>
          ) : null}
        </div>
      </div>
      <ul className="space-y-1">
        {m.items.slice(0, 6).map((s) => {
          const it = itemById.get(s.itemId);
          if (!it) return null;
          const general = generalPickRate?.get(s.itemId);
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
              {generalPickRate ? (
                <span className="w-12 shrink-0 text-right tabular text-[var(--muted)]">
                  {general != null ? `${Math.round(general * 100)}%` : "—"}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      {shifts.length ? (
        <p className="rounded-[var(--radius)] bg-[var(--surface-2)] p-2 text-[11px] leading-snug text-[var(--foreground)]">
          <span className="font-semibold">Contra {enemyName} sobe:</span>{" "}
          {shifts
            .map(
              (s) =>
                `${itemById.get(s.itemId)?.name} (${Math.round(s.vs * 100)}% vs ${Math.round(s.general * 100)}% no geral)`,
            )
            .join(", ")}
        </p>
      ) : null}
      <p className="text-[11px] leading-snug text-[var(--muted)]">
        Todas as faixas de elo{m.patches.length ? ` · patch ${m.patches.join("+")}` : ""}.
        {generalPickRate ? " Coluna da direita = comunidade geral." : ""}
      </p>
    </div>
  );
}
