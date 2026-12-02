import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AnaliseTabs } from "@/components/AnaliseTabs";
import { PrepGate } from "@/components/PrepGate";
import { PracticeNormalsPanel } from "@/components/PracticeNormalsPanel";
import { RankingExplorer } from "@/components/RankingExplorer";
import { loadPrepContext } from "@/lib/prep/loadPrepContext";
import { pct } from "@/lib/format";
import { Panel } from "@/components/ui";

type PageProps = {
  searchParams: Promise<{ tab?: string; champ?: string }>;
};

export default async function AnalisePage({ searchParams }: PageProps) {
  const sp = await searchParams;
  if (sp.tab === "quando") {
    redirect("/quando");
  }

  const champParam = sp.champ ? Number(sp.champ) : null;
  const ctx = await loadPrepContext();

  if (!ctx.ok) {
    return (
      <PrepGate
        title={ctx.title}
        detail={ctx.detail}
        configOnly={ctx.kind === "no_profile"}
      />
    );
  }

  const alertCount = ctx.analysis.temporal?.alerts?.length ?? 0;
  const initialChampionId =
    Number.isFinite(champParam) && champParam
      ? champParam
      : (ctx.todayPool[0]?.championId ??
        ctx.analysis.topRecommendations[0]?.championId ??
        null);

  return (
    <div className="space-y-4 pb-10">
      <div>
        <h1 className="text-pretty text-xl font-semibold text-[var(--foreground)] sm:text-2xl">
          Campeões
        </h1>
        <p className="mt-1 max-w-prose text-sm text-[var(--muted)]">
          Suas estatísticas por campeão e lane — builds, runas e matchups.
        </p>
      </div>

      <Suspense
        fallback={
          <p className="text-sm text-[var(--muted)]">Carregando análise…</p>
        }
      >
        <AnaliseTabs
          accountStrip={
            <div className="space-y-3">
              <Panel className="flex flex-wrap items-baseline gap-4 px-4 py-3">
                <div>
                  <p className="data-label">Conta</p>
                  <p className="text-lg font-semibold tabular-nums text-[var(--foreground)]">
                    {pct(ctx.analysis.overallWr)} WR
                  </p>
                </div>
                <p className="text-sm text-[var(--muted)]">
                  {ctx.analysis.analyzedGames} jogos na amostra
                  {alertCount > 0 ? ` · ${alertCount} aviso(s) em Quando` : ""}
                </p>
              </Panel>
              {ctx.practiceCandidates.length > 0 ? (
                <PracticeNormalsPanel
                  candidates={ctx.practiceCandidates}
                  ddragonVersion={ctx.ddragonVersion}
                  idToKey={ctx.idToKey}
                  compact
                />
              ) : null}
            </div>
          }
          workspace={
            <RankingExplorer
              champions={ctx.analysis.champions}
              matchHistory={ctx.matchHistory}
              ddragonVersion={ctx.ddragonVersion}
              idToKey={ctx.idToKey}
              runeCatalog={ctx.runeCatalog}
              platform={ctx.profile.platform}
              ranked={ctx.profile.ranked}
              lpInsights={ctx.lpInsights}
              alertCount={alertCount}
              initialChampionId={initialChampionId}
              embedded
            />
          }
        />
      </Suspense>
    </div>
  );
}
