"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { championIconUrl, itemIconUrl } from "@/lib/ddragon";
import type { MatchHistoryRow } from "@/lib/db/persist";
import { ROLE_LABELS } from "@/lib/stats/roles";
import { Button } from "@/components/ui";

type Props = {
  matches: MatchHistoryRow[];
  ddragonVersion: string;
  idToKey: Record<number, string>;
  pageSize?: number;
  /** Se passado, tenta puxar ranked recente da Riot 1× ao abrir (upsert). */
  platform?: string;
  puuid?: string;
};

/** Buckets de fila para filtro e selo visual. */
export type QueueBucket = "solo" | "flex" | "normal" | "other";

const NORMAL_QUEUE_IDS = new Set([400, 430, 490]); // draft, blind, quickplay

export function queueBucket(queueId: number): QueueBucket {
  if (queueId === 420) return "solo";
  if (queueId === 440) return "flex";
  if (NORMAL_QUEUE_IDS.has(queueId)) return "normal";
  return "other";
}

const QUEUE_LABEL: Record<number, string> = {
  420: "Solo/Duo",
  440: "Flex",
  400: "Normal (draft)",
  430: "Normal (blind)",
  490: "Quickplay",
  450: "ARAM",
  700: "Clash",
  900: "URF",
  1020: "One for All",
  1300: "Nexus Blitz",
  1700: "Arena",
  1900: "Pick URF",
};

const BUCKET_META: Record<
  QueueBucket,
  { label: string; short: string; className: string }
> = {
  solo: {
    label: "Solo/Duo",
    short: "Solo",
    className:
      "bg-[var(--alttab)]/15 text-[var(--alttab-deep)] ring-1 ring-[var(--alttab)]/25",
  },
  flex: {
    label: "Flex",
    short: "Flex",
    className:
      "bg-[var(--success)]/12 text-[var(--success)] ring-1 ring-[var(--success)]/25",
  },
  normal: {
    label: "Normal",
    short: "Normal",
    className:
      "bg-[var(--surface-2)] text-[var(--muted-strong)] ring-1 ring-[var(--border)]",
  },
  other: {
    label: "Rotativo / outros",
    short: "Outros",
    className:
      "bg-[var(--warn)]/12 text-[var(--warn)] ring-1 ring-[var(--warn)]/30",
  },
};

function queueDisplayLabel(queueId: number): string {
  return QUEUE_LABEL[queueId] ?? `Modo ${queueId}`;
}

