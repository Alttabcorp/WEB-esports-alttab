import { MatchHistoryPanel } from "@/components/MatchHistoryPanel";
import { PrepGate } from "@/components/PrepGate";
import { Button } from "@/components/ui";
import { getChampionIdToKey, getDdragonVersion } from "@/lib/ddragon";
import { getAppProfile, listMatchHistory } from "@/lib/db/persist";

export default async function HistoricoPage() {
  const profile = await getAppProfile();

  if (!profile) {
    return (
      <PrepGate
        title="Configure o perfil"
        detail="Salve seu invocador em Config para usar Preparar, Ranking e Quando."
        configOnly
      />
    );
  }

  const ddragonVersion = await getDdragonVersion();
  const [idToKey, matches] = await Promise.all([
    getChampionIdToKey(ddragonVersion),
    listMatchHistory(profile.playerId, profile.puuid, {
      count: 80,
      queue: "all",
    }),
  ]);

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
        ddragonVersion={ddragonVersion}
        idToKey={idToKey}
        platform={profile.platform}
        puuid={profile.puuid}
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
