import { Button } from "@/components/ui";
import {
  ObsUrlCopyList,
  type ObsSourceItem,
} from "@/components/ObsUrlCopyList";
import { ObsMasterySourceCard } from "@/components/ObsMasterySourceCard";
import { ObsMascotSourceCard } from "@/components/ObsMascotSourceCard";
import { ObsRecapSourceCard } from "@/components/ObsRecapSourceCard";
import { ObsRotatorSourceCard } from "@/components/ObsRotatorSourceCard";
import {
  findPlayerByPuuid,
  getAppProfile,
  getDayLpByQueue,
} from "@/lib/db/persist";
import {
  getChampionCatalog,
  getDdragonVersion,
} from "@/lib/ddragon";
import { queueFromSummary } from "@/lib/live/overlayFormat";
import type { OverlayDayPayload } from "@/lib/live/overlayTypes";
import { analyzePlayer } from "@/lib/riot/analyze";
import { isPlatformRegion } from "@/lib/riot/regions";
import { QUEUE_LABEL } from "@/lib/stats/lpLedger";
import { buildContextualPool } from "@/lib/stats/contextualPool";
import type { RoleKey } from "@/lib/stats/roles";
import type { QueueFilter } from "@/lib/riot/types";
import Link from "next/link";

const OBS_SOURCES: ObsSourceItem[] = [
  {
    id: "day-active",
    label: "Placar do dia (fila ativa)",
    path: "/overlay/day",
    hint: "Elo atual, W–L e ΔPDL da fila acompanhada.",
    sizeHint: "560 × 140",
    queue: "active",
  },
  {
    id: "day-solo",
    label: "Placar Solo/Duo",
    path: "/overlay/day?queue=solo",
    hint: "Só Solo/Duo — elo + placar do dia.",
    sizeHint: "560 × 140",
    queue: "solo",
  },
  {
    id: "day-flex",
    label: "Placar Flex",
    path: "/overlay/day?queue=flex",
    hint: "Só Flex — elo + placar do dia.",
    sizeHint: "560 × 140",
    queue: "flex",
  },
];

export default async function LivePage() {
  const profile = await getAppProfile();

  if (!profile) {
    return (
      <div className="mx-auto max-w-lg space-y-4 py-10">
        <p className="data-label">Live</p>
        <h1 className="text-3xl font-semibold text-[var(--foreground)]">Live</h1>
        <p className="text-sm text-[var(--muted)]">
          Salve o perfil para usar esta área na transmissão.
        </p>
        <Button href="/config">Ir para configuração</Button>
      </div>
    );
  }

  const queue = profile.queue as QueueFilter;
  const preferredRole = (profile.preferredRole as RoleKey) || "MIDDLE";
  const player = await findPlayerByPuuid(profile.puuid);
  const dayLp = player
    ? await getDayLpByQueue(player.id, profile.puuid, {
        prefer: queue,
        livePlatform: isPlatformRegion(profile.platform)
          ? profile.platform
          : undefined,
      })
    : null;

  const ddragonVersion = await getDdragonVersion();
  const catalog = await getChampionCatalog(ddragonVersion);

  let masteryOptions: { championId: number; championName: string }[] = [];
  let initialMasteryId: number | null = null;

  try {
    if (!isPlatformRegion(profile.platform)) {
      throw new Error("Região inválida");
    }
    const analysis = await analyzePlayer({
      platform: profile.platform,
      puuid: profile.puuid,
      queue,
      count: profile.matchCount,
      preferDb: true,
      forceRefresh: false,
    });
    const pool = buildContextualPool({
      analysis,
      preferredRole: preferredRole === "UNKNOWN" ? "MIDDLE" : preferredRole,
      limitPerRole: 3,
    });
    const seen = new Set<number>();
    for (const p of pool) {
      if (seen.has(p.championId)) continue;
      seen.add(p.championId);
      masteryOptions.push({
        championId: p.championId,
        championName: p.championName,
      });
    }
    for (const c of analysis.champions
      .slice()
      .sort((a, b) => b.games - a.games)
      .slice(0, 24)) {
      if (seen.has(c.championId)) continue;
      seen.add(c.championId);
      masteryOptions.push({
        championId: c.championId,
        championName: c.championName,
      });
    }
    initialMasteryId = masteryOptions[0]?.championId ?? null;
  } catch {
    masteryOptions = catalog
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
      .slice(0, 40)
      .map((c) => ({ championId: c.id, championName: c.name }));
  }

  // Completa se a amostra for curta: resto do catálogo (alfabético).
  if (masteryOptions.length < 8) {
    const seen = new Set(masteryOptions.map((o) => o.championId));
    for (const c of catalog
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))) {
      if (seen.has(c.id)) continue;
      masteryOptions.push({ championId: c.id, championName: c.name });
      if (masteryOptions.length >= 60) break;
    }
  }

  const payload: OverlayDayPayload | null = dayLp
    ? {
        gameName: profile.gameName,
        tagLine: profile.tagLine,
        queue,
        active: {
          ...queueFromSummary(dayLp.active),
          queueLabel:
            QUEUE_LABEL[dayLp.active.queueType] ?? dayLp.active.queueType,
        },
        solo: queueFromSummary(dayLp.solo),
        flex: queueFromSummary(dayLp.flex),
      }
    : null;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 py-4 sm:py-8">
      <div>
        <p className="data-label">Transmissão</p>
        <h1 className="mt-1 type-display text-3xl text-[var(--foreground)]">
          Live
        </h1>
        <p className="mt-2 max-w-prose text-sm text-[var(--muted-strong)]">
          Prévia do que vai no OBS + URL para copiar.{" "}
          <span className="text-[var(--muted)]">
            {profile.gameName}#{profile.tagLine}
          </span>
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button href="/coach" size="sm" variant="ghost">
            Coach
          </Button>
          <Button href="/" size="sm" variant="ghost">
            Início
          </Button>
        </div>
      </div>

      <ObsUrlCopyList
        sources={OBS_SOURCES}
        payload={payload}
        extra={
          <>
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="text-sm font-semibold text-[var(--foreground)]">
                Coach (2º monitor)
              </p>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Decisão + glance do Live Client — Browser Source transparente.
                Prefira ~420×220.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button href="/overlay/coach" size="sm" variant="secondary">
                  Abrir overlay
                </Button>
                <Button href="/coach" size="sm" variant="ghost">
                  Coach completo
                </Button>
              </div>
            </div>
            <ObsMasterySourceCard
              options={masteryOptions}
              ddragonVersion={ddragonVersion}
              initialChampionId={initialMasteryId}
            />
            <ObsMascotSourceCard />
            <ObsRecapSourceCard ddragonVersion={ddragonVersion} />
            <ObsRotatorSourceCard
              mainChampionId={initialMasteryId}
              mainChampionName={
                masteryOptions.find((o) => o.championId === initialMasteryId)?.championName ?? null
              }
            />
          </>
        }
      />

      <p className="text-center text-[11px] text-[var(--muted)]">
        Placar ~20s · maestria ~30s (cache Riot).{" "}
        <Link href="/config" className="text-[var(--alttab)] hover:underline">
          Config
        </Link>
      </p>
    </div>
  );
}