function QueueBadge({ queueId }: { queueId: number }) {
  const bucket = queueBucket(queueId);
  const meta = BUCKET_META[bucket];
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${meta.className}`}
      title={queueDisplayLabel(queueId)}
    >
      {meta.short}
    </span>
  );
}

/** Rotativo/outros não entram na lista — só Solo, Flex e Normal. */
const FILTERS: { id: "all" | "solo" | "flex" | "normal"; label: string }[] = [
  { id: "all", label: "Todas" },
  { id: "solo", label: "Solo" },
  { id: "flex", label: "Flex" },
  { id: "normal", label: "Normal" },
];

const DEFAULT_PAGE_SIZE = 10;

function formatWhen(ms: number): string {
  return new Date(ms).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function MatchDetailBody({
  m,
  ddragonVersion,
  idToKey,
  platform,
  puuid,
}: {
  m: MatchHistoryRow;
  ddragonVersion: string;
  idToKey: Record<number, string>;
  platform?: string;
  puuid?: string;
}) {
  const router = useRouter();
  const [tlState, setTlState] = useState<
    "idle" | "loading" | "ok" | "fail"
  >("idle");
  const [tlReasons, setTlReasons] = useState<string[]>([]);

  const mins = Math.max(1, Math.round(m.gameDuration / 60));
  const csPerMin = (m.cs / mins).toFixed(1);
  const goldPerMin =
    m.goldEarned > 0 ? Math.round(m.goldEarned / mins).toLocaleString("pt-BR") : "—";
  const enemyKey =
    m.enemyChampionId != null
      ? idToKey[m.enemyChampionId] ?? m.enemyChampionName
      : null;

  async function fetchTimeline() {
    if (!platform || !puuid || tlState === "loading") return;
    setTlState("loading");
    setTlReasons([]);
    try {
      const res = await fetch("/api/live/timeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          region: platform,
          puuid,
          matchId: m.matchId,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        reasons?: string[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setTlState("fail");
        setTlReasons(data.error ? [data.error] : []);
        return;
      }
      setTlState("ok");
      setTlReasons(data.reasons ?? []);
      router.refresh();
    } catch {
      setTlState("fail");
    }
  }

  return (
    <div className="space-y-3 border-t border-[var(--border)] bg-[var(--surface-2)] px-3 py-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <DetailStat
          label="KDA"
          value={`${m.kills}/${m.deaths}/${m.assists}`}
        />
        <DetailStat label="CS" value={`${m.cs} (${csPerMin}/min)`} />
        <DetailStat
          label="Dano a champs"
          value={m.damageToChamps.toLocaleString("pt-BR")}
        />
        <DetailStat
          label="Ouro"
          value={`${m.goldEarned.toLocaleString("pt-BR")} (${goldPerMin}/min)`}
        />
        <DetailStat label="Visão" value={String(m.visionScore)} />
        <DetailStat label="Nível" value={String(m.champLevel || "—")} />
        <DetailStat
          label="KP"
          value={
            m.killParticipation != null ? `${m.killParticipation}%` : "—"
          }
        />
        <DetailStat
          label="Dano do time"
          value={
            m.teamDamageSharePct != null ? `${m.teamDamageSharePct}%` : "—"
          }
        />
        <DetailStat
          label="Control wards"
          value={
            m.controlWardsPlaced != null ? String(m.controlWardsPlaced) : "—"
          }
        />
        <DetailStat
          label="Plates"
          value={
            m.turretPlatesTaken != null ? String(m.turretPlatesTaken) : "—"
          }
        />
        {m.goldDiffAt10 != null ? (
          <DetailStat
            label="Gold@10 (time)"
            value={`${m.goldDiffAt10 >= 0 ? "+" : ""}${Math.round(m.goldDiffAt10)}`}
          />
        ) : null}
        {m.csAt10 != null ? (
          <DetailStat label="CS@10" value={String(m.csAt10)} />
        ) : null}
        {m.deathsBefore10 != null && m.deathsBefore10 > 0 ? (
          <DetailStat
            label="Mortes antes 10"
            value={String(m.deathsBefore10)}
          />
        ) : null}
        {m.lossShape ? (
          <DetailStat
            label="Formato derrota"
            value={
              m.lossShape === "early_hole"
                ? "Buraco cedo"
                : m.lossShape === "late_throw"
                  ? "Late throw"
                  : "Contested"
            }
          />
        ) : null}
        <DetailStat label="Fila" value={queueDisplayLabel(m.queueId)} />
        <DetailStat
          label={
            m.lpDeltaSource === "estimate"
              ? "ΔPDL (estimado)"
              : m.lpDeltaSource === "snapshot"
                ? "ΔPDL (snapshots)"
                : "ΔPDL"
          }
          value={
            m.lpDelta == null
              ? "—"
              : `${m.lpDelta > 0 ? "+" : ""}${Math.round(m.lpDelta)}${
                  m.lpDeltaSource === "estimate" ? " ~est" : ""
                }`
          }
        />
      </div>

      {!m.hasTimeline && platform && puuid ? (
        <div className="rounded-[var(--radius)] bg-[var(--surface)] px-3 py-2 ring-1 ring-[var(--border)]">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-[var(--muted-strong)]">
              Timeline ainda não buscada (Gold@10, CS@10, formato).
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={tlState === "loading"}
              onClick={() => void fetchTimeline()}
            >
              {tlState === "loading" ? "Buscando…" : "Buscar timeline"}
            </Button>
          </div>
          {tlState === "fail" ? (
            <p className="mt-1 text-xs text-[var(--danger)]">
              {tlReasons[0] ?? "Falha ao buscar timeline (quota/rede)."}
            </p>
          ) : null}
          {tlState === "ok" && tlReasons.length ? (
            <ul className="mt-1 list-inside list-disc text-xs text-[var(--muted-strong)]">
              {tlReasons.slice(0, 4).map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <div>
          <p className="data-label mb-1">Itens</p>
          <div className="flex flex-wrap gap-1">
            {m.items.length ? (
              m.items.map((id, idx) => (
                <Image
                  key={`${m.matchId}-d-${id}-${idx}`}
                  src={itemIconUrl(ddragonVersion, id)}
                  alt=""
                  width={28}
                  height={28}
                  className="rounded ring-1 ring-[var(--border)]"
                />
              ))
            ) : (
              <span className="text-xs text-[var(--muted)]">Sem itens</span>
            )}
          </div>
        </div>
        {enemyKey ? (
          <div>
            <p className="data-label mb-1">Lane adversária</p>
            <div className="flex items-center gap-2">
              <Image
                src={championIconUrl(ddragonVersion, enemyKey)}
                alt={m.enemyChampionName ?? ""}
                width={28}
                height={28}
                className="rounded"
              />
              <span className="text-[var(--muted-strong)]">
                {m.enemyChampionName}
              </span>
            </div>
          </div>
        ) : null}
      </div>

      <p className="text-xs text-[var(--muted)]">
        {formatWhen(m.gameCreation)} · {mins} min · patch{" "}
        {m.patch !== "desconhecido" ? m.patch : "—"} · {m.matchId}
      </p>
    </div>
  );
}

function DetailStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius)] bg-[var(--surface)] px-2.5 py-2 ring-1 ring-[var(--border)]">
      <p className="data-label">{label}</p>
      <p className="mt-0.5 tabular font-semibold text-[var(--foreground)]">
        {value}
      </p>
    </div>
  );
}

export function MatchHistoryPanel({
  matches,
  ddragonVersion,
  idToKey,
  pageSize = DEFAULT_PAGE_SIZE,
  platform,
  puuid,
}: Props) {
  const router = useRouter();
  const pulled = useRef(false);
  const [pullState, setPullState] = useState<
    "idle" | "pulling" | "new" | "same" | "fail"
  >("idle");
  const [filter, setFilter] = useState<"all" | "solo" | "flex" | "normal">(
    "all",
  );
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  /** Solo + Flex + Normal — sem rotativo/ARAM/etc. */
  const visibleMatches = useMemo(
    () => matches.filter((m) => queueBucket(m.queueId) !== "other"),
    [matches],
  );

  useEffect(() => {
    if (!platform || !puuid || pulled.current) return;
    pulled.current = true;
    let cancelled = false;
    setPullState("pulling");
    void (async () => {
      try {
        const res = await fetch(
          `/api/live/session-advice?region=${encodeURIComponent(platform)}&puuid=${encodeURIComponent(puuid)}&phase=postGame`,
        );
        const data = (await res.json()) as {
          advice?: { syncedNewMatch?: boolean };
        };
        if (cancelled) return;
        if (!res.ok) {
          setPullState("fail");
          return;
        }
        if (data.advice?.syncedNewMatch) {
          setPullState("new");
          router.refresh();
        } else {
          setPullState("same");
        }
      } catch {
        if (!cancelled) setPullState("fail");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, puuid, router]);

  async function syncHistory() {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const res = await fetch("/api/profile/sync", { method: "POST" });
      const data = (await res.json()) as {
        error?: string;
        analysis?: { analyzedGames?: number };
      };
      if (!res.ok) {
        setSyncMsg(data.error ?? "Falha no sync");
        return;
      }
      setSyncMsg(
        `Sync ok${
          data.analysis?.analyzedGames != null
            ? ` · ${data.analysis.analyzedGames}j na amostra`
            : ""
        }`,
      );
      router.refresh();
    } catch {
      setSyncMsg("Falha de rede no sync");
    } finally {
      setSyncing(false);
    }
  }

  const counts = useMemo(() => {
    const c = { all: visibleMatches.length, solo: 0, flex: 0, normal: 0 };
    for (const m of visibleMatches) {
      const b = queueBucket(m.queueId);
      if (b === "solo" || b === "flex" || b === "normal") c[b] += 1;
    }
    return c;
  }, [visibleMatches]);

  const filtered = useMemo(() => {
    if (filter === "all") return visibleMatches;
    return visibleMatches.filter((m) => queueBucket(m.queueId) === filter);
  }, [visibleMatches, filter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);

  useEffect(() => {
    setPage(0);
  }, [filter]);

  const slice = useMemo(() => {
    const start = safePage * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage, pageSize]);

  const from = filtered.length === 0 ? 0 : safePage * pageSize + 1;
  const to = Math.min(filtered.length, (safePage + 1) * pageSize);

  return (
    <section className="panel space-y-3 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg text-[var(--foreground)]">
            Histórico de partidas
          </h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {filtered.length > 0
              ? `Mostrando ${from}–${to} de ${filtered.length}${
                  filter !== "all" ? ` · ${BUCKET_META[filter].label}` : ""
                } · Solo / Flex / Normal`
              : visibleMatches.length > 0
                ? "Nenhuma partida neste filtro"
                : "Nenhuma partida no banco — use Sincronizar"}
          </p>
          {pullState === "pulling" ? (
            <p className="mt-1 text-xs text-[var(--muted)]">
              Checando ranked recente…
            </p>
          ) : null}
          {pullState === "new" ? (
            <p className="mt-1 text-xs text-[var(--success)]">
              Partida nova gravada (sem duplicar).
            </p>
          ) : null}
          {syncMsg ? (
            <p className="mt-1 text-xs text-[var(--muted-strong)]">{syncMsg}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={syncing}
            onClick={() => void syncHistory()}
          >
            {syncing ? "Sincronizando…" : "Sincronizar"}
          </Button>
          {filtered.length > pageSize ? (
            <p className="text-xs text-[var(--muted)]">
              Página {safePage + 1} / {totalPages}
            </p>
          ) : null}
        </div>
      </div>

      <div
        className="flex flex-wrap gap-1"
        role="tablist"
        aria-label="Filtrar por fila"
      >
        {FILTERS.map((f) => {
          const active = filter === f.id;
          const n = f.id === "all" ? counts.all : counts[f.id];
          return (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(f.id)}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius)] px-2.5 text-xs font-medium transition ${
                active
                  ? "bg-[var(--alttab)] text-white"
                  : "bg-[var(--surface-2)] text-[var(--muted-strong)] hover:text-[var(--foreground)]"
              }`}
            >
              {f.label}
              <span
                className={`tabular-nums ${
                  active ? "text-white/80" : "text-[var(--muted)]"
                }`}
              >
                {n}
              </span>
            </button>
          );
        })}
      </div>

      {visibleMatches.length === 0 ? (
        <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-sm text-[var(--warn)]">
          Sem Solo/Flex/Normal no banco — clique em Sincronizar (ou Config).
        </p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">
          Sem partidas neste filtro. Normais alimentam potencial de ranked /
          prática; rotativos não são listados.
        </p>
      ) : (
        <>
          <ul className="divide-y divide-[var(--border)]">
            {slice.map((m) => {
              const champKey = idToKey[m.championId] ?? m.championName;
              const enemyKey =
                m.enemyChampionId != null
                  ? idToKey[m.enemyChampionId] ?? m.enemyChampionName
                  : null;
              const when = formatWhen(m.gameCreation);
              const mins = Math.max(1, Math.round(m.gameDuration / 60));
              const open = openId === m.matchId;
              const showLp =
                queueBucket(m.queueId) === "solo" ||
                queueBucket(m.queueId) === "flex";

              return (
                <li key={m.matchId}>
                  <button
                    type="button"
                    onClick={() =>
                      setOpenId((prev) =>
                        prev === m.matchId ? null : m.matchId,
                      )
                    }
                    className={`flex w-full flex-wrap items-center gap-3 px-1 py-3 text-left transition hover:bg-[var(--surface-2)] ${
                      m.win ? "bg-emerald-500/[0.04]" : "bg-rose-500/[0.04]"
                    }`}
                    aria-expanded={open}
                  >
                    <div
                      className={`w-1 self-stretch rounded-full ${
                        m.win ? "bg-[var(--success)]" : "bg-rose-400"
                      }`}
                    />
                    <Image
                      src={championIconUrl(ddragonVersion, champKey)}
                      alt={m.championName}
                      width={40}
                      height={40}
                      className="rounded-md"
                    />
                    <div className="min-w-[7rem] flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--foreground)]">
                        {m.championName}
                        <QueueBadge queueId={m.queueId} />
                        <span
                          className={`text-xs ${
                            m.win
                              ? "text-[var(--success)]"
                              : "text-[var(--danger)]"
                          }`}
                        >
                          {m.win ? "Vitória" : "Derrota"}
                        </span>
                      </p>
                      <p className="text-xs text-[var(--muted)]">
                        {ROLE_LABELS[m.role] ?? m.role} ·{" "}
                        {queueDisplayLabel(m.queueId)} · {mins} min · {when}
                      </p>
                    </div>

                    <p className="tabular-nums text-sm text-[var(--foreground)]">
                      {m.kills}/{m.deaths}/{m.assists}
                      <span className="ml-2 text-xs text-[var(--muted)]">
                        {m.cs} CS
                      </span>
                    </p>

                    {showLp && m.lpDelta != null ? (
                      <p
                        className={`min-w-[3.25rem] text-right text-sm font-semibold tabular-nums ${
                          m.lpDelta > 0
                            ? "text-[var(--success)]"
                            : m.lpDelta < 0
                              ? "text-[var(--danger)]"
                              : "text-[var(--muted)]"
                        }`}
                        title={
                          m.lpDeltaSource === "snapshot"
                            ? "Δ atribuído entre snapshots de elo (não é o LP oficial da partida no cliente)"
                            : "Estimativa (±média win/loss) — Riot não envia PDL por partida"
                        }
                      >
                        {m.lpDelta > 0 ? "+" : ""}
                        {Math.round(m.lpDelta)}
                        <span className="ml-0.5 text-[9px] font-normal text-[var(--muted)]">
                          {m.lpDeltaSource === "snapshot" ? "Δ" : "~est"}
                        </span>
                      </p>
                    ) : (
                      <p className="min-w-[3.25rem] text-right text-xs text-[var(--muted)]">
                        {showLp ? "—" : ""}
                      </p>
                    )}

                    {enemyKey ? (
                      <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
                        <span>vs</span>
                        <Image
                          src={championIconUrl(ddragonVersion, enemyKey)}
                          alt={m.enemyChampionName ?? ""}
                          width={28}
                          height={28}
                          className="rounded"
                        />
                      </div>
                    ) : null}

                    <div className="flex flex-wrap gap-1">
                      {m.items.slice(0, 6).map((id, idx) => (
                        <Image
                          key={`${m.matchId}-${id}-${idx}`}
                          src={itemIconUrl(ddragonVersion, id)}
                          alt=""
                          width={22}
                          height={22}
                          className="rounded"
                        />
                      ))}
                    </div>

                    <span className="ml-auto text-xs text-[var(--muted)]">
                      {open ? "Fechar" : "Detalhes"}
                    </span>
                  </button>
                  {open ? (
                    <MatchDetailBody
                      m={m}
                      ddragonVersion={ddragonVersion}
                      idToKey={idToKey}
                      platform={platform}
                      puuid={puuid}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>

          {filtered.length > pageSize ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
              <Button
                variant="secondary"
                size="sm"
                disabled={safePage <= 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                ← Anterior
              </Button>
              <div className="flex flex-wrap gap-1">
                {Array.from({ length: totalPages }, (_, i) => i).map((i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setPage(i)}
                    className={`min-w-8 rounded-[var(--radius)] px-2 py-1 text-xs font-medium tabular ${
                      i === safePage
                        ? "bg-[var(--alttab)] text-white"
                        : "bg-[var(--surface-2)] text-[var(--muted-strong)] hover:text-[var(--foreground)]"
                    }`}
                    aria-label={`Página ${i + 1}`}
                    aria-current={i === safePage ? "page" : undefined}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={safePage >= totalPages - 1}
                onClick={() =>
                  setPage((p) => Math.min(totalPages - 1, p + 1))
                }
              >
                Próxima →
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
