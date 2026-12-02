import { MatchHistoryPanel } from "@/components/MatchHistoryPanel";
import { PrepGate } from "@/components/PrepGate";
import { Button } from "@/components/ui";
import { findPlayerByPuuid, listMatchHistory } from "@/lib/db/persist";
import { loadPrepContext } from "@/lib/prep/loadPrepContext";

export default async function HistoricoPage() {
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

  const dbPlayer = await findPlayerByPuuid(ctx.profile.puuid);
  const matches = dbPlayer
    ? await listMatchHistory(dbPlayer.id, ctx.profile.puuid, {
        count: 80,
        queue: "all",
      })
    : [];

  return (
    <div className="space-y-4 pb-8">
      <div>
        <h1 className="text-pretty text-xl font-semibold text-[var(--foreground)] sm:text-2xl">
          Histórico
        </h1>
        <p className="mt-1 max-w-prose text-sm text-[var(--muted)]">
          Solo, Flex e Normal — sync manual abaixo. Rotativos ficam de fora.
        </p>
      </div>

      <MatchHistoryPanel
        matches={matches}
        ddragonVersion={ctx.ddragonVersion}
        idToKey={ctx.idToKey}
        platform={ctx.profile.platform}
        puuid={ctx.profile.puuid}
      />

      <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-4">
        <Button href="/" size="sm">
          Início
        </Button>
        <Button href="/quando" variant="secondary" size="sm">
          Padrões
        </Button>
        <Button href="/coach" variant="ghost" size="sm">
          Coach
        </Button>
      </div>
    </div>
  );
}
