import { PrepGate } from "@/components/PrepGate";
import { TimingDecisionPanel } from "@/components/TimingDecisionPanel";
import { loadPrepContext } from "@/lib/prep/loadPrepContext";

type PageProps = {
  searchParams: Promise<{ deep?: string }>;
};

export default async function QuandoPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const deepOpen = sp.deep === "1";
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

  return (
    <div className="space-y-4 pb-10">
      <div>
        <h1 className="text-pretty text-xl font-semibold text-[var(--foreground)] sm:text-2xl">
          Padrões
        </h1>
        <p className="mt-1 max-w-prose text-sm text-[var(--muted)]">
          Avisos, âncoras e ritmo de PDL — a decisão de filar fica no Início.
        </p>
      </div>

      {ctx.analysis.temporal ? (
        <TimingDecisionPanel
          temporal={ctx.analysis.temporal}
          overallWr={ctx.analysis.overallWr}
          sessionEv={ctx.sessionEv}
          lpInsights={ctx.lpInsights}
          calendar={ctx.lpCalendar}
          currentPatch={ctx.currentPatch}
          patchNote={ctx.patchNote}
          prepHref="/"
          timingHref="/quando"
          practiceCandidates={ctx.practiceCandidates}
          ddragonVersion={ctx.ddragonVersion}
          idToKey={ctx.idToKey}
          deepOpen={deepOpen}
        />
      ) : (
        <p className="text-sm text-[var(--muted)]">
          Sem dados temporais ainda — sincronize partidas em Config.
        </p>
      )}
    </div>
  );
}
